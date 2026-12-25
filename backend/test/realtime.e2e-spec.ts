import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AvailabilityStatus, Role } from '@prisma/client';
import { AddressInfo } from 'net';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import {
  authHeader,
  createTestApp,
  createUser,
  loginAs,
  resetDatabase,
  TestContext,
  TestUser,
} from './helpers';

const SENSITIVE_FIELDS = ['customerId', 'customer', 'notes'];

describe('Real-time notifications: privacy, token expiry and deactivation (e2e)', () => {
  let ctx: TestContext;
  let app: INestApplication;
  let baseUrl: string;
  const clients: Socket[] = [];

  beforeAll(async () => {
    ctx = await createTestApp({ listen: true });
    app = ctx.app;
    const address = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    for (const client of clients.splice(0)) {
      client.removeAllListeners();
      client.disconnect();
    }
  });

  beforeEach(async () => {
    await resetDatabase(ctx);
  });

  const server = () => app.getHttpServer();

  function createSocketClient(token: string): Socket {
    const socket = io(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      autoConnect: false,
    });
    clients.push(socket);
    return socket;
  }

  function waitForEvent<T = any>(socket: Socket, event: string, timeoutMs = 5000): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.off(event, onEvent);
        reject(new Error(`Timed out waiting for "${event}"`));
      }, timeoutMs);
      const onEvent = (payload: T) => {
        clearTimeout(timer);
        socket.off(event, onEvent);
        resolve(payload);
      };
      socket.on(event, onEvent);
    });
  }

  function waitForDisconnect(socket: Socket, timeoutMs = 5000): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.off('disconnect', onDisconnect);
        reject(new Error('Timed out waiting for socket disconnect'));
      }, timeoutMs);
      const onDisconnect = (reason: string) => {
        clearTimeout(timer);
        resolve(reason);
      };
      socket.once('disconnect', onDisconnect);
    });
  }

  async function connectSocket(socket: Socket): Promise<Record<string, any>> {
    const ready = new Promise<Record<string, any>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out connecting socket')), 5000);
      socket.once('connected', (payload: Record<string, any>) => {
        clearTimeout(timer);
        resolve(payload);
      });
      socket.once('connect_error', (error: Error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    socket.connect();
    return ready;
  }

  async function createParticipants() {
    const customer = await createUser(ctx.prisma, {
      role: Role.CUSTOMER,
      fullName: 'Realtime Customer',
      email: 'realtime-customer@test.local',
    });
    const providerA = await createUser(ctx.prisma, {
      role: Role.PROVIDER,
      fullName: 'Realtime Provider A',
      availability: AvailabilityStatus.AVAILABLE,
    });
    const providerB = await createUser(ctx.prisma, {
      role: Role.PROVIDER,
      fullName: 'Realtime Provider B',
      availability: AvailabilityStatus.AVAILABLE,
    });
    const [customerToken, providerAToken, providerBToken] = await Promise.all([
      loginAs(ctx, customer),
      loginAs(ctx, providerA),
      loginAs(ctx, providerB),
    ]);
    return { customer, providerA, providerB, customerToken, providerAToken, providerBToken };
  }

  it('broadcasts only a redacted preview on request.created and full details after assignment', async () => {
    const { customer, providerA, customerToken, providerAToken, providerBToken } =
      await createParticipants();

    const providerAClient = createSocketClient(providerAToken);
    const providerBClient = createSocketClient(providerBToken);
    const customerClient = createSocketClient(customerToken);
    await Promise.all([
      connectSocket(providerAClient),
      connectSocket(providerBClient),
      connectSocket(customerClient),
    ]);

    const providerACreated = waitForEvent<Record<string, any>>(providerAClient, 'request.created');
    const providerBCreated = waitForEvent<Record<string, any>>(providerBClient, 'request.created');

    const createResponse = await request(server())
      .post('/requests')
      .set('Authorization', authHeader(customerToken))
      .send({
        pickupLatitude: 30.06,
        pickupLongitude: 31.22,
        pickupLabel: 'Zamalek, Cairo',
        destinationLatitude: 29.96,
        destinationLongitude: 31.26,
        destinationLabel: 'Maadi, Cairo',
        notes: 'Private gate code 4321',
      })
      .expect(201);

    const [eventA, eventB] = await Promise.all([providerACreated, providerBCreated]);
    for (const event of [eventA, eventB]) {
      expect(event).toMatchObject({
        id: createResponse.body.id,
        reference: createResponse.body.reference,
        status: 'PENDING',
        pickup: { latitude: 30.06, longitude: 31.22, label: 'Zamalek, Cairo' },
        destination: { latitude: 29.96, longitude: 31.26, label: 'Maadi, Cairo' },
      });
      for (const field of SENSITIVE_FIELDS) {
        expect(event).not.toHaveProperty(field);
      }
    }

    const assignedToA = waitForEvent<Record<string, any>>(providerAClient, 'request.assigned');
    const acceptedByCustomer = waitForEvent<Record<string, any>>(customerClient, 'request.accepted');
    const feedChangedForB = waitForEvent<Record<string, any>>(providerBClient, 'request.feed.changed');

    await request(server())
      .post(`/requests/${createResponse.body.id}/accept`)
      .set('Authorization', authHeader(providerAToken))
      .send({})
      .expect(200);

    const [assignedEvent, acceptedEvent, feedChangedEvent] = await Promise.all([
      assignedToA,
      acceptedByCustomer,
      feedChangedForB,
    ]);

    for (const event of [assignedEvent, acceptedEvent]) {
      expect(event.customerId).toBe(customer.id);
      expect(event.customer).toEqual({ id: customer.id, fullName: 'Realtime Customer' });
      expect(event.notes).toBe('Private gate code 4321');
      expect(event.assignedProviderId).toBe(providerA.id);
    }
    expect(feedChangedEvent).toEqual({
      id: createResponse.body.id,
      status: 'ACCEPTED',
      action: 'accepted',
    });
    for (const field of SENSITIVE_FIELDS) {
      expect(feedChangedEvent).not.toHaveProperty(field);
    }
  });

  it('disconnects an active socket when its JWT expires and rejects reconnecting with the expired token', async () => {
    const provider = await createUser(ctx.prisma, { role: Role.PROVIDER });
    const jwt = app.get(JwtService, { strict: false });
    const shortLivedToken = await jwt.signAsync(
      { sub: provider.id, email: provider.email, role: provider.role },
      { expiresIn: '2s' },
    );

    const client = createSocketClient(shortLivedToken);
    const unauthorized = waitForEvent<{ code: string; message: string }>(client, 'UNAUTHORIZED', 7000);
    const disconnected = waitForDisconnect(client, 7000);

    const connected = await connectSocket(client);
    expect(connected).toMatchObject({ userId: provider.id, role: 'PROVIDER' });
    expect(typeof connected.expiresAt).toBe('string');

    const payload = await unauthorized;
    expect(payload.code).toBe('TOKEN_EXPIRED');
    expect(payload.message).toMatch(/expired/i);

    const reason = await disconnected;
    expect(reason).toBe('io server disconnect');
    expect(client.connected).toBe(false);

    // Even a fresh handshake with the expired token is refused.
    const retry = createSocketClient(shortLivedToken);
    const handshakeError = await new Promise<Error>((resolve, reject) => {
      retry.once('connect_error', (error: Error) => resolve(error));
      retry.once('connected', () => reject(new Error('Expired token unexpectedly connected')));
      retry.connect();
    });
    expect(handshakeError.message).toBe('UNAUTHORIZED');
  });

  it('disconnects an active socket when the account is deactivated', async () => {
    const provider: TestUser = await createUser(ctx.prisma, {
      role: Role.PROVIDER,
      fullName: 'Deactivated Provider',
    });
    const token = await loginAs(ctx, provider);

    const client = createSocketClient(token);
    const unauthorized = waitForEvent<{ code: string; message: string }>(client, 'UNAUTHORIZED', 4000);
    const disconnected = waitForDisconnect(client, 4000);
    await connectSocket(client);

    await ctx.prisma.user.update({
      where: { id: provider.id },
      data: { isActive: false },
    });

    const payload = await unauthorized;
    expect(payload.code).toBe('ACCOUNT_DISABLED');
    expect(payload.message).toMatch(/no longer active/i);

    const reason = await disconnected;
    expect(reason).toBe('io server disconnect');
    expect(client.connected).toBe(false);

    await request(server())
      .get('/auth/me')
      .set('Authorization', authHeader(token))
      .expect(401);
  });
});
