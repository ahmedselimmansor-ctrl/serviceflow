import { Prisma } from '@prisma/client';

/**
 * Normalises unique-constraint violations across Prisma error shapes.
 *
 * Prisma surfaces violations of partial unique indexes (which are not declared
 * in schema.prisma) either as P2002 or as a raw-query P2010 error wrapping
 * PostgreSQL SQLSTATE 23505. Both mean the database rejected a duplicate.
 */
export function isUniqueConstraintViolation(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return true;

    if (error.code === 'P2010') {
      const meta = error.meta as { code?: string; message?: string } | undefined;
      if (meta?.code === '23505') return true;
      if (typeof meta?.message === 'string' && meta.message.includes('23505')) return true;
    }
  }

  if (typeof error === 'object' && error !== null) {
    const candidate = error as {
      code?: string;
      message?: string;
      meta?: { code?: string; message?: string; driverAdapterError?: unknown };
    };
    if (candidate.code === '23505') return true;
    if (candidate.meta?.code === '23505') return true;
    if (typeof candidate.message === 'string' && candidate.message.includes('23505')) return true;
  }

  return false;
}
