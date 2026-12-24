import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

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
  private lastErrorLogAt = 0;

  constructor(config: ConfigService) {
    const url = config.getOrThrow<string>('REDIS_URL');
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
        this.logger.warn(`Redis unavailable — continuing with database fallback (${error.message})`);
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

  /** Test helper: clears cache keys between test suites. Never exposed over HTTP. */
  async flushAllForTests(): Promise<void> {
    try {
      await this.client.flushdb();
    } catch {
      // Ignore: tests that do not configure Redis still work with DB fallback.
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
