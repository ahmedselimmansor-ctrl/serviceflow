import { INestApplication } from '@nestjs/common';
import { AvailabilityStatus, Role } from '@prisma/client';
import request from 'supertest';
import {
  authHeader,
  createRequest,
  createTestApp,
  createUser,
  loginAs,
  resetDatabase,
  TestContext,
  TestUser,
} from './helpers';

/**
 * These tests exercise the real PostgreSQL database with simultaneous HTTP
 * requests. They deliberately avoid mocks so that row locking and the partial
 * unique index are verified end-to-end.
 */
describe('Concurrency & database-level assignment integrity (e2e)', () => {
  let ctx: TestContext;
  let app: INestApplication;
  let customer: TestUser;
  let customerToken: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(ctx);
    customer = await createUser(ctx.prisma, { role: Role.CUSTOMER, fullName: 'Race Customer' });
    customerToken = await loginAs(ctx, customer);
  });

  const server = () => app.getHttpServer();

  async function createAvailableProvider(fullName: string): Promise<{ user: TestUser; token: string }> {
    const user = await createUser(ctx.prisma, {
      role: Role.PROVIDER,
      fullName,
      availability: AvailabilityStatus.AVAILABLE,
    });
    const token = await loginAs(ctx, user);
    return { user, token };
  }

  it('lets exactly one of five simultaneous providers accept the same request', async () => {
    const providers = await Promise.all([
      createAvailableProvider('Provider 1'),
      createAvailableProvider('Provider 2'),
      createAvailableProvider('Provider 3'),
      createAvailableProvider('Provider 4'),
      createAvailableProvider('Provider 5'),
    ]);
    const created = await createRequest(ctx, customerToken);

    // Fire all five acceptance requests without awaiting in between.
    const responses = await Promise.all(
      providers.map((provider) =>
        request(server())
          .post(`/requests/${created.id}/accept`)
          .set('Authorization', authHeader(provider.token))
          .send({}),
      ),
    );

    const successes = responses.filter((response) => response.status === 200);
    const conflicts = responses.filter((response) => response.status === 409);

    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(4);

    for (const conflict of conflicts) {
      expect(conflict.body.code).toBe('REQUEST_ALREADY_ACCEPTED');
    }

    const winnerResponse = successes[0];
    const winnerIndex = responses.indexOf(winnerResponse);
    const winner = providers[winnerIndex];

    expect(winnerResponse.body).toMatchObject({
      id: created.id,
      status: 'ACCEPTED',
      assignedProviderId: winner.user.id,
      assignedProvider: { id: winner.user.id, fullName: winner.user.fullName },
      version: 1,
    });
    expect(winnerResponse.body.acceptedAt).toBeTruthy();

    const dbRow = await ctx.prisma.serviceRequest.findUniqueOrThrow({ where: { id: created.id } });
    expect(dbRow.status).toBe('ACCEPTED');
    expect(dbRow.assignedProviderId).toBe(winner.user.id);
    expect(dbRow.version).toBe(1);

    const winnerActiveCount = await ctx.prisma.serviceRequest.count({
      where: { assignedProviderId: winner.user.id, status: 'ACCEPTED' },
    });
    expect(winnerActiveCount).toBe(1);

    // No losing provider ended up with an assignment.
    const anyOtherAccepted = await ctx.prisma.serviceRequest.count({
      where: {
        id: created.id,
        assignedProviderId: { in: providers.filter((_, index) => index !== winnerIndex).map((p) => p.user.id) },
      },
    });
    expect(anyOtherAccepted).toBe(0);
  });

  it('prevents one provider from holding multiple active requests when accepting two requests simultaneously', async () => {
    const provider = await createAvailableProvider('Busy Provider');
    const requestOne = await createRequest(ctx, customerToken, { notes: 'First request' });
    const requestTwo = await createRequest(ctx, customerToken, { notes: 'Second request' });

    const responses = await Promise.all([
      request(server())
        .post(`/requests/${requestOne.id}/accept`)
        .set('Authorization', authHeader(provider.token))
        .send({}),
      request(server())
        .post(`/requests/${requestTwo.id}/accept`)
        .set('Authorization', authHeader(provider.token))
        .send({}),
    ]);

    const statuses = responses.map((response) => response.status).sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const success = responses.find((response) => response.status === 200)!;
    const conflict = responses.find((response) => response.status === 409)!;
    expect(conflict.body.code).toBe('PROVIDER_HAS_ACTIVE_REQUEST');

    const activeRows = await ctx.prisma.serviceRequest.findMany({
      where: { assignedProviderId: provider.user.id, status: 'ACCEPTED' },
    });
    expect(activeRows).toHaveLength(1);
    expect(activeRows[0].id).toBe(success.body.id);

    // The losing request remains untouched and pending.
    const winnerId = success.body.id;
    const loserId = winnerId === requestOne.id ? requestTwo.id : requestOne.id;
    const loser = await ctx.prisma.serviceRequest.findUniqueOrThrow({ where: { id: loserId } });
    expect(loser.status).toBe('PENDING');
    expect(loser.assignedProviderId).toBeNull();
    expect(loser.acceptedAt).toBeNull();

    // Once the active request is completed, the provider can accept the other one.
    await request(server())
      .post(`/requests/${winnerId}/complete`)
      .set('Authorization', authHeader(provider.token))
      .expect(200);

    const acceptedAfterCompletion = await request(server())
      .post(`/requests/${loserId}/accept`)
      .set('Authorization', authHeader(provider.token))
      .expect(200);
    expect(acceptedAfterCompletion.body).toMatchObject({
      id: loserId,
      status: 'ACCEPTED',
      assignedProviderId: provider.user.id,
    });

    const finalActiveCount = await ctx.prisma.serviceRequest.count({
      where: { assignedProviderId: provider.user.id, status: 'ACCEPTED' },
    });
    expect(finalActiveCount).toBe(1);
  });

  it('keeps repeated and concurrent accept attempts by the same provider idempotent (one assignment, one state change)', async () => {
    const provider = await createAvailableProvider('Idempotent Provider');
    const created = await createRequest(ctx, customerToken);

    const attempts = await Promise.all(
      Array.from({ length: 6 }, () =>
        request(server())
          .post(`/requests/${created.id}/accept`)
          .set('Authorization', authHeader(provider.token))
          .send({}),
      ),
    );

    for (const attempt of attempts) {
      expect(attempt.status).toBe(200);
      expect(attempt.body).toMatchObject({
        id: created.id,
        status: 'ACCEPTED',
        assignedProviderId: provider.user.id,
        version: 1,
      });
    }

    // Every retry observed the exact same assignment timestamp and state.
    const acceptedTimestamps = new Set(attempts.map((attempt) => attempt.body.acceptedAt));
    expect(acceptedTimestamps.size).toBe(1);

    const dbRow = await ctx.prisma.serviceRequest.findUniqueOrThrow({ where: { id: created.id } });
    expect(dbRow.status).toBe('ACCEPTED');
    expect(dbRow.assignedProviderId).toBe(provider.user.id);
    expect(dbRow.version).toBe(1); // only the first claim changed state

    const activeCount = await ctx.prisma.serviceRequest.count({
      where: { assignedProviderId: provider.user.id, status: 'ACCEPTED' },
    });
    expect(activeCount).toBe(1);

    // A sequential repeat is also idempotent.
    const sequentialRetry = await request(server())
      .post(`/requests/${created.id}/accept`)
      .set('Authorization', authHeader(provider.token))
      .expect(200);
    expect(sequentialRetry.body).toMatchObject({
      id: created.id,
      status: 'ACCEPTED',
      assignedProviderId: provider.user.id,
      version: 1,
    });
  });

  it('enforces the one-active-assignment and assignment-integrity constraints at the database level even when the API is bypassed', async () => {
    const provider = await createAvailableProvider('Database Integrity Provider');
    const first = await createRequest(ctx, customerToken, { notes: 'Active request' });
    const second = await createRequest(ctx, customerToken, { notes: 'Second pending request' });

    await request(server())
      .post(`/requests/${first.id}/accept`)
      .set('Authorization', authHeader(provider.token))
      .expect(200);

    // Bypass all application checks and try to give the same provider a second
    // ACCEPTED request with direct SQL. The partial unique index must reject it.
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "service_requests"
         SET "status" = 'ACCEPTED',
             "assigned_provider_id" = $1::uuid,
             "accepted_at" = NOW(),
             "updated_at" = NOW()
         WHERE "id" = $2::uuid`,
        provider.user.id,
        second.id,
      ),
    ).rejects.toThrow(/one_active_per_provider_idx|unique|23505/i);

    const untouched = await ctx.prisma.serviceRequest.findUniqueOrThrow({ where: { id: second.id } });
    expect(untouched.status).toBe('PENDING');
    expect(untouched.assignedProviderId).toBeNull();
    expect(untouched.acceptedAt).toBeNull();

    // A provider ID on a PENDING row violates the CHECK constraint even before
    // any unique index is involved.
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "service_requests" SET "assigned_provider_id" = $1::uuid WHERE "id" = $2::uuid`,
        provider.user.id,
        second.id,
      ),
    ).rejects.toThrow(/assignment_integrity|check constraint|23514/i);

    // Lifecycle timestamp constraints are also enforced by PostgreSQL.
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "service_requests"
         SET "status" = 'COMPLETED', "completed_at" = NOW(), "updated_at" = NOW()
         WHERE "id" = $1::uuid`,
        second.id,
      ),
    ).rejects.toThrow(/assignment_integrity|check constraint|23514/i);

    const activeRows = await ctx.prisma.serviceRequest.findMany({
      where: { assignedProviderId: provider.user.id, status: 'ACCEPTED' },
    });
    expect(activeRows).toHaveLength(1);
  });

  it('resolves a simultaneous cancel and accept so exactly one transition wins', async () => {
    const provider = await createAvailableProvider('Cancel Race Provider');
    const created = await createRequest(ctx, customerToken);

    const [cancelResponse, acceptResponse] = await Promise.all([
      request(server())
        .post(`/requests/${created.id}/cancel`)
        .set('Authorization', authHeader(customerToken))
        .send({}),
      request(server())
        .post(`/requests/${created.id}/accept`)
        .set('Authorization', authHeader(provider.token))
        .send({}),
    ]);

    const statuses = [cancelResponse.status, acceptResponse.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const dbRow = await ctx.prisma.serviceRequest.findUniqueOrThrow({ where: { id: created.id } });

    if (cancelResponse.status === 200) {
      expect(cancelResponse.body.status).toBe('CANCELLED');
      expect(acceptResponse.body.code).toBe('INVALID_STATUS_TRANSITION');
      expect(dbRow.status).toBe('CANCELLED');
      expect(dbRow.assignedProviderId).toBeNull();
      expect(dbRow.cancelledAt).not.toBeNull();
    } else {
      expect(acceptResponse.body.status).toBe('ACCEPTED');
      expect(cancelResponse.body.code).toBe('INVALID_STATUS_TRANSITION');
      expect(dbRow.status).toBe('ACCEPTED');
      expect(dbRow.assignedProviderId).toBe(provider.user.id);
      expect(dbRow.cancelledAt).toBeNull();
    }
  });
});
