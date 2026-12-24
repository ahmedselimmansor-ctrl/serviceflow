import { randomUUID } from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { IncomingHttpHeaders } from 'http';

const MAX_REQUEST_ID_LENGTH = 128;

/**
 * Reuses a short, non-empty X-Request-Id sent by the caller; otherwise
 * generates a UUID. Shared by the early middleware (so even body-parser
 * failures get a correlation id) and the pino HTTP logger.
 */
export function resolveRequestId(req: { headers: IncomingHttpHeaders }): string {
  const header = req.headers['x-request-id'];
  return typeof header === 'string' && header.length > 0 && header.length <= MAX_REQUEST_ID_LENGTH
    ? header
    : randomUUID();
}

/**
 * Registered before Nest's body parser so that malformed JSON bodies rejected
 * by Express still carry the same request id in both headers and error body.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const current = (req as Request & { id?: unknown }).id;
  const id = typeof current === 'string' && current.length > 0 ? current : resolveRequestId(req);
  (req as Request & { id?: string }).id = id;
  res.setHeader('x-request-id', id);
  next();
}
