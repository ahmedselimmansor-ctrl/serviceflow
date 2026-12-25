import { Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Role } from '@prisma/client';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { Server, Socket } from 'socket.io';
import { JwtPayload } from '../common/interfaces/authenticated-user.interface';
import { isOriginAllowed } from '../common/utils/cors';
import { PrismaService } from '../prisma/prisma.service';
import type { RequestPreviewView, ServiceRequestView } from '../requests/request.serializer';

interface SocketUser {
  id: string;
  role: Role;
  fullName: string;
}

interface VerifiedJwtPayload extends JwtPayload {
  iat?: number;
  exp?: number;
}

interface SocketConnectionState {
  socket: Socket;
  userId: string;
  expiresAt: number;
  expiryTimer?: NodeJS.Timeout;
  revalidationTimer?: NodeJS.Timeout;
  closeTimer?: NodeJS.Timeout;
  revalidating: boolean;
  closing: boolean;
}

const PROVIDER_ROOM = 'role:providers';
const userRoom = (userId: string) => `user:${userId}`;
const MAX_TIMER_DELAY_MS = 2_147_483_647;
// Short grace period so the UNAUTHORIZED packet reaches the client before the
// transport closes; the socket is already removed from all rooms immediately.
const SOCKET_CLOSE_GRACE_MS = 100;

/**
 * Authenticated Socket.IO gateway for real-time notifications.
 *
 * Privacy model: full request payloads are only emitted to rooms belonging to
 * the customer who owns the request or the assigned provider. Unassigned
 * providers only ever receive a redacted preview for PENDING requests (no
 * customer identity or notes) plus a minimal "feed changed" signal; they must
 * refetch through role-scoped REST endpoints.
 *
 * Session lifecycle: the JWT expiry is scheduled at connection time, and a
 * periodic database re-check disconnects sockets whose account was deactivated
 * or whose role changed. Revoked sockets leave all rooms immediately so they
 * cannot receive further events.
 */
