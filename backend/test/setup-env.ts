import * as dotenv from 'dotenv';
import * as path from 'path';
import {
  assertDedicatedTestDatabaseUrl,
  ensureDedicatedTestRedisUrl,
} from '../src/common/utils/test-safety';

// Optional local override file (gitignored). Existing process.env values win.
dotenv.config({ path: path.resolve(__dirname, '..', '.env.test') });

process.env.NODE_ENV = 'test';

// Tests must never inherit an ambient DATABASE_URL. Always resolve the test
// database from TEST_DATABASE_URL (or the local default) and require its name
// to end with "_test" so resetDatabase() can never truncate a real database.
const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ||
  'postgresql://serviceflow:serviceflow_local_password@localhost:5432/serviceflow_test?schema=public';
assertDedicatedTestDatabaseUrl(testDatabaseUrl, 'the test suite');
process.env.TEST_DATABASE_URL = testDatabaseUrl;
process.env.DATABASE_URL = testDatabaseUrl;

// Keep tests out of Redis DB 0. A dedicated logical database plus scoped
// ServiceFlow-prefixed deletion ensures sibling keys are never touched.
process.env.REDIS_URL = ensureDedicatedTestRedisUrl(
  process.env.REDIS_URL || 'redis://localhost:6379',
);

process.env.JWT_SECRET = 'test-only-jwt-secret-please-do-not-use-in-production-123456';
process.env.JWT_EXPIRES_IN = '1h';
process.env.LOG_LEVEL = 'silent';
process.env.LOG_PRETTY = 'false';
process.env.CORS_ORIGINS = 'http://localhost:5173,http://localhost:8080';

// Keep throttling out of the way of the integration suite. Login throttling is
// covered by its own configuration; the functional suite issues many logins.
process.env.GLOBAL_THROTTLE_LIMIT = '100000';
process.env.AUTH_THROTTLE_LIMIT = '100000';
process.env.THROTTLE_TTL_MS = '60000';

// Single-instance WS for tests; Redis cache still runs against the test Redis.
process.env.WS_REDIS_ADAPTER = 'false';
process.env.WS_REVALIDATE_INTERVAL_MS = '200';
process.env.CACHE_TTL_SECONDS = '30';
