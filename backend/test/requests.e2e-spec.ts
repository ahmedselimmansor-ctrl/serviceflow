import { INestApplication } from '@nestjs/common';
import { AvailabilityStatus, Role } from '@prisma/client';
import request from 'supertest';
import {
  authHeader,
  createRequest,
  createTestApp,
  createUser,
  defaultRequestPayload,
  loginAs,
  resetDatabase,
  TestContext,
  TestUser,
} from './helpers';

describe('Service requests: creation, scoping, access control & lifecycle (e2e)', () => {
  let ctx: TestContext;
  let app: INestApplication;

  let customerA: TestUser;
  let customerB: TestUser;
  let providerA: TestUser;
  let providerB: TestUser;
  let providerUnavailable: TestUser;

  let customerAToken: string;
  let customerBToken: string;
  let providerAToken: string;
  let providerBToken: string;
  let unavailableToken: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(ctx);

    customerA = await createUser(ctx.prisma, { role: Role.CUSTOMER, fullName: 'Customer A' });
    customerB = await createUser(ctx.prisma, { role: Role.CUSTOMER, fullName: 'Customer B' });
    providerA = await createUser(ctx.prisma, {
      role: Role.PROVIDER,
      fullName: 'Provider A',
      availability: AvailabilityStatus.AVAILABLE,
      latitude: 30.0444,
      longitude: 31.2357,
    });
    providerB = await createUser(ctx.prisma, {
      role: Role.PROVIDER,
      fullName: 'Provider B',
      availability: AvailabilityStatus.AVAILABLE,
      latitude: 30.0131,
      longitude: 31.2089,
    });
    providerUnavailable = await createUser(ctx.prisma, {
      role: Role.PROVIDER,
      fullName: 'Provider Unavailable',
      availability: AvailabilityStatus.UNAVAILABLE,
    });

    [customerAToken, customerBToken, providerAToken, providerBToken, unavailableToken] = await Promise.all([
      loginAs(ctx, customerA),
      loginAs(ctx, customerB),
      loginAs(ctx, providerA),
      loginAs(ctx, providerB),
      loginAs(ctx, providerUnavailable),
    ]);
  });

  const server = () => app.getHttpServer();

  // ---------------------------------------------------------------------------
  // Creation & validation
  // ---------------------------------------------------------------------------

  describe('POST /requests', () => {
    it('creates a PENDING request with a unique ID, empty provider and timestamps', async () => {
      const res = await request(server())
        .post('/requests')
        .set('Authorization', authHeader(customerAToken))
        .send(
          defaultRequestPayload({
            pickupLabel: '  Zamalek, Cairo  ',
            notes: '  Two sealed boxes.  ',
          }),
        )
        .expect(201);

      expect(res.body).toMatchObject({
        status: 'PENDING',
        customerId: customerA.id,
        customer: { id: customerA.id, fullName: 'Customer A' },
        assignedProviderId: null,
        assignedProvider: null,
        acceptedAt: null,
        completedAt: null,
        cancelledAt: null,
        notes: 'Two sealed boxes.',
        pickup: { latitude: 30.06, longitude: 31.22, label: 'Zamalek, Cairo' },
        destination: { latitude: 29.96, longitude: 31.26, label: 'Maadi, Cairo' },
        version: 0,
      });
      expect(res.body.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
      expect(res.body.reference).toMatch(/^SR-[0-9A-F]{8}$/);
      expect(new Date(res.body.createdAt).toISOString()).toBe(res.body.createdAt);
      expect(new Date(res.body.updatedAt).toISOString()).toBe(res.body.updatedAt);

      const dbRow = await ctx.prisma.serviceRequest.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(dbRow.customerId).toBe(customerA.id);
      expect(dbRow.assignedProviderId).toBeNull();
      expect(dbRow.status).toBe('PENDING');
      expect(dbRow.acceptedAt).toBeNull();
      expect(dbRow.completedAt).toBeNull();
      expect(dbRow.cancelledAt).toBeNull();
    });

    it('creates unique IDs and references for distinct requests', async () => {
      const first = await createRequest(ctx, customerAToken);
      const second = await createRequest(ctx, customerAToken);
      expect(first.id).not.toBe(second.id);
      expect(first.reference).not.toBe(second.reference);
    });

    it('forbids providers from creating requests and rejects unauthenticated calls', async () => {
      const providerAttempt = await request(server())
        .post('/requests')
        .set('Authorization', authHeader(providerAToken))
        .send(defaultRequestPayload())
        .expect(403);
      expect(providerAttempt.body.code).toBe('INSUFFICIENT_ROLE');

      await request(server()).post('/requests').send(defaultRequestPayload()).expect(401);
    });

    it('validates coordinates, required fields, extra fields and identical endpoints', async () => {
      const missing = await request(server())
        .post('/requests')
        .set('Authorization', authHeader(customerAToken))
        .send({ pickupLatitude: 30, pickupLongitude: 31 })
        .expect(400);
      expect(missing.body.code).toBe('VALIDATION_ERROR');
      expect(missing.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'destinationLatitude', message: expect.any(String) }),
          expect.objectContaining({ field: 'destinationLongitude', message: expect.any(String) }),
        ]),
      );

      const outOfRange = await request(server())
        .post('/requests')
        .set('Authorization', authHeader(customerAToken))
        .send(defaultRequestPayload({ destinationLatitude: 95 }))
        .expect(400);
      expect(outOfRange.body.code).toBe('VALIDATION_ERROR');

      const wrongType = await request(server())
        .post('/requests')
        .set('Authorization', authHeader(customerAToken))
        .send(defaultRequestPayload({ pickupLatitude: '30.06' }))
        .expect(400);
      expect(wrongType.body.code).toBe('VALIDATION_ERROR');

      const extraField = await request(server())
        .post('/requests')
        .set('Authorization', authHeader(customerAToken))
        .send(defaultRequestPayload({ assignedProviderId: providerA.id }))
        .expect(400);
      expect(extraField.body.code).toBe('VALIDATION_ERROR');

      const forbiddenField = await request(server())
        .post('/requests')
        .set('Authorization', authHeader(customerAToken))
        .send(defaultRequestPayload({ status: 'ACCEPTED' }))
        .expect(400);
      expect(forbiddenField.body.code).toBe('VALIDATION_ERROR');

      const identical = await request(server())
        .post('/requests')
        .set('Authorization', authHeader(customerAToken))
        .send(
          defaultRequestPayload({
            destinationLatitude: 30.06,
            destinationLongitude: 31.22,
          }),
        )
        .expect(400);
      expect(identical.body.code).toBe('VALIDATION_ERROR');
      expect(identical.body.details[0].field).toBe('destinationLatitude');

      const count = await ctx.prisma.serviceRequest.count();
      expect(count).toBe(0);
    });
  });

  // ---------------------------------------------------------------------------
  // Listing & scoping
  // ---------------------------------------------------------------------------

  describe('GET /requests', () => {
    it('scopes customer results to their own requests and ignores provider-only scope', async () => {
      const requestA = await createRequest(ctx, customerAToken);
      const requestB = await createRequest(ctx, customerBToken);

      const listA = await request(server())
        .get('/requests')
        .set('Authorization', authHeader(customerAToken))
        .expect(200);
      expect(listA.body.meta).toMatchObject({ page: 1, limit: 20, total: 1, totalPages: 1, scope: 'own' });
      expect(listA.body.data.map((item: { id: string }) => item.id)).toEqual([requestA.id]);

      const listB = await request(server())
        .get('/requests?scope=eligible')
        .set('Authorization', authHeader(customerBToken))
        .expect(200);
      expect(listB.body.meta.scope).toBe('own');
      expect(listB.body.data.map((item: { id: string }) => item.id)).toEqual([requestB.id]);

      const filtered = await request(server())
        .get('/requests?status=COMPLETED')
        .set('Authorization', authHeader(customerAToken))
        .expect(200);
      expect(filtered.body.data).toEqual([]);
      expect(filtered.body.meta.total).toBe(0);
    });

    it('returns eligible pending work plus the provider own assignments, never another provider assignments', async () => {
      const requestA = await createRequest(ctx, customerAToken);
      const requestB = await createRequest(ctx, customerBToken);

      const initial = await request(server())
        .get('/requests')
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(initial.body.meta.scope).toBe('all');
      expect(initial.body.data).toHaveLength(2);

      // Provider A accepts request A -> it becomes private to A and customer A.
      await request(server())
        .post(`/requests/${requestA.id}/accept`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);

      const providerBAll = await request(server())
        .get('/requests')
        .set('Authorization', authHeader(providerBToken))
        .expect(200);
      expect(providerBAll.body.data.map((item: { id: string }) => item.id)).toEqual([requestB.id]);

      const providerBAssigned = await request(server())
        .get('/requests?scope=assigned')
        .set('Authorization', authHeader(providerBToken))
        .expect(200);
      expect(providerBAssigned.body.data).toEqual([]);

      const providerBDetail = await request(server())
        .get(`/requests/${requestA.id}`)
        .set('Authorization', authHeader(providerBToken))
        .expect(403);
      expect(providerBDetail.body.code).toBe('REQUEST_ACCESS_DENIED');

      const providerAAll = await request(server())
        .get('/requests')
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(providerAAll.body.data.map((item: { id: string }) => item.id).sort()).toEqual(
        [requestA.id, requestB.id].sort(),
      );

      const providerAAssigned = await request(server())
        .get('/requests?scope=assigned')
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(providerAAssigned.body.data.map((item: { id: string }) => item.id)).toEqual([requestA.id]);
      expect(providerAAssigned.body.meta.scope).toBe('assigned');

      const providerAEligible = await request(server())
        .get('/requests?scope=eligible')
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(providerAEligible.body.data.map((item: { id: string }) => item.id)).toEqual([requestB.id]);

      const providerAAccepted = await request(server())
        .get('/requests?status=ACCEPTED')
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(providerAAccepted.body.data.map((item: { id: string }) => item.id)).toEqual([requestA.id]);

      // After completing request A it stays visible only to A (and customer A), not provider B.
      await request(server())
        .post(`/requests/${requestA.id}/complete`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);

      const providerBAfterComplete = await request(server())
        .get('/requests?scope=all')
        .set('Authorization', authHeader(providerBToken))
        .expect(200);
      expect(providerBAfterComplete.body.data.map((item: { id: string }) => item.id)).toEqual([requestB.id]);

      const providerBAssignedCompleted = await request(server())
        .get('/requests?scope=assigned&status=COMPLETED')
        .set('Authorization', authHeader(providerBToken))
        .expect(200);
      expect(providerBAssignedCompleted.body.data).toEqual([]);

      const providerACompleted = await request(server())
        .get('/requests?scope=assigned&status=COMPLETED')
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(providerACompleted.body.data.map((item: { id: string }) => item.id)).toEqual([requestA.id]);
    });

    it('paginates, orders newest first and validates query parameters', async () => {
      const created = [];
      for (let i = 0; i < 3; i += 1) {
        created.push(await createRequest(ctx, customerAToken, { notes: `Request ${i}` }));
      }

      const page1 = await request(server())
        .get('/requests?page=1&limit=2')
        .set('Authorization', authHeader(customerAToken))
        .expect(200);
      expect(page1.body.meta).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2 });
      expect(page1.body.data).toHaveLength(2);

      const page2 = await request(server())
        .get('/requests?page=2&limit=2')
        .set('Authorization', authHeader(customerAToken))
        .expect(200);
      expect(page2.body.data).toHaveLength(1);
      const allIds = [...page1.body.data, ...page2.body.data].map((item: { id: string }) => item.id);
      expect(new Set(allIds).size).toBe(3);

      const page3 = await request(server())
        .get('/requests?page=3&limit=2')
        .set('Authorization', authHeader(customerAToken))
        .expect(200);
      expect(page3.body.data).toEqual([]);
      expect(page3.body.meta.totalPages).toBe(2);

      for (const query of ['page=0', 'limit=101', 'status=DONE', 'scope=everything', 'page=abc']) {
        const invalid = await request(server())
          .get(`/requests?${query}`)
          .set('Authorization', authHeader(customerAToken))
          .expect(400);
        expect(invalid.body.code).toBe('VALIDATION_ERROR');
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Unauthorized access
  // ---------------------------------------------------------------------------

  describe('Unauthorized access prevention', () => {
    it('blocks unrelated customers and providers from reading or modifying a request', async () => {
      const created = await createRequest(ctx, customerAToken);

      // Unrelated customer cannot read, cancel, or see it.
      const strangerRead = await request(server())
        .get(`/requests/${created.id}`)
        .set('Authorization', authHeader(customerBToken))
        .expect(403);
      expect(strangerRead.body.code).toBe('REQUEST_ACCESS_DENIED');

      const strangerCancel = await request(server())
        .post(`/requests/${created.id}/cancel`)
        .set('Authorization', authHeader(customerBToken))
        .expect(403);
      expect(strangerCancel.body.code).toBe('REQUEST_ACCESS_DENIED');

      // Pending unassigned requests are visible to providers (eligible work).
      await request(server())
        .get(`/requests/${created.id}`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);

      // Once accepted by provider A, provider B is unrelated and is denied everything.
      await request(server())
        .post(`/requests/${created.id}/accept`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);

      const otherProviderRead = await request(server())
        .get(`/requests/${created.id}`)
        .set('Authorization', authHeader(providerBToken))
        .expect(403);
      expect(otherProviderRead.body.code).toBe('REQUEST_ACCESS_DENIED');

      const otherProviderComplete = await request(server())
        .post(`/requests/${created.id}/complete`)
        .set('Authorization', authHeader(providerBToken))
        .expect(403);
      expect(otherProviderComplete.body.code).toBe('REQUEST_NOT_ASSIGNED_TO_YOU');

      // The owning customer and assigned provider can both read it.
      await request(server())
        .get(`/requests/${created.id}`)
        .set('Authorization', authHeader(customerAToken))
        .expect(200);
      await request(server())
        .get(`/requests/${created.id}`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);

      // Customer B still cannot cancel even after acceptance; customer A cannot cancel an accepted request.
      await request(server())
        .post(`/requests/${created.id}/cancel`)
        .set('Authorization', authHeader(customerBToken))
        .expect(403);
      const ownerCancel = await request(server())
        .post(`/requests/${created.id}/cancel`)
        .set('Authorization', authHeader(customerAToken))
        .expect(409);
      expect(ownerCancel.body.code).toBe('INVALID_STATUS_TRANSITION');
    });

    it('returns 404 for unknown IDs and 400 for malformed UUIDs', async () => {
      const unknown = '00000000-0000-4000-8000-000000000000';
      const notFound = await request(server())
        .get(`/requests/${unknown}`)
        .set('Authorization', authHeader(customerAToken))
        .expect(404);
      expect(notFound.body.code).toBe('REQUEST_NOT_FOUND');

      // Role guards run before parameter pipes, so call each action with an
      // authorized role to exercise UUID validation itself.
      const malformedCases: Array<[string, string]> = [
        ['accept', providerAToken],
        ['complete', providerAToken],
        ['cancel', customerAToken],
      ];
      for (const [action, token] of malformedCases) {
        const malformed = await request(server())
          .post(`/requests/not-a-uuid/${action}`)
          .set('Authorization', authHeader(token))
          .expect(400);
        expect(malformed.body.code).toBe('VALIDATION_ERROR');
      }

      const malformedGet = await request(server())
        .get('/requests/not-a-uuid')
        .set('Authorization', authHeader(customerAToken))
        .expect(400);
      expect(malformedGet.body.code).toBe('VALIDATION_ERROR');
    });

    it('enforces role-based authorization on lifecycle endpoints', async () => {
      const created = await createRequest(ctx, customerAToken);

      const providerCancel = await request(server())
        .post(`/requests/${created.id}/cancel`)
        .set('Authorization', authHeader(providerAToken))
        .expect(403);
      expect(providerCancel.body.code).toBe('INSUFFICIENT_ROLE');

      const customerAccept = await request(server())
        .post(`/requests/${created.id}/accept`)
        .set('Authorization', authHeader(customerAToken))
        .expect(403);
      expect(customerAccept.body.code).toBe('INSUFFICIENT_ROLE');

      const customerComplete = await request(server())
        .post(`/requests/${created.id}/complete`)
        .set('Authorization', authHeader(customerAToken))
        .expect(403);
      expect(customerComplete.body.code).toBe('INSUFFICIENT_ROLE');
    });
  });

  // ---------------------------------------------------------------------------
  // Lifecycle transitions
  // ---------------------------------------------------------------------------

  describe('Request lifecycle transitions', () => {
    it('supports PENDING -> ACCEPTED -> COMPLETED with only the assigned provider completing', async () => {
      const created = await createRequest(ctx, customerAToken);

      const accepted = await request(server())
        .post(`/requests/${created.id}/accept`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(accepted.body).toMatchObject({
        id: created.id,
        status: 'ACCEPTED',
        assignedProviderId: providerA.id,
        assignedProvider: { id: providerA.id, fullName: 'Provider A' },
        completedAt: null,
        cancelledAt: null,
        version: 1,
      });
      expect(new Date(accepted.body.acceptedAt).toISOString()).toBe(accepted.body.acceptedAt);

      // Another provider cannot complete it.
      const wrongProvider = await request(server())
        .post(`/requests/${created.id}/complete`)
        .set('Authorization', authHeader(providerBToken))
        .expect(403);
      expect(wrongProvider.body.code).toBe('REQUEST_NOT_ASSIGNED_TO_YOU');

      // Customer cannot cancel once accepted.
      const cancelAccepted = await request(server())
        .post(`/requests/${created.id}/cancel`)
        .set('Authorization', authHeader(customerAToken))
        .expect(409);
      expect(cancelAccepted.body.code).toBe('INVALID_STATUS_TRANSITION');

      const completed = await request(server())
        .post(`/requests/${created.id}/complete`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(completed.body).toMatchObject({
        id: created.id,
        status: 'COMPLETED',
        assignedProviderId: providerA.id,
        cancelledAt: null,
        version: 2,
      });
      expect(new Date(completed.body.completedAt).getTime()).toBeGreaterThanOrEqual(
        new Date(completed.body.acceptedAt).getTime(),
      );

      const dbRow = await ctx.prisma.serviceRequest.findUniqueOrThrow({ where: { id: created.id } });
      expect(dbRow.status).toBe('COMPLETED');
      expect(dbRow.completedAt).not.toBeNull();
      expect(dbRow.version).toBe(2);

      // Repeating completion is an invalid transition, not a silent success.
      const repeatComplete = await request(server())
        .post(`/requests/${created.id}/complete`)
        .set('Authorization', authHeader(providerAToken))
        .expect(409);
      expect(repeatComplete.body.code).toBe('INVALID_STATUS_TRANSITION');
    });

    it('supports PENDING -> CANCELLED only by the owning customer and rejects every out-of-order transition', async () => {
      const toCancel = await createRequest(ctx, customerAToken);

      // Cannot complete a pending request.
      const completePending = await request(server())
        .post(`/requests/${toCancel.id}/complete`)
        .set('Authorization', authHeader(providerAToken))
        .expect(409);
      expect(completePending.body.code).toBe('INVALID_STATUS_TRANSITION');

      const cancelled = await request(server())
        .post(`/requests/${toCancel.id}/cancel`)
        .set('Authorization', authHeader(customerAToken))
        .expect(200);
      expect(cancelled.body).toMatchObject({
        id: toCancel.id,
        status: 'CANCELLED',
        assignedProviderId: null,
        assignedProvider: null,
        acceptedAt: null,
        completedAt: null,
        version: 1,
      });
      expect(new Date(cancelled.body.cancelledAt).toISOString()).toBe(cancelled.body.cancelledAt);

      // Nothing can transition out of CANCELLED.
      const acceptCancelled = await request(server())
        .post(`/requests/${toCancel.id}/accept`)
        .set('Authorization', authHeader(providerAToken))
        .expect(409);
      expect(acceptCancelled.body.code).toBe('INVALID_STATUS_TRANSITION');

      const completeCancelled = await request(server())
        .post(`/requests/${toCancel.id}/complete`)
        .set('Authorization', authHeader(providerAToken))
        .expect(409);
      expect(completeCancelled.body.code).toBe('INVALID_STATUS_TRANSITION');

      const cancelAgain = await request(server())
        .post(`/requests/${toCancel.id}/cancel`)
        .set('Authorization', authHeader(customerAToken))
        .expect(409);
      expect(cancelAgain.body.code).toBe('INVALID_STATUS_TRANSITION');

      // Completed requests cannot be accepted or cancelled either.
      const second = await createRequest(ctx, customerAToken);
      await request(server())
        .post(`/requests/${second.id}/accept`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      await request(server())
        .post(`/requests/${second.id}/complete`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);

      const acceptCompleted = await request(server())
        .post(`/requests/${second.id}/accept`)
        .set('Authorization', authHeader(providerBToken))
        .expect(409);
      expect(acceptCompleted.body.code).toBe('INVALID_STATUS_TRANSITION');

      const cancelCompleted = await request(server())
        .post(`/requests/${second.id}/cancel`)
        .set('Authorization', authHeader(customerAToken))
        .expect(409);
      expect(cancelCompleted.body.code).toBe('INVALID_STATUS_TRANSITION');
    });

    it('enforces availability, single ownership, and single active request rules sequentially', async () => {
      const first = await createRequest(ctx, customerAToken);
      const second = await createRequest(ctx, customerBToken);

      const unavailableAttempt = await request(server())
        .post(`/requests/${first.id}/accept`)
        .set('Authorization', authHeader(unavailableToken))
        .expect(409);
      expect(unavailableAttempt.body.code).toBe('PROVIDER_UNAVAILABLE');

      await request(server())
        .post(`/requests/${first.id}/accept`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);

      const otherProvider = await request(server())
        .post(`/requests/${first.id}/accept`)
        .set('Authorization', authHeader(providerBToken))
        .expect(409);
      expect(otherProvider.body.code).toBe('REQUEST_ALREADY_ACCEPTED');

      const secondBySameProvider = await request(server())
        .post(`/requests/${second.id}/accept`)
        .set('Authorization', authHeader(providerAToken))
        .expect(409);
      expect(secondBySameProvider.body.code).toBe('PROVIDER_HAS_ACTIVE_REQUEST');

      // Complete first -> provider A is free again.
      await request(server())
        .post(`/requests/${first.id}/complete`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);

      const secondAfterCompletion = await request(server())
        .post(`/requests/${second.id}/accept`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(secondAfterCompletion.body.assignedProviderId).toBe(providerA.id);

      // Toggling unavailable while holding an active request does not invalidate it,
      // and repeated accept by the same provider remains idempotent even when unavailable.
      await request(server())
        .patch('/providers/me/availability')
        .set('Authorization', authHeader(providerAToken))
        .send({ availability: 'UNAVAILABLE' })
        .expect(200);

      const repeatAccept = await request(server())
        .post(`/requests/${second.id}/accept`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(repeatAccept.body).toMatchObject({
        id: second.id,
        status: 'ACCEPTED',
        assignedProviderId: providerA.id,
        version: 1,
      });

      await request(server())
        .post(`/requests/${second.id}/complete`)
        .set('Authorization', authHeader(providerAToken))
        .expect(200);

      // Now unavailable, provider A cannot accept new work.
      const third = await createRequest(ctx, customerAToken);
      const afterGoingUnavailable = await request(server())
        .post(`/requests/${third.id}/accept`)
        .set('Authorization', authHeader(providerAToken))
        .expect(409);
      expect(afterGoingUnavailable.body.code).toBe('PROVIDER_UNAVAILABLE');
    });
  });

  // ---------------------------------------------------------------------------
  // Nearby request discovery
  // ---------------------------------------------------------------------------

  describe('GET /requests/available', () => {
    it('lists nearby pending requests sorted by pickup distance and hides non-pending work', async () => {
      const near = await createRequest(ctx, customerAToken, {
        pickupLatitude: 30.06,
        pickupLongitude: 31.22,
        pickupLabel: 'Near pickup',
        destinationLatitude: 29.96,
        destinationLongitude: 31.26,
      });
      const far = await createRequest(ctx, customerBToken, {
        pickupLatitude: 30.3,
        pickupLongitude: 31.4,
        pickupLabel: 'Far pickup',
        destinationLatitude: 30.25,
        destinationLongitude: 31.35,
      });

      const closeToNear = await request(server())
        .get('/requests/available?lat=30.06&lng=31.22&radiusKm=10')
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(closeToNear.body.data).toHaveLength(1);
      expect(closeToNear.body.data[0]).toMatchObject({ id: near.id, pickup: { label: 'Near pickup' } });
      expect(closeToNear.body.data[0].pickupDistanceKm).toBeGreaterThanOrEqual(0);
      expect(closeToNear.body.data[0].pickupDistanceKm).toBeLessThan(0.5);
      expect(closeToNear.body.meta).toMatchObject({ radiusKm: 10, limit: 20, count: 1 });

      const fromFar = await request(server())
        .get('/requests/available?lat=30.3&lng=31.4&radiusKm=50&limit=10')
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(fromFar.body.data.map((item: { id: string }) => item.id)).toEqual([far.id, near.id]);
      expect(fromFar.body.data[0].pickupDistanceKm).toBeCloseTo(0, 1);
      expect(fromFar.body.data[0].pickupDistanceKm).toBeLessThan(fromFar.body.data[1].pickupDistanceKm);

      // Once near is accepted it is no longer eligible nearby work.
      await request(server())
        .post(`/requests/${near.id}/accept`)
        .set('Authorization', authHeader(providerBToken))
        .expect(200);

      const afterAccept = await request(server())
        .get('/requests/available?lat=30.06&lng=31.22&radiusKm=50')
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(afterAccept.body.data.map((item: { id: string }) => item.id)).toEqual([far.id]);

      // Cancelled requests disappear as well.
      await request(server())
        .post(`/requests/${far.id}/cancel`)
        .set('Authorization', authHeader(customerBToken))
        .expect(200);
      const afterCancel = await request(server())
        .get('/requests/available?lat=30.3&lng=31.4&radiusKm=100')
        .set('Authorization', authHeader(providerAToken))
        .expect(200);
      expect(afterCancel.body.data).toEqual([]);
    });

    it('is provider-only and validates its query', async () => {
      const customerAttempt = await request(server())
        .get('/requests/available?lat=30.06&lng=31.22')
        .set('Authorization', authHeader(customerAToken))
        .expect(403);
      expect(customerAttempt.body.code).toBe('INSUFFICIENT_ROLE');

      await request(server()).get('/requests/available?lat=30.06&lng=31.22').expect(401);

      const missing = await request(server())
        .get('/requests/available?lng=31.22')
        .set('Authorization', authHeader(providerAToken))
        .expect(400);
      expect(missing.body.code).toBe('VALIDATION_ERROR');

      const badRadius = await request(server())
        .get('/requests/available?lat=30.06&lng=31.22&radiusKm=500')
        .set('Authorization', authHeader(providerAToken))
        .expect(400);
      expect(badRadius.body.code).toBe('VALIDATION_ERROR');
    });
  });
});