@WebSocketGateway({
  cors: {
    // Resolve at handshake time (not module import time) so CORS_ORIGINS from
    // a local .env file is honoured after ConfigModule has loaded it.
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      callback(null, isOriginAllowed(origin));
    },
    credentials: true,
  },
  transports: ['websocket', 'polling'],
})
export class NotificationsGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnApplicationShutdown
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(NotificationsGateway.name);
  private readonly connections = new Map<string, SocketConnectionState>();
  private adapterClients: Redis[] = [];

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async afterInit(server: Server): Promise<void> {
    server.use(async (socket, next) => {
      try {
        const token = this.extractToken(socket);
        if (!token) {
          next(new Error('UNAUTHORIZED'));
          return;
        }

        const payload = await this.jwt.verifyAsync<VerifiedJwtPayload>(token, {
          ignoreExpiration: false,
        });
        if (!payload.sub || typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) {
          next(new Error('UNAUTHORIZED'));
          return;
        }

        const user = await this.prisma.user.findUnique({
          where: { id: payload.sub },
          select: { id: true, role: true, fullName: true, isActive: true },
        });

        if (!user || !user.isActive) {
          next(new Error('UNAUTHORIZED'));
          return;
        }

        socket.data.user = {
          id: user.id,
          role: user.role,
          fullName: user.fullName,
        } satisfies SocketUser;
        socket.data.expiresAt = payload.exp * 1000;
        next();
      } catch {
        next(new Error('UNAUTHORIZED'));
      }
    });

    await this.setupRedisAdapter(server);
  }

  private async setupRedisAdapter(server: Server): Promise<void> {
    const shouldUseAdapter = this.config.get<boolean>('WS_REDIS_ADAPTER', true);
    if (!shouldUseAdapter) {
      this.logger.log('Socket.IO Redis adapter disabled - single-instance WebSocket mode.');
      return;
    }

    let pubClient: Redis | undefined;
    let subClient: Redis | undefined;
    try {
      const url = this.config.getOrThrow<string>('REDIS_URL');
      pubClient = new Redis(url, { maxRetriesPerRequest: null });
      subClient = pubClient.duplicate();
      let lastErrorLogAt = 0;
      const logRedisError = (label: string) => (error: Error) => {
        const now = Date.now();
        if (now - lastErrorLogAt > 10_000) {
          lastErrorLogAt = now;
          this.logger.warn(
            `${label} Redis error - real-time fan-out resumes automatically when Redis recovers (${error.message}).`,
          );
        }
      };

      pubClient.on('error', logRedisError('Socket.IO pub'));
      subClient.on('error', logRedisError('Socket.IO sub'));

      server.adapter(createAdapter(pubClient, subClient));
      this.adapterClients = [pubClient, subClient];
    } catch (error) {
      pubClient?.disconnect();
      subClient?.disconnect();
      this.logger.warn(
        `Could not initialise Socket.IO Redis adapter; continuing single-instance (${(error as Error).message}).`,
      );
    }
  }

  private extractToken(socket: Socket): string | null {
    const authToken = socket.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.length > 0) {
      return authToken.startsWith('Bearer ') ? authToken.slice(7) : authToken;
    }

    const header = socket.handshake.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      return header.slice(7);
    }

    return null;
  }

  async handleConnection(socket: Socket): Promise<void> {
    const user = socket.data.user as SocketUser | undefined;
    const expiresAt = socket.data.expiresAt as number | undefined;
    if (!user || typeof expiresAt !== 'number' || expiresAt <= Date.now()) {
      socket.disconnect(true);
      return;
    }

    await socket.join(userRoom(user.id));
    if (user.role === Role.PROVIDER) {
      await socket.join(PROVIDER_ROOM);
    }

    const state: SocketConnectionState = {
      socket,
      userId: user.id,
      expiresAt,
      revalidating: false,
      closing: false,
    };
    this.connections.set(socket.id, state);

    this.scheduleExpiry(state);
    this.scheduleRevalidation(state);

    socket.emit('connected', {
      userId: user.id,
      role: user.role,
      expiresAt: new Date(expiresAt).toISOString(),
    });
  }

  handleDisconnect(socket: Socket): void {
    const state = this.connections.get(socket.id);
    if (state) {
      this.clearAllTimers(state);
      this.connections.delete(socket.id);
    }
    this.logger.debug(`Socket disconnected: ${socket.id}`);
  }

  /** Disconnects an active socket once its JWT expires. */
  private scheduleExpiry(state: SocketConnectionState): void {
    if (state.expiryTimer) {
      clearTimeout(state.expiryTimer);
      state.expiryTimer = undefined;
    }
    if (state.closing) return;

    const delay = state.expiresAt - Date.now();
    if (delay <= 0) {
      this.rejectActiveSocket(state, 'TOKEN_EXPIRED', 'Your session has expired. Please sign in again.');
      return;
    }

    state.expiryTimer = setTimeout(() => {
      state.expiryTimer = undefined;
      if (state.closing) return;
      if (Date.now() >= state.expiresAt) {
        this.rejectActiveSocket(state, 'TOKEN_EXPIRED', 'Your session has expired. Please sign in again.');
      } else {
        this.scheduleExpiry(state);
      }
    }, Math.min(delay, MAX_TIMER_DELAY_MS));
    state.expiryTimer.unref?.();
  }

  /** Periodically re-checks account active state/role so deactivation applies to open sockets. */
  private scheduleRevalidation(state: SocketConnectionState): void {
    const configured = this.config.get<number>('WS_REVALIDATE_INTERVAL_MS', 5_000);
    const intervalMs = Math.max(100, configured);
    state.revalidationTimer = setInterval(() => {
      void this.revalidateConnection(state.socket.id);
    }, intervalMs);
    state.revalidationTimer.unref?.();
  }

  private async revalidateConnection(socketId: string): Promise<void> {
    const state = this.connections.get(socketId);
    if (!state || state.closing || state.revalidating) return;

    if (Date.now() >= state.expiresAt) {
      this.rejectActiveSocket(state, 'TOKEN_EXPIRED', 'Your session has expired. Please sign in again.');
      return;
    }

    state.revalidating = true;
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: state.userId },
        select: { id: true, role: true, isActive: true },
      });
      const current = this.connections.get(socketId);
      if (!current || current.closing) return;

      if (!user || !user.isActive) {
        this.rejectActiveSocket(
          current,
          'ACCOUNT_DISABLED',
          'Your account is no longer active. Please sign in again.',
        );
        return;
      }

      const socketUser = current.socket.data.user as SocketUser | undefined;
      if (socketUser && user.role !== socketUser.role) {
        this.rejectActiveSocket(
          current,
          'ACCOUNT_CHANGED',
          'Your account permissions changed. Please sign in again.',
        );
        return;
      }

      if (Date.now() >= current.expiresAt) {
        this.rejectActiveSocket(
          current,
          'TOKEN_EXPIRED',
          'Your session has expired. Please sign in again.',
        );
      }
    } catch (error) {
      this.logger.debug(`Socket revalidation failed for ${socketId}: ${(error as Error).message}`);
    } finally {
      state.revalidating = false;
    }
  }

  /**
   * Stops an active socket immediately: leaves all rooms so no further events
   * are delivered, emits UNAUTHORIZED so the client can clear its session, then
   * closes the transport after a short flush grace period.
   */
  private rejectActiveSocket(state: SocketConnectionState, code: string, message: string): void {
    if (state.closing) return;
    state.closing = true;
    if (state.expiryTimer) {
      clearTimeout(state.expiryTimer);
      state.expiryTimer = undefined;
    }
    if (state.revalidationTimer) {
      clearInterval(state.revalidationTimer);
      state.revalidationTimer = undefined;
    }

    for (const room of state.socket.rooms) {
      if (room !== state.socket.id) {
        void state.socket.leave(room);
      }
    }

    state.socket.emit('UNAUTHORIZED', { code, message });
    state.closeTimer = setTimeout(() => {
      if (state.socket.connected) {
        state.socket.disconnect(true);
      }
    }, SOCKET_CLOSE_GRACE_MS);
    state.closeTimer.unref?.();
  }

  /**
   * Re-checks active/role state for local sockets in the given rooms right
   * before an event is emitted. This closes the window between periodic
   * checks: a deactivated user cannot receive even one event after their
   * account is disabled in the database.
   */
  private async revalidateLocalRooms(rooms: string[]): Promise<void> {
    if (!this.server) return;
    const now = Date.now();
    const candidates: SocketConnectionState[] = [];
    const userIds = new Set<string>();

    for (const state of this.connections.values()) {
      if (state.closing) continue;
      if (state.expiresAt <= now) {
        this.rejectActiveSocket(state, 'TOKEN_EXPIRED', 'Your session has expired. Please sign in again.');
        continue;
      }
      if (rooms.some((room) => state.socket.rooms.has(room))) {
        candidates.push(state);
        userIds.add(state.userId);
      }
    }
    if (candidates.length === 0) return;

    try {
      const activeUsers = await this.prisma.user.findMany({
        where: { id: { in: [...userIds] }, isActive: true },
        select: { id: true, role: true },
      });
      const activeRoleById = new Map(activeUsers.map((user) => [user.id, user.role]));

      for (const state of candidates) {
        if (state.closing) continue;
        const current = this.connections.get(state.socket.id);
        if (!current || current.closing) continue;

        const activeRole = activeRoleById.get(current.userId);
        if (!activeRole) {
          this.rejectActiveSocket(
            current,
            'ACCOUNT_DISABLED',
            'Your account is no longer active. Please sign in again.',
          );
          continue;
        }
        const socketUser = current.socket.data.user as SocketUser | undefined;
        if (socketUser && activeRole !== socketUser.role) {
          this.rejectActiveSocket(
            current,
            'ACCOUNT_CHANGED',
            'Your account permissions changed. Please sign in again.',
          );
        }
      }
    } catch (error) {
      this.logger.debug(`Pre-emit socket revalidation failed: ${(error as Error).message}`);
    }
  }

  /** Immediately terminates all active sockets for a user (e.g. after deactivation). */
  revokeUserSockets(
    userId: string,
    code = 'ACCOUNT_DISABLED',
    message = 'Your account is no longer active. Please sign in again.',
  ): void {
    for (const state of this.connections.values()) {
      if (state.userId === userId) {
        this.rejectActiveSocket(state, code, message);
      }
    }
  }

  private clearAllTimers(state: SocketConnectionState): void {
    if (state.expiryTimer) {
      clearTimeout(state.expiryTimer);
      state.expiryTimer = undefined;
    }
    if (state.revalidationTimer) {
      clearInterval(state.revalidationTimer);
      state.revalidationTimer = undefined;
    }
    if (state.closeTimer) {
      clearTimeout(state.closeTimer);
      state.closeTimer = undefined;
    }
  }

  // ---------------------------------------------------------------------------
  // Emit helpers (called after the corresponding DB transaction committed)
  // ---------------------------------------------------------------------------

  async emitRequestCreated(request: RequestPreviewView): Promise<void> {
    if (!this.server) return;
    await this.revalidateLocalRooms([PROVIDER_ROOM]);
    // Pending requests are visible to all providers as eligible work, but only
    // as a redacted preview: customer identity and notes stay private until assignment.
    this.server.to(PROVIDER_ROOM).emit('request.created', request);
  }

  async emitRequestAccepted(request: ServiceRequestView): Promise<void> {
    if (!this.server) return;

    const rooms = [userRoom(request.customerId), PROVIDER_ROOM];
    if (request.assignedProviderId) {
      rooms.push(userRoom(request.assignedProviderId));
    }
    await this.revalidateLocalRooms(rooms);

    this.server.to(userRoom(request.customerId)).emit('request.accepted', request);
    if (request.assignedProviderId) {
      this.server.to(userRoom(request.assignedProviderId)).emit('request.assigned', request);
    }
    this.server.to(PROVIDER_ROOM).emit('request.feed.changed', {
      id: request.id,
      status: request.status,
      action: 'accepted',
    });
  }

  async emitRequestCompleted(request: ServiceRequestView): Promise<void> {
    if (!this.server) return;

    const rooms = [userRoom(request.customerId)];
    if (request.assignedProviderId) {
      rooms.push(userRoom(request.assignedProviderId));
    }
    await this.revalidateLocalRooms(rooms);

    this.server.to(userRoom(request.customerId)).emit('request.completed', request);
    if (request.assignedProviderId) {
      this.server.to(userRoom(request.assignedProviderId)).emit('request.completed', request);
    }
  }

  async emitRequestCancelled(request: ServiceRequestView): Promise<void> {
    if (!this.server) return;
    await this.revalidateLocalRooms([userRoom(request.customerId), PROVIDER_ROOM]);

    this.server.to(userRoom(request.customerId)).emit('request.cancelled', request);
    this.server.to(PROVIDER_ROOM).emit('request.feed.changed', {
      id: request.id,
      status: request.status,
      action: 'cancelled',
    });
  }

  /**
   * Runs after Nest's dispose() has closed the Socket.IO server and its Redis
   * adapter (which unsubscribes using these clients). Disconnecting earlier
   * causes RedisAdapter.close() to reject with "Connection is closed".
   */
  onApplicationShutdown(): void {
    for (const state of this.connections.values()) {
      state.closing = true;
      this.clearAllTimers(state);
    }
    this.connections.clear();

    for (const client of this.adapterClients) {
      client.disconnect();
    }
    this.adapterClients = [];
  }
}
