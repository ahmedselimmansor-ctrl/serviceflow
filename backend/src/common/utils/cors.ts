const DEFAULT_ORIGINS = 'http://localhost:5173,http://localhost:8080';

/**
 * Parses CORS_ORIGINS from the environment. Used both by the HTTP server and
 * the Socket.IO gateway (which cannot inject ConfigService into its decorator).
 */
export function getAllowedOrigins(): string[] {
  return (process.env.CORS_ORIGINS || DEFAULT_ORIGINS)
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function isOriginAllowed(origin: string | undefined, allowedOrigins = getAllowedOrigins()): boolean {
  if (!origin) return true; // Non-browser clients (curl, server-to-server) send no Origin header.
  if (allowedOrigins.includes('*')) return true;
  return allowedOrigins.includes(origin);
}
