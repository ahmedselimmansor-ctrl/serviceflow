import { HttpException, HttpStatus } from '@nestjs/common';

export interface ValidationDetail {
  field?: string;
  message: string;
}

/**
 * Application-level exception carrying a stable, machine-readable `code`
 * alongside a human-friendly message. AllExceptionsFilter serialises it into
 * the consistent error envelope returned by every endpoint.
 */
export class AppException extends HttpException {
  constructor(
    public readonly code: string,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    public readonly details?: unknown,
  ) {
    super({ code, message, ...(details !== undefined ? { details } : {}) }, status);
  }

  static badRequest(code: string, message: string, details?: unknown): AppException {
    return new AppException(code, message, HttpStatus.BAD_REQUEST, details);
  }

  static unauthorized(
    code = 'UNAUTHORIZED',
    message = 'Authentication is required to access this resource.',
  ): AppException {
    return new AppException(code, message, HttpStatus.UNAUTHORIZED);
  }

  static forbidden(
    code = 'FORBIDDEN',
    message = 'You do not have permission to perform this action.',
  ): AppException {
    return new AppException(code, message, HttpStatus.FORBIDDEN);
  }

  static notFound(code: string, message: string): AppException {
    return new AppException(code, message, HttpStatus.NOT_FOUND);
  }

  static conflict(code: string, message: string, details?: unknown): AppException {
    return new AppException(code, message, HttpStatus.CONFLICT, details);
  }
}
