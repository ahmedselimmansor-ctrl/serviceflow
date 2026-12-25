import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/** Namespace for every key created by ServiceFlow. */
export const SERVICE_KEY_PREFIX = 'serviceflow:';

/**
 * Small Redis wrapper used for cache-aside reads and cache versioning.
 *
 * Redis is treated as an optimisation, never as a source of truth: if it is
 * unavailable, reads and writes degrade gracefully to the database so that
 * booking/assignment correctness is unaffected.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;
  private readonly databaseIndex: number;
  private lastErrorLogAt = 0;

  constructor(config: ConfigService) {
    const url = config.getOrThrow<string>('REDIS_URL');
    this.databaseIndex = parseRedisDatabaseIndex(url);
    this.client = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2000,
      retryStrategy: (times) => Math.min(times * 250, 2000),
    });

    this.client.on('error', (error: Error) => {
      const now = Date.now();
      if (now - this.lastErrorLogAt > 10_000) {
        this.lastErrorLogAt = now;
        this.logger.warn(`Redis unavailable - continuing with database fallback (${error.message})`);
      }
    });
  }

  async getJson<T>(key: string): Promise<T | null> {
    try {
      const value = await this.client.get(key);
      if (!value) return null;
      return JSON.parse(value) as T;
    } catch (error) {
      this.logger.debug(`Cache read failed for ${key}: ${(error as Error).message}`);
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (error) {
      this.logger.debug(`Cache write failed for ${key}: ${(error as Error).message}`);
    }
  }

  async del(key: string): Promise<void> {
    try {
      await this.client.del(key);
    } catch (error) {
      this.logger.debug(`Cache delete failed for ${key}: ${(error as Error).message}`);
    }
  }

  async getNumber(key: string): Promise<number | null> {
    try {
      const raw = await this.client.get(key);
      if (raw === null) return null;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  /** Atomically increments a counter (used as a cache version). Returns null if Redis is down. */
  async increment(key: string): Promise<number | null> {
    try {
      return await this.client.incr(key);
    } catch (error) {
      this.logger.debug(`Cache increment failed for ${key}: ${(error as Error).message}`);
      return null;
    }
  }

  async ping(): Promise<boolean> {
    try {
      const result = await this.client.ping();
      return result === 'PONG';
    } catch {
      return false;
    }
  }

  /**
   * Test helper: removes only ServiceFlow-prefixed keys from the dedicated
   * test Redis database. Never uses FLUSHDB/FLUSHALL and never runs outside
   * NODE_ENV=test on DB 0, so a shared Redis instance cannot be wiped.
   */
  async clearTestCache(): Promise<void> {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('Refusing to clear Redis cache outside NODE_ENV=test.');
    }
    if (!Number.isInteger(this.databaseIndex) || this.databaseIndex < 1) {
      throw new Error(
        'Refusing to clear Redis database 0 during tests; configure a dedicated non-zero test Redis DB (e.g. /15).',
      );
    }

    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.client.scan(
          cursor,
          'MATCH',
          `${SERVICE_KEY_PREFIX}*`,
          'COUNT',
          100,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await this.client.unlink(...keys);
        }
      } while (cursor !== '0');
    } catch (error) {
      // Ignore: tests that do not configure Redis still work with DB fallback.
      this.logger.debug(`Test cache cleanup skipped: ${(error as Error).message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}

function parseRedisDatabaseIndex(url: string): number {
  try {
    const parsed = new URL(url);
    const rawDb = parsed.pathname.replace(/^\//, '');
    if (rawDb === '') return 0;
    const db = Number(rawDb);
    return Number.isInteger(db) ? db : 0;
  } catch {
    return 0;
  }
}
