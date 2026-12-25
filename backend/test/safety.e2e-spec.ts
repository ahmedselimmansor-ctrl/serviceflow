import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { spawnSync } from 'child_process';
import Redis from 'ioredis';
import * as path from 'path';
import {
  createTestApp,
  createUser,
  loginAs,
  resetDatabase,
  TestContext,
} from './helpers';
import { RedisService, SERVICE_KEY_PREFIX } from '../src/redis/redis.service';

const backendRoot = path.resolve(__dirname, '..');

function runNodeScript(
  script: string,
  envOverrides: Record<string, string>,
): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [script], {
    cwd: backendRoot,
    env: { ...process.env, ...envOverrides },
    encoding: 'utf8',
    timeout: 20_000,
  });
  return {
    status: result.status,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
  };
}

describe('Test isolation, seed safety and credential logging guards (e2e)', () => {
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

  it('runs against the dedicated test database and a non-zero Redis logical database', async () => {
    const [{ current_database: databaseName }] = await ctx.prisma.$queryRawUnsafe<
      Array<{ current_database: string }>
    >('SELECT current_database() AS current_database');
    expect(databaseName).toMatch(/_test$/);
    expect(databaseName).not.toBe('serviceflow');

    const redisUrl = new URL(process.env.REDIS_URL as string);
    expect(redisUrl.pathname).toBe('/15');
  });

  it('refuses to prepare a non-test PostgreSQL database', () => {
    const result = runNodeScript('test/prepare-db.js', {
      TEST_DATABASE_URL:
        'postgresql://serviceflow:serviceflow_local_password@localhost:5432/serviceflow?schema=public',
      DATABASE_URL:
        'postgresql://serviceflow:serviceflow_local_password@localhost:5432/serviceflow?schema=public',
    });

    expect(result.status).not.toBe(0);
    expect(result.output).toContain('Refusing to prepare non-test database "serviceflow"');
  });

  it('clears only ServiceFlow-prefixed keys in the dedicated test Redis DB', async () => {
    const client = new Redis(process.env.REDIS_URL as string, {
      maxRetriesPerRequest: 1,
    });
    try {
      const sentinelKey = 'outside-app:sentinel';
      const appKey = `${SERVICE_KEY_PREFIX}cache:test-sentinel`;

      await client.set(sentinelKey, 'keep-me', 'EX', 60);
      await client.set(appKey, 'delete-me', 'EX', 60);

      await resetDatabase(ctx);

      expect(await client.get(sentinelKey)).toBe('keep-me');
      expect(await client.get(appKey)).toBeNull();
      await client.del(sentinelKey);
    } finally {
      await client.quit().catch(() => {
        client.disconnect();
      });
    }
  });

  it('refuses destructive Redis cache cleanup outside NODE_ENV=test or against DB 0', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      await expect(ctx.redis.clearTestCache()).rejects.toThrow(/NODE_ENV=test/);

      process.env.NODE_ENV = 'test';
      const dbZeroUrl = (process.env.REDIS_URL as string).replace(/\/15$/, '/0');
      const fakeConfig = { getOrThrow: () => dbZeroUrl } as unknown as ConfigService;
      const unsafeRedis = new RedisService(fakeConfig);
      try {
        await expect(unsafeRedis.clearTestCache()).rejects.toThrow(/database 0/);
      } finally {
        await unsafeRedis.onModuleDestroy();
      }
    } finally {
      process.env.NODE_ENV = previousNodeEnv;
    }
  });

  it('refuses to run the demo seed in production and never prints passwords', async () => {
    const result = runNodeScript('prisma/seed.js', {
      NODE_ENV: 'production',
      SEED_SAMPLE_REQUESTS: 'false',
    });

    expect(result.status).not.toBe(0);
    expect(result.output).toContain('Refusing to run demo seed');
    expect(result.output).not.toContain('Customer@123!');
    expect(result.output).not.toContain('Provider@123!');
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it('runs the seed in development without logging passwords and creates working accounts', async () => {
    const customerPassword = 'SeedLogCheck-Customer!123';
    const providerPassword = 'SeedLogCheck-Provider!456';
    const result = runNodeScript('prisma/seed.js', {
      NODE_ENV: 'development',
      SEED_SAMPLE_REQUESTS: 'false',
      SEED_CUSTOMER_PASSWORD: customerPassword,
      SEED_PROVIDER_PASSWORD: providerPassword,
    });

    expect(result.status).toBe(0);
    expect(result.output).not.toContain(customerPassword);
    expect(result.output).not.toContain(providerPassword);
    expect(result.output).not.toContain('Customer@123!');
    expect(result.output).not.toContain('Provider@123!');

    const seededCustomer = await ctx.prisma.user.findUniqueOrThrow({
      where: { email: 'customer@demo.test' },
    });
    expect(seededCustomer.role).toBe(Role.CUSTOMER);
    expect(bcrypt.compareSync(customerPassword, seededCustomer.passwordHash)).toBe(true);
    expect(await ctx.prisma.user.count()).toBe(4);

    // The seeded customer can still log in through the real auth endpoint.
    await expect(
      loginAs(ctx, { email: 'customer@demo.test', password: customerPassword }),
    ).resolves.toEqual(expect.any(String));
  });

  it('still creates users through helpers after seeding (sanity check)', async () => {
    const user = await createUser(ctx.prisma, { role: Role.PROVIDER });
    expect(user.id).toBeTruthy();
  });
});
