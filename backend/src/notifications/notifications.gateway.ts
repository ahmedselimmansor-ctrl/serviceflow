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
import type { ServiceRequestView } from '../requests/request.serializer';

interface SocketUser {
  id: string;
  role: Role;
  fullName: string;
}

const PROVIDER_ROOM = 'role:providers';
const userRoom = (userId: string) => `user:${userId}`;

/**
 * Authenticated Socket.IO gateway for real-time notifications.
 *
 * Privacy model: full request payloads are only emitted to rooms belonging to
 * the customer who owns the request, the assigned provider, or - for PENDING
 * requests only - the providers room. Other providers receive a minimal
 * "feed changed" signal and must refetch through role-scoped REST endpoints.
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

        const payload = await this.jwt.verifyAsync<JwtPayload>(token);
        const user = await this.prisma.user.findUnique({
          where: { id: payload.sub },
          select: { id: true, role: true, fullName: true, isActive: true },
        });

        if (!user || !user.isActive) {
          next(new Error('UNAUTHORIZED'));
          return;
        }

        socket.data.user = { id: user.id, role: user.role, fullName: user.fullName } satisfies SocketUser;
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

  handleConnection(socket: Socket): void {
    const user = socket.data.user as SocketUser | undefined;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    void socket.join(userRoom(user.id));
    if (user.role === Role.PROVIDER) {
      void socket.join(PROVIDER_ROOM);
    }

    socket.emit('connected', { userId: user.id, role: user.role });
  }

  handleDisconnect(socket: Socket): void {
    this.logger.debug(`Socket disconnected: ${socket.id}`);
  }

  // ---------------------------------------------------------------------------
  // Emit helpers (called after the corresponding DB transaction committed)
  // ---------------------------------------------------------------------------

  emitRequestCreated(request: ServiceRequestView): void {
    if (!this.server) return;
    // Pending requests are visible to all providers by design (eligible work).
    this.server.to(PROVIDER_ROOM).emit('request.created', request);
  }

  emitRequestAccepted(request: ServiceRequestView): void {
    if (!this.server) return;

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

  emitRequestCompleted(request: ServiceRequestView): void {
    if (!this.server) return;

    this.server.to(userRoom(request.customerId)).emit('request.completed', request);
    if (request.assignedProviderId) {
      this.server.to(userRoom(request.assignedProviderId)).emit('request.completed', request);
    }
  }

  emitRequestCancelled(request: ServiceRequestView): void {
    if (!this.server) return;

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
    for (const client of this.adapterClients) {
      client.disconnect();
    }
    this.adapterClients = [];
  }
}
