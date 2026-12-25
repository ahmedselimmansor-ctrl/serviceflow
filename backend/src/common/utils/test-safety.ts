/**
 * Safety guards for the automated test suite.
 *
 * Tests truncate application tables and invalidate cache keys. To make it
 * impossible for a misconfigured environment to touch a real database or a
 * shared Redis database, both the database name and Redis logical database
 * index are validated before any destructive test helper runs.
 */

export const TEST_DATABASE_SUFFIX = /_test$/i;
export const DEFAULT_TEST_REDIS_DB = 15;

const REDIS_DB_MIN = 1;
const REDIS_DB_MAX = 15;

export function assertDedicatedTestDatabaseName(
  databaseName: string,
  context = 'automated tests',
): void {
  const normalized = databaseName.trim();
  if (!normalized || !TEST_DATABASE_SUFFIX.test(normalized)) {
    throw new Error(
      `Refusing to run ${context} against PostgreSQL database "${normalized || '(empty)'}": ` +
        'the database name must end with "_test" (for example "serviceflow_test").',
    );
  }
}

export function assertDedicatedTestDatabaseUrl(
  connectionString: string,
  context = 'automated tests',
): string {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error(`Refusing to run ${context}: invalid PostgreSQL connection URL.`);
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(`Refusing to run ${context}: expected a postgres:// or postgresql:// URL.`);
  }

  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  assertDedicatedTestDatabaseName(databaseName, context);
  return databaseName;
}

/**
 * Tests must use a dedicated non-zero Redis logical database (default DB 15)
 * and only delete ServiceFlow-prefixed keys inside it - never FLUSHDB/FLUSHALL.
 */
export function ensureDedicatedTestRedisUrl(
  rawUrl: string,
  defaultDb = DEFAULT_TEST_REDIS_DB,
): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Refusing to run automated tests: invalid Redis URL.');
  }

  if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
    throw new Error('Refusing to run automated tests: expected a redis:// or rediss:// URL.');
  }

  const rawDb = parsed.pathname.replace(/^\//, '');
  if (rawDb === '') {
    parsed.pathname = `/${defaultDb}`;
  } else if (!/^\d+$/.test(rawDb)) {
    throw new Error(`Refusing to run automated tests against invalid Redis database "${rawDb}".`);
  }

  const db = Number(parsed.pathname.replace(/^\//, ''));
  if (!Number.isInteger(db) || db < REDIS_DB_MIN || db > REDIS_DB_MAX) {
    throw new Error(
      `Refusing to run automated tests against Redis database ${Number.isFinite(db) ? db : rawDb}: ` +
        `use a dedicated Redis database index ${REDIS_DB_MIN}-${REDIS_DB_MAX} (default ${defaultDb}).`,
    );
  }

  return parsed.toString();
}

export function assertTestRuntimeEnvironment(
  nodeEnv: string | undefined,
  actualDatabaseName: string,
): void {
  if (nodeEnv !== 'test') {
    throw new Error(
      `Refusing to reset test state when NODE_ENV is "${nodeEnv ?? 'unset'}" (expected "test").`,
    );
  }
  assertDedicatedTestDatabaseName(actualDatabaseName, 'automated test resets');
}
