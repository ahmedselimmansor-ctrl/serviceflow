import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { STATUS_CODES } from 'http';
import { Request, Response } from 'express';
import { AppException } from '../exceptions/app.exception';

interface ErrorEnvelope {
  success: false;
  statusCode: number;
  error: string;
  code: string;
  message: string;
  details?: unknown;
  path: string;
  method: string;
  requestId: string | null;
  timestamp: string;
}

function defaultCodeForStatus(status: number): string {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return 'BAD_REQUEST';
    case HttpStatus.UNAUTHORIZED:
      return 'UNAUTHORIZED';
    case HttpStatus.FORBIDDEN:
      return 'FORBIDDEN';
    case HttpStatus.NOT_FOUND:
      return 'NOT_FOUND';
    case HttpStatus.CONFLICT:
      return 'CONFLICT';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'RATE_LIMITED';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR';
  }
}

/**
 * Converts every thrown error into one predictable JSON envelope. 5xx causes
 * are logged with stack traces, while 4xx responses stay concise and never leak
 * internals (stack traces, SQL, credentials) to clients.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      // Gateways have their own error handling; rethrow unexpected non-HTTP errors.
      throw exception;
    }

    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request & { id?: string | number }>();
    const response = ctx.getResponse<Response>();

    const requestId = request.id !== undefined ? String(request.id) : null;
    const path = request.originalUrl || request.url;
    const method = request.method;

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred. Please try again later.';
    let details: unknown;
    let errorTitle: string = STATUS_CODES[500] || 'Internal Server Error';

    if (exception instanceof AppException) {
      statusCode = exception.getStatus();
      code = exception.code;
      message = exception.message;
      details = exception.details;
      errorTitle = STATUS_CODES[statusCode] || 'Error';
    } else if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      errorTitle = STATUS_CODES[statusCode] || 'Error';
      code = defaultCodeForStatus(statusCode);
      const payload = exception.getResponse();

      if (typeof payload === 'string') {
        message = payload;
      } else if (payload && typeof payload === 'object') {
        const body = payload as Record<string, unknown>;
        const rawMessage = body.message;

        if (Array.isArray(rawMessage)) {
          code = 'VALIDATION_ERROR';
          message = 'Request validation failed.';
          details = rawMessage;
        } else if (typeof rawMessage === 'string') {
          message = rawMessage;
          if (typeof body.code === 'string') code = body.code;
          if (body.details !== undefined) details = body.details;
        }
        if (typeof body.code === 'string') code = body.code;
      }

      if (statusCode === HttpStatus.TOO_MANY_REQUESTS) {
        code = 'RATE_LIMITED';
        message = 'Too many requests. Please wait a moment and try again.';
      } else if (statusCode === HttpStatus.UNAUTHORIZED) {
        code = 'UNAUTHORIZED';
        message = 'Authentication is required to access this resource.';
      } else if (statusCode === HttpStatus.NOT_FOUND && code === 'NOT_FOUND') {
        message = `Route ${method} ${path} was not found.`;
      } else if (statusCode === HttpStatus.BAD_REQUEST && code === 'BAD_REQUEST') {
        // Framework-level 400s (e.g. Express body-parser SyntaxError or a
        // malformed URI) arrive as plain BadRequestException. Normalise them
        // so parser internals never leak to clients.
        code = 'VALIDATION_ERROR';
        message = 'Request validation failed.';
        details = undefined;
      }
    } else {
      this.logger.error(
        `Unhandled exception on ${method} ${path} (requestId=${requestId ?? 'n/a'})`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    if (statusCode >= 500) {
      this.logger.error(
        `${method} ${path} -> ${statusCode} ${code} (requestId=${requestId ?? 'n/a'})`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    const body: ErrorEnvelope = {
      success: false,
      statusCode,
      error: errorTitle,
      code,
      message,
      ...(details !== undefined ? { details } : {}),
      path,
      method,
      requestId,
      timestamp: new Date().toISOString(),
    };

    if (response.headersSent) return;
    response.status(statusCode).json(body);
  }
}
