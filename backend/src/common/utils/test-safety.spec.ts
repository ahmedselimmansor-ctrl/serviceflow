import {
  assertDedicatedTestDatabaseName,
  assertDedicatedTestDatabaseUrl,
  assertTestRuntimeEnvironment,
  ensureDedicatedTestRedisUrl,
} from './test-safety';

describe('test safety guards', () => {
  describe('PostgreSQL test database guards', () => {
    it('accepts dedicated databases whose name ends with _test', () => {
      expect(() => assertDedicatedTestDatabaseName('serviceflow_test')).not.toThrow();
      expect(() => assertDedicatedTestDatabaseName('serviceflow_ci_test')).not.toThrow();
      expect(
        assertDedicatedTestDatabaseUrl(
          'postgresql://serviceflow:pass@localhost:5432/serviceflow_test?schema=public',
        ),
      ).toBe('serviceflow_test');
    });

    it.each(['serviceflow', 'postgres', 'serviceflow_test_backup', 'production', ''])(
      'rejects non-test database name "%s"',
      (name) => {
        expect(() => assertDedicatedTestDatabaseName(name)).toThrow(/must end with "_test"/);
      },
    );

    it('rejects non-PostgreSQL and malformed test database URLs', () => {
      expect(() => assertDedicatedTestDatabaseUrl('mysql://localhost/serviceflow_test')).toThrow(
        /postgres/,
      );
      expect(() => assertDedicatedTestDatabaseUrl('not a url')).toThrow(/invalid PostgreSQL/);
      expect(() => assertDedicatedTestDatabaseUrl('postgresql://localhost:5432/serviceflow')).toThrow(
        /must end with "_test"/,
      );
    });

    it('requires NODE_ENV=test before any test-state reset', () => {
      expect(() => assertTestRuntimeEnvironment('test', 'serviceflow_test')).not.toThrow();
      expect(() => assertTestRuntimeEnvironment('production', 'serviceflow_test')).toThrow(
        /NODE_ENV/,
      );
      expect(() => assertTestRuntimeEnvironment(undefined, 'serviceflow_test')).toThrow(/NODE_ENV/);
      expect(() => assertTestRuntimeEnvironment('test', 'serviceflow')).toThrow(/must end with "_test"/);
    });
  });

  describe('Redis test database guards', () => {
    it('keeps explicit dedicated Redis DB indexes and defaults missing indexes to DB 15', () => {
      expect(ensureDedicatedTestRedisUrl('redis://localhost:6380/15')).toBe(
        'redis://localhost:6380/15',
      );
      expect(ensureDedicatedTestRedisUrl('redis://localhost:6379')).toBe(
        'redis://localhost:6379/15',
      );
      expect(ensureDedicatedTestRedisUrl('redis://localhost:6379/')).toBe(
        'redis://localhost:6379/15',
      );
      expect(ensureDedicatedTestRedisUrl('rediss://redis.example.test:6380/3')).toBe(
        'rediss://redis.example.test:6380/3',
      );
    });

    it.each([
      'redis://localhost:6379/0',
      'redis://localhost:6379/16',
      'redis://localhost:6379/not-a-db',
      'http://localhost:6379/15',
      'not a url',
    ])('rejects unsafe Redis test URL "%s"', (url) => {
      expect(() => ensureDedicatedTestRedisUrl(url)).toThrow(/Refusing to run automated tests/);
    });
  });
});
