import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AvailabilityStatus, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { requestIdMiddleware } from '../src/common/middleware/request-id.middleware';
import { createValidationPipe } from '../src/common/pipes/validation-pipe.factory';
import { assertTestRuntimeEnvironment } from '../src/common/utils/test-safety';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';

export interface TestContext {
  app: INestApplication;
  prisma: PrismaService;
  redis: RedisService;
}

export interface TestUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  password: string;
  token?: string;
}

let userCounter = 0;

/** Boots the real AppModule against the test PostgreSQL/Redis instances. */
export async function createTestApp(options: { listen?: boolean } = {}): Promise<TestContext> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });

  // Uses the same middleware and validation pipeline as main.ts. Guards,
  // filters and interceptors come from AppModule providers.
  app.use(requestIdMiddleware);
  app.useGlobalPipes(createValidationPipe());

  if (options.listen) {
    await app.listen(0, '127.0.0.1');
  } else {
    await app.init();
  }

  return {
    app,
    prisma: app.get(PrismaService),
    redis: app.get(RedisService),
  };
}

/**
 * Clears all application tables and cache keys between tests.
 *
 * Refuses to run unless NODE_ENV=test and the actually connected PostgreSQL
 * database name ends with "_test". Redis cleanup is scoped to the dedicated
 * test database and ServiceFlow-prefixed keys (no FLUSHDB/FLUSHALL).
 */
export async function resetDatabase(ctx: TestContext): Promise<void> {
  const [{ current_database: currentDatabase }] = await ctx.prisma.$queryRawUnsafe<
    Array<{ current_database: string }>
  >('SELECT current_database() AS current_database');

  assertTestRuntimeEnvironment(process.env.NODE_ENV, currentDatabase);

  await ctx.prisma.$executeRawUnsafe('TRUNCATE TABLE "service_requests", "users" RESTART IDENTITY CASCADE');
  await ctx.redis.clearTestCache();
}

export interface CreateUserOptions {
  role: Role;
  email?: string;
  password?: string;
  fullName?: string;
  availability?: AvailabilityStatus;
  latitude?: number | null;
  longitude?: number | null;
  isActive?: boolean;
}

export async function createUser(prisma: PrismaService, options: CreateUserOptions): Promise<TestUser> {
  userCounter += 1;
  const id = randomUUID();
  const roleLabel = options.role === Role.CUSTOMER ? 'customer' : 'provider';
  const email = options.email ?? `${roleLabel}${userCounter}-${id.slice(0, 8)}@test.local`;
  const password = options.password ?? (options.role === Role.CUSTOMER ? 'Customer@123!' : 'Provider@123!');
  const fullName =
    options.fullName ??
    (options.role === Role.CUSTOMER ? `Customer ${userCounter}` : `Provider ${userCounter}`);

  const isProvider = options.role === Role.PROVIDER;
  const availability = isProvider
    ? (options.availability ?? AvailabilityStatus.AVAILABLE)
    : AvailabilityStatus.UNAVAILABLE;

  let latitude: number | null = null;
  let longitude: number | null = null;
  if (isProvider) {
    const wantsNoLocation = options.latitude === null || options.longitude === null;
    if (!wantsNoLocation) {
      latitude = options.latitude ?? 30.0444;
      longitude = options.longitude ?? 31.2357;
    }
  }

  await prisma.user.create({
    data: {
      id,
      email,
      passwordHash: bcrypt.hashSync(password, 4), // low rounds keep the test suite fast
      fullName,
      role: options.role,
      availability,
      currentLatitude: latitude,
      currentLongitude: longitude,
      isActive: options.isActive ?? true,
    },
  });

  return { id, email, fullName, role: options.role, password };
}

export function authHeader(token: string): string {
  return `Bearer ${token}`;
}

export async function loginAs(ctx: TestContext, user: Pick<TestUser, 'email' | 'password'>): Promise<string> {
  const response = await request(ctx.app.getHttpServer())
    .post('/auth/login')
    .send({ email: user.email, password: user.password });

  if (response.status !== 200 || typeof response.body.accessToken !== 'string') {
    throw new Error(
      `Login helper failed for ${user.email}: ${response.status} ${JSON.stringify(response.body)}`,
    );
  }

  return response.body.accessToken as string;
}

export function defaultRequestPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    pickupLatitude: 30.06,
    pickupLongitude: 31.22,
    pickupLabel: 'Zamalek, Cairo',
    destinationLatitude: 29.96,
    destinationLongitude: 31.26,
    destinationLabel: 'Maadi, Cairo',
    notes: 'Two sealed boxes.',
    ...overrides,
  };
}

export async function createRequest(
  ctx: TestContext,
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<Record<string, any>> {
  const response = await request(ctx.app.getHttpServer())
    .post('/requests')
    .set('Authorization', authHeader(token))
    .send(defaultRequestPayload(overrides))
    .expect(201);
  return response.body;
}
