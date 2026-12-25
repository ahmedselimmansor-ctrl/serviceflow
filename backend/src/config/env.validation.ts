import { z } from 'zod';

const booleanFromString = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value) => {
    if (value === undefined) return true;
    if (typeof value === 'boolean') return value;
    return !['false', '0', 'no', 'off'].includes(value.toLowerCase());
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters long'),
  JWT_EXPIRES_IN: z.string().min(2).default('1h'),

  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:8080'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_PRETTY: booleanFromString,

  GLOBAL_THROTTLE_LIMIT: z.coerce.number().int().min(1).default(300),
  AUTH_THROTTLE_LIMIT: z.coerce.number().int().min(1).default(20),
  THROTTLE_TTL_MS: z.coerce.number().int().min(1000).default(60000),

  WS_REDIS_ADAPTER: booleanFromString,
  WS_REVALIDATE_INTERVAL_MS: z.coerce.number().int().min(100).max(3_600_000).default(5_000),
  CACHE_TTL_SECONDS: z.coerce.number().int().min(1).max(3600).default(30),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Validates process.env once at boot. Fails fast with a readable message
 * instead of throwing confusing errors later in the request lifecycle.
 */
export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const parsed = envSchema.safeParse(config);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration - ${details}`);
  }

  return { ...config, ...parsed.data };
}
