import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AvailabilityStatus, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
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
export async function createTestApp(): Promise<TestContext> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });

  // Mirrors main.ts's global validation behavior. Guards, filters and
  // interceptors come from AppModule providers (APP_GUARD / APP_FILTER).
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      validationError: { target: false, value: false },
    }),
  );

  await app.init();

  return {
    app,
    prisma: app.get(PrismaService),
    redis: app.get(RedisService),
  };
}

/** Clears all application tables and cache between tests. */
export async function resetDatabase(ctx: TestContext): Promise<void> {
  await ctx.prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "service_requests", "users" RESTART IDENTITY CASCADE',
  );
  await ctx.redis.flushAllForTests();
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

export async function createUser(
  prisma: PrismaService,
  options: CreateUserOptions,
): Promise<TestUser> {
  userCounter += 1;
  const id = randomUUID();
  const roleLabel = options.role === Role.CUSTOMER ? 'customer' : 'provider';
  const email = options.email ?? `${roleLabel}${userCounter}-${id.slice(0, 8)}@test.local`;
  const password = options.password ?? (options.role === Role.CUSTOMER ? 'Customer@123!' : 'Provider@123!');
  const fullName =
    options.fullName ?? (options.role === Role.CUSTOMER ? `Customer ${userCounter}` : `Provider ${userCounter}`);

  const isProvider = options.role === Role.PROVIDER;
  const availability = isProvider
    ? options.availability ?? AvailabilityStatus.AVAILABLE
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
