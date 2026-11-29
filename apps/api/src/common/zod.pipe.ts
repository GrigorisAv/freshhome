import { Injectable, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { AppError } from './errors.js';

export class ValidationError extends AppError {
  constructor(public readonly issues: Array<{ path: string; message: string }>) {
    super(400, 'VALIDATION_FAILED', 'Validation failed');
    const response = this.getResponse() as Record<string, unknown>;
    response['issues'] = issues;
  }
}

@Injectable()
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new ValidationError(
        result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      );
    }
    return result.data;
  }
}
