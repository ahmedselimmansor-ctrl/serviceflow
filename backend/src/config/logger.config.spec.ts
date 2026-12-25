import { pino } from 'pino';
import { Writable } from 'stream';
import { LOG_REDACT_CENSOR, LOG_REDACT_PATHS } from './logger.config';

describe('application log redaction', () => {
  function captureLog(entry: Record<string, unknown>): string {
    let output = '';
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        output += chunk.toString();
        callback();
      },
    });
    const logger = pino(
      {
        level: 'info',
        redact: {
          paths: LOG_REDACT_PATHS,
          censor: LOG_REDACT_CENSOR,
        },
      },
      stream,
    );
    logger.info(entry, 'test log');
    return output;
  }

  it('redacts passwords, authorization headers, tokens and cookies from HTTP request logs', () => {
    const output = captureLog({
      req: {
        method: 'POST',
        url: '/auth/login',
        headers: {
          authorization: 'Bearer super-secret-jwt',
          cookie: 'session=top-secret-cookie',
        },
        body: {
          email: 'customer@demo.test',
          password: 'SuperSecretPassword!123',
          accessToken: 'secret-access-token',
          refreshToken: 'secret-refresh-token',
        },
      },
      res: {
        headers: { 'set-cookie': 'session=response-cookie' },
      },
    });

    expect(output).not.toContain('super-secret-jwt');
    expect(output).not.toContain('top-secret-cookie');
    expect(output).not.toContain('SuperSecretPassword!123');
    expect(output).not.toContain('secret-access-token');
    expect(output).not.toContain('secret-refresh-token');
    expect(output).not.toContain('response-cookie');
    expect(output).toContain(LOG_REDACT_CENSOR);
  });

  it('redacts nested credential objects and password hashes', () => {
    const output = captureLog({
      credentials: { password: 'NestedPassword!123' },
      user: { passwordHash: '$2b$12$abcdefghijklmnopqrstuv' },
      passwordHash: '$2b$12$top-level-hash',
    });

    expect(output).not.toContain('NestedPassword!123');
    expect(output).not.toContain('$2b$12$abcdefghijklmnopqrstuv');
    expect(output).not.toContain('$2b$12$top-level-hash');
    expect(output).toContain('[REDACTED]');
  });
});
