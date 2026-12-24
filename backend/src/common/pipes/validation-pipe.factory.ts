import { ValidationPipe } from '@nestjs/common';
import { ValidationError } from 'class-validator';
import { AppException, ValidationDetail } from '../exceptions/app.exception';

/**
 * Flattens class-validator's nested ValidationError tree into the stable
 * `{ field, message }[]` shape documented in the API reference and consumed
 * by the frontend's `ApiError.fieldErrors` helper.
 */
export function flattenValidationErrors(errors: ValidationError[], parentPath = ''): ValidationDetail[] {
  const details: ValidationDetail[] = [];

  for (const error of errors) {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;

    if (error.constraints) {
      for (const message of Object.values(error.constraints)) {
        details.push({ field, message });
      }
    }

    if (error.children && error.children.length > 0) {
      details.push(...flattenValidationErrors(error.children, field));
    }
  }

  return details;
}

/**
 * Shared global validation pipeline used by both the real application and the
 * e2e test harness so tests exercise the exact production behaviour.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    validationError: { target: false, value: false },
    exceptionFactory: (errors) =>
      AppException.badRequest(
        'VALIDATION_ERROR',
        'Request validation failed.',
        flattenValidationErrors(errors),
      ),
  });
}
