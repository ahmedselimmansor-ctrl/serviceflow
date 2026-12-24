import { Injectable, PipeTransform } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { AppException } from '../exceptions/app.exception';

@Injectable()
export class ParseUuidPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !isUUID(value, 'all')) {
      throw AppException.badRequest('VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'id', message: 'id must be a valid UUID.' },
      ]);
    }
    return value;
  }
}
