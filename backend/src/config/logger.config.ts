/**
 * Sensitive fields that must never appear in application logs.
 *
 * `pino-http` logs request metadata; these paths defensively censor passwords,
 * tokens, cookies and API keys even if a future serializer or error payload
 * attaches request/response bodies to a log entry.
 */
export const LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.currentPassword',
  'req.body.newPassword',
  'req.body.accessToken',
  'req.body.refreshToken',
  'req.body.token',
  'req.body.email',
  'password',
  'passwordHash',
  '*.password',
  '*.passwordHash',
  '*.accessToken',
  '*.refreshToken',
];

export const LOG_REDACT_CENSOR = '[REDACTED]';
