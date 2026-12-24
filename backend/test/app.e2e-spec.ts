import { INestApplication } from '@nestjs/common';
import { AvailabilityStatus, Role } from '@prisma/client';
import request from 'supertest';
import { authHeader, createTestApp, createUser, loginAs, resetDatabase, TestContext } from './helpers';

describe('Auth, availability, discovery & validation (e2e)', () => {
  let ctx: TestContext;
  let app: INestApplication;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(ctx);
  });

  describe('Health & request correlation', () => {
    it('exposes a public health check with database/redis status and a request id', async () => {
      const res = await request(app.getHttpServer()).get('/health').expect(200);

      expect(res.body.checks.database).toBe('up');
      expect(['up', 'down']).toContain(res.body.checks.redis);
      expect(['ok', 'degraded']).toContain(res.body.status);
      expect(typeof res.body.timestamp).toBe('string');
      expect(res.headers['x-request-id']).toBeTruthy();
    });
  });

  describe('POST /auth/login and GET /auth/me', () => {
    beforeEach(async () => {
      await createUser(ctx.prisma, {
        role: Role.CUSTOMER,
        email: 'customer@test.local',
        password: 'Customer@123!',
        fullName: 'Test Customer',
      });
    });

    it('authenticates a seeded-style account (case-insensitive email) and returns a usable JWT', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: '  CUSTOMER@test.local ', password: 'Customer@123!' })
        .expect(200);

      expect(res.body).toMatchObject({
        tokenType: 'Bearer',
        expiresIn: 3600,
        user: {
          email: 'customer@test.local',
          fullName: 'Test Customer',
          role: 'CUSTOMER',
          availability: 'UNAVAILABLE',
        },
      });
      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(res.body.user.password).toBeUndefined();

      const me = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', authHeader(res.body.accessToken))
        .expect(200);
      expect(me.body.email).toBe('customer@test.local');
      expect(me.body.id).toBe(res.body.user.id);
      expect(me.body.passwordHash).toBeUndefined();
    });

    it('rejects a wrong password and an unknown email with the same generic 401', async () => {
      const wrongPassword = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'customer@test.local', password: 'WrongPassword1!' })
        .expect(401);
      const unknownEmail = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'nobody@test.local', password: 'Customer@123!' })
        .expect(401);

      expect(wrongPassword.body.code).toBe('INVALID_CREDENTIALS');
      expect(unknownEmail.body.code).toBe('INVALID_CREDENTIALS');
      expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
      expect(wrongPassword.body.success).toBe(false);
    });

    it('validates login input and rejects unknown properties', async () => {
      const malformed = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'not-an-email', password: 'x' })
        .expect(400);
      expect(malformed.body.code).toBe('VALIDATION_ERROR');
      expect(malformed.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'email', message: expect.any(String) })]),
      );

      const extraField = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'customer@test.local', password: 'Customer@123!', role: 'PROVIDER' })
        .expect(400);
      expect(extraField.body.code).toBe('VALIDATION_ERROR');
      expect(extraField.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'role', message: expect.any(String) })]),
      );
    });

    it('returns a sanitised validation error for malformed JSON bodies', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email": "customer@test.local"');

      expect(response.status).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(response.body.message).toBe('Request validation failed.');
      expect(response.body.details).toBeUndefined();
      expect(typeof response.body.requestId).toBe('string');
      expect(response.body.requestId).toBe(response.headers['x-request-id']);
    });

    it('rejects a disabled account', async () => {
      await createUser(ctx.prisma, {
        role: Role.CUSTOMER,
        email: 'disabled@test.local',
        password: 'Customer@123!',
        isActive: false,
      });
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'disabled@test.local', password: 'Customer@123!' })
        .expect(401);
    });
  });

  describe('Authentication guard & error envelope', () => {
    it('returns a consistent 401 envelope for missing or invalid bearer tokens', async () => {
      const missing = await request(app.getHttpServer()).get('/requests').expect(401);
      expect(missing.body).toMatchObject({
        success: false,
        statusCode: 401,
        error: 'Unauthorized',
        code: 'UNAUTHORIZED',
        path: '/requests',
        method: 'GET',
      });
      expect(typeof missing.body.requestId).toBe('string');
      expect(typeof missing.body.timestamp).toBe('string');

      const invalid = await request(app.getHttpServer())
        .get('/requests')
        .set('Authorization', 'Bearer not.a.jwt')
        .expect(401);
      expect(invalid.body.code).toBe('UNAUTHORIZED');
    });

    it('returns a 404 envelope for unknown routes', async () => {
      const res = await request(app.getHttpServer()).get('/does-not-exist').expect(404);
      expect(res.body).toMatchObject({
        success: false,
        statusCode: 404,
        code: 'NOT_FOUND',
        path: '/does-not-exist',
      });
    });
  });

  describe('PATCH /providers/me/availability', () => {
    it('allows providers to toggle availability and optionally update their coordinates', async () => {
      const provider = await createUser(ctx.prisma, {
        role: Role.PROVIDER,
        availability: AvailabilityStatus.AVAILABLE,
        latitude: 30.0444,
        longitude: 31.2357,
      });
      const token = await loginAs(ctx, provider);

      const unavailable = await request(app.getHttpServer())
        .patch('/providers/me/availability')
        .set('Authorization', authHeader(token))
        .send({ availability: 'UNAVAILABLE' })
        .expect(200);
      expect(unavailable.body).toMatchObject({
        id: provider.id,
        email: provider.email,
        availability: 'UNAVAILABLE',
        currentLatitude: 30.0444,
        currentLongitude: 31.2357,
      });
      expect(unavailable.body.passwordHash).toBeUndefined();

      const availableWithLocation = await request(app.getHttpServer())
        .patch('/providers/me/availability')
        .set('Authorization', authHeader(token))
        .send({ availability: 'AVAILABLE', latitude: 30.0123, longitude: 31.4567 })
        .expect(200);
      expect(availableWithLocation.body).toMatchObject({
        availability: 'AVAILABLE',
        currentLatitude: 30.0123,
        currentLongitude: 31.4567,
      });

      const dbUser = await ctx.prisma.user.findUniqueOrThrow({ where: { id: provider.id } });
      expect(dbUser.availability).toBe('AVAILABLE');
      expect(dbUser.currentLatitude).toBe(30.0123);
      expect(dbUser.currentLongitude).toBe(31.4567);
    });

    it('forbids customers and rejects invalid input', async () => {
      const customer = await createUser(ctx.prisma, { role: Role.CUSTOMER });
      const provider = await createUser(ctx.prisma, { role: Role.PROVIDER });
      const customerToken = await loginAs(ctx, customer);
      const providerToken = await loginAs(ctx, provider);

      const forbidden = await request(app.getHttpServer())
        .patch('/providers/me/availability')
        .set('Authorization', authHeader(customerToken))
        .send({ availability: 'AVAILABLE' })
        .expect(403);
      expect(forbidden.body.code).toBe('INSUFFICIENT_ROLE');

      const invalidEnum = await request(app.getHttpServer())
        .patch('/providers/me/availability')
        .set('Authorization', authHeader(providerToken))
        .send({ availability: 'BUSY' })
        .expect(400);
      expect(invalidEnum.body.code).toBe('VALIDATION_ERROR');

      const loneLatitude = await request(app.getHttpServer())
        .patch('/providers/me/availability')
        .set('Authorization', authHeader(providerToken))
        .send({ availability: 'AVAILABLE', latitude: 30.1 })
        .expect(400);
      expect(loneLatitude.body.code).toBe('VALIDATION_ERROR');
      expect(loneLatitude.body.details[0].field).toBe('latitude');

      const outOfRange = await request(app.getHttpServer())
        .patch('/providers/me/availability')
        .set('Authorization', authHeader(providerToken))
        .send({ availability: 'AVAILABLE', latitude: 91, longitude: 31 })
        .expect(400);
      expect(outOfRange.body.code).toBe('VALIDATION_ERROR');

      const extra = await request(app.getHttpServer())
        .patch('/providers/me/availability')
        .set('Authorization', authHeader(providerToken))
        .send({ availability: 'AVAILABLE', role: 'CUSTOMER' })
        .expect(400);
      expect(extra.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /providers/available (geolocation discovery + Redis cache)', () => {
    it('returns only available providers inside the radius, nearest first, and invalidates cache on availability changes', async () => {
      const customer = await createUser(ctx.prisma, { role: Role.CUSTOMER });
      const near = await createUser(ctx.prisma, {
        role: Role.PROVIDER,
        fullName: 'Near Provider',
        latitude: 30.07,
        longitude: 31.22,
        availability: AvailabilityStatus.AVAILABLE,
      });
      const far = await createUser(ctx.prisma, {
        role: Role.PROVIDER,
        fullName: 'Far Provider',
        latitude: 30.3,
        longitude: 31.4,
        availability: AvailabilityStatus.AVAILABLE,
      });
      await createUser(ctx.prisma, {
        role: Role.PROVIDER,
        fullName: 'Unavailable Provider',
        latitude: 30.0601,
        longitude: 31.2201,
        availability: AvailabilityStatus.UNAVAILABLE,
      });

      const customerToken = await loginAs(ctx, customer);
      const nearToken = await loginAs(ctx, near);
      const farToken = await loginAs(ctx, far);

      const close = await request(app.getHttpServer())
        .get('/providers/available?lat=30.06&lng=31.22&radiusKm=15')
        .set('Authorization', authHeader(customerToken))
        .expect(200);

      expect(close.body.data).toHaveLength(1);
      expect(close.body.data[0]).toMatchObject({
        id: near.id,
        fullName: 'Near Provider',
        availability: 'AVAILABLE',
      });
      expect(close.body.data[0].distanceKm).toBeGreaterThan(1);
      expect(close.body.data[0].distanceKm).toBeLessThan(2);
      expect(close.body.data[0].email).toBeUndefined();
      expect(close.body.meta).toMatchObject({ radiusKm: 15, limit: 10, count: 1 });

      const wider = await request(app.getHttpServer())
        .get('/providers/available?lat=30.06&lng=31.22&radiusKm=50&limit=5')
        .set('Authorization', authHeader(customerToken))
        .expect(200);
      expect(wider.body.data.map((provider: { id: string }) => provider.id)).toEqual([near.id, far.id]);
      expect(wider.body.data[0].distanceKm).toBeLessThan(wider.body.data[1].distanceKm);
      // The unavailable provider is much closer but must never be discoverable.
      expect(
        wider.body.data.some(
          (provider: { fullName: string }) => provider.fullName === 'Unavailable Provider',
        ),
      ).toBe(false);

      // Second identical call is served from the cached result.
      const cached = await request(app.getHttpServer())
        .get('/providers/available?lat=30.06&lng=31.22&radiusKm=15')
        .set('Authorization', authHeader(customerToken))
        .expect(200);
      expect(cached.body).toEqual(close.body);

      // Changing availability bumps the cache version, so the cached entry is no longer served.
      await request(app.getHttpServer())
        .patch('/providers/me/availability')
        .set('Authorization', authHeader(nearToken))
        .send({ availability: 'UNAVAILABLE' })
        .expect(200);

      const afterInvalidation = await request(app.getHttpServer())
        .get('/providers/available?lat=30.06&lng=31.22&radiusKm=15')
        .set('Authorization', authHeader(customerToken))
        .expect(200);
      expect(afterInvalidation.body.data).toEqual([]);

      await request(app.getHttpServer())
        .patch('/providers/me/availability')
        .set('Authorization', authHeader(farToken))
        .send({ availability: 'UNAVAILABLE' })
        .expect(200);
      const noneLeft = await request(app.getHttpServer())
        .get('/providers/available?lat=30.06&lng=31.22&radiusKm=50')
        .set('Authorization', authHeader(customerToken))
        .expect(200);
      expect(noneLeft.body.data).toEqual([]);
    });

    it('validates the query and requires authentication', async () => {
      await request(app.getHttpServer()).get('/providers/available?lat=30&lng=31').expect(401);

      const customer = await createUser(ctx.prisma, { role: Role.CUSTOMER });
      const token = await loginAs(ctx, customer);

      const missingLat = await request(app.getHttpServer())
        .get('/providers/available?lng=31')
        .set('Authorization', authHeader(token))
        .expect(400);
      expect(missingLat.body.code).toBe('VALIDATION_ERROR');

      const badLat = await request(app.getHttpServer())
        .get('/providers/available?lat=95&lng=31')
        .set('Authorization', authHeader(token))
        .expect(400);
      expect(badLat.body.code).toBe('VALIDATION_ERROR');
    });
  });
});
