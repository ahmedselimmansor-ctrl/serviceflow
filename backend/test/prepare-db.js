#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * Prepares the PostgreSQL test database before the e2e suite:
 *   1. Reads backend/.env.test if present (otherwise uses local defaults matching compose).
 *   2. Refuses any database whose name does not end with "_test".
 *   3. Creates the test database when missing (connects to the maintenance DB).
 *   4. Applies all Prisma migrations with `prisma migrate deploy`.
 */
const path = require('path');
const { spawnSync } = require('child_process');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '.env.test') });

const testUrl =
  process.env.TEST_DATABASE_URL ||
  'postgresql://serviceflow:serviceflow_local_password@localhost:5432/serviceflow_test?schema=public';

const rootDir = path.join(__dirname, '..');

async function main() {
  let parsed;
  try {
    parsed = new URL(testUrl);
  } catch {
    console.error('[test-db] Refusing to prepare database: TEST_DATABASE_URL is not a valid URL.');
    process.exit(1);
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    console.error('[test-db] Refusing to prepare database: TEST_DATABASE_URL must be a PostgreSQL URL.');
    process.exit(1);
  }

  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!dbName) {
    console.error('[test-db] Refusing to prepare database: TEST_DATABASE_URL must include a database name.');
    process.exit(1);
  }
  if (!/_test$/i.test(dbName)) {
    console.error(
      `[test-db] Refusing to prepare non-test database "${dbName}": ` +
        'the database name must end with "_test" (for example "serviceflow_test").',
    );
    process.exit(1);
  }

  const adminUrl = new URL(testUrl);
  adminUrl.pathname = '/postgres';
  adminUrl.search = '';

  const client = new Client({ connectionString: adminUrl.toString(), connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
  } catch (error) {
    console.error(
      `[test-db] Could not connect to PostgreSQL at ${adminUrl.host}. ` +
        'Start dependencies first (e.g. `docker compose up -d db redis`) and check backend/.env.test. ' +
        `Underlying error: ${error.message}`,
    );
    process.exit(1);
  }

  try {
    const result = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (result.rowCount === 0) {
      const safeName = dbName.replace(/"/g, '""');
      await client.query(`CREATE DATABASE "${safeName}"`);
      console.log(`[test-db] Created database "${dbName}".`);
    }
  } finally {
    await client.end();
  }

  const prismaBinary = path.join(
    rootDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'prisma.cmd' : 'prisma',
  );

  const result = spawnSync(prismaBinary, ['migrate', 'deploy'], {
    cwd: rootDir,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: testUrl },
  });

  if (result.error) {
    console.error('[test-db] Failed to launch Prisma CLI:', result.error.message);
    process.exit(1);
  }

  process.exit(result.status ?? 1);
}

main().catch((error) => {
  console.error('[test-db] Unexpected error:', error);
  process.exit(1);
});
