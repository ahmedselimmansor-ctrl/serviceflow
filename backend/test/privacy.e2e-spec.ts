import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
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

const SENSITIVE_FIELDS = ['customerId', 'customer', 'notes'];

describe('Customer privacy for unassigned providers (e2e)', () => {
  let ctx: TestContext;
  let app: INestApplication;
  let customer: TestUser;
  let providerA: TestUser;
  let providerB: TestUser;
  let customerToken: string;
  let providerAToken: string;
  let providerBToken: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(ctx);
    customer = await createUser(ctx.prisma, {
      role: Role.CUSTOMER,
      fullName: 'Private Customer',
      email: 'private-customer@test.local',
    });
    providerA = await createUser(ctx.prisma, {
      role: Role.PROVIDER,
      fullName: 'Provider A',
    });
    providerB = await createUser(ctx.prisma, {
      role: Role.PROVIDER,
      fullName: 'Provider B',
    });
    [customerToken, providerAToken, providerBToken] = await Promise.all([
      loginAs(ctx, customer),
      loginAs(ctx, providerA),
      loginAs(ctx, providerB),
    ]);
  });

  const server = () => app.getHttpServer();

  function expectRedactedPreview(item: Record<string, any>) {
    expect(item).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        reference: expect.any(String),
        status: 'PENDING',
        pickup: expect.objectContaining({ latitude: expect.any(Number), longitude: expect.any(Number) }),
        destination: expect.objectContaining({ latitude: expect.any(Number), longitude: expect.any(Number) }),
      }),
    );
    for (const field of SENSITIVE_FIELDS) {
      expect(item).not.toHaveProperty(field);
    }
  }

  function expectFullRequest(item: Record<string, any>) {
    expect(item.customerId).toBe(customer.id);
    expect(item.customer).toEqual({ id: customer.id, fullName: 'Private Customer' });
    expect(item.notes).toBe('Gate code 4321 - call on arrival.');
  }

  it('redacts customer identity and notes from provider lists, nearby discovery and pending detail', async () => {
    const created = await createRequest(ctx, customerToken, {
      notes: '  Gate code 4321 - call on arrival.  ',
    });

    // Customer still gets the full payload on create, list and detail.
    expectFullRequest(created);
    const customerList = await request(server())
      .get('/requests')
      .set('Authorization', authHeader(customerToken))
      .expect(200);
    expect(customerList.body.data[0]).toMatchObject({
      id: created.id,
      customerId: customer.id,
      customer: { id: customer.id, fullName: 'Private Customer' },
      notes: 'Gate code 4321 - call on arrival.',
    });

    // Provider global/eligible list returns only the preview for pending work.
    const allProviderList = await request(server())
      .get('/requests')
      .set('Authorization', authHeader(providerAToken))
      .expect(200);
    expect(allProviderList.body.data).toHaveLength(1);
    expectRedactedPreview(allProviderList.body.data[0]);

    const eligibleList = await request(server())
      .get('/requests?scope=eligible')
      .set('Authorization', authHeader(providerAToken))
      .expect(200);
    expect(eligibleList.body.data).toHaveLength(1);
    expectRedactedPreview(eligibleList.body.data[0]);

    // Pending detail for an unassigned provider is also redacted.
    const providerDetail = await request(server())
      .get(`/requests/${created.id}`)
      .set('Authorization', authHeader(providerAToken))
      .expect(200);
    expectRedactedPreview(providerDetail.body);

    // Nearby discovery returns redacted previews plus pickupDistanceKm.
    const nearby = await request(server())
      .get('/requests/available?lat=30.06&lng=31.22&radiusKm=10')
      .set('Authorization', authHeader(providerAToken))
      .expect(200);
    expect(nearby.body.data).toHaveLength(1);
    expectRedactedPreview(nearby.body.data[0]);
    expect(typeof nearby.body.data[0].pickupDistanceKm).toBe('number');
  });

  it('reveals customer details and notes only after assignment, including in mixed provider lists', async () => {
    const first = await createRequest(ctx, customerToken, {
      notes: 'Gate code 4321 - call on arrival.',
      pickupLabel: 'First pickup',
    });
    const second = await createRequest(ctx, customerToken, {
      notes: 'Second private note.',
      pickupLabel: 'Second pickup',
    });

    const accepted = await request(server())
      .post(`/requests/${first.id}/accept`)
      .set('Authorization', authHeader(providerAToken))
      .expect(200);
    expectFullRequest(accepted.body);
    expect(accepted.body.assignedProviderId).toBe(providerA.id);

    // Assigned provider now gets full details on detail + assigned list.
    const assignedDetail = await request(server())
      .get(`/requests/${first.id}`)
      .set('Authorization', authHeader(providerAToken))
      .expect(200);
    expectFullRequest(assignedDetail.body);

    const mixedList = await request(server())
      .get('/requests')
      .set('Authorization', authHeader(providerAToken))
      .expect(200);
    const owned = mixedList.body.data.find((item: { id: string }) => item.id === first.id);
    const pending = mixedList.body.data.find((item: { id: string }) => item.id === second.id);
    expectFullRequest(owned);
    expectRedactedPreview(pending);

    // Another provider only sees the remaining pending preview and is denied the accepted request.
    const otherList = await request(server())
      .get('/requests')
      .set('Authorization', authHeader(providerBToken))
      .expect(200);
    expect(otherList.body.data).toHaveLength(1);
    expect(otherList.body.data[0].id).toBe(second.id);
    expectRedactedPreview(otherList.body.data[0]);

    const otherDetail = await request(server())
      .get(`/requests/${first.id}`)
      .set('Authorization', authHeader(providerBToken))
      .expect(403);
    expect(otherDetail.body.code).toBe('REQUEST_ACCESS_DENIED');
  });
});
