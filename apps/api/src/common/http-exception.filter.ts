import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import type { ApiErrorBody } from '@freshhome/shared';
import { Prisma } from '../generated/prisma/client.js';

/** Normalizes every error into ApiErrorBody and never leaks internals. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') return;
    const res = host.switchToHttp().getResponse<Response>();
    const body = this.toBody(exception);
    if (body.statusCode >= 500) this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    res.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown): ApiErrorBody {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const r = exception.getResponse();
      if (typeof r === 'object' && r !== null && 'code' in r) return r as ApiErrorBody;
      const message = typeof r === 'string' ? r : ((r as { message?: string }).message ?? exception.message);
      return { statusCode: status, code: status === 429 ? 'RATE_LIMITED' : httpCode(status), message: String(message) };
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') return { statusCode: 409, code: 'CONFLICT', message: 'Duplicate value' };
      if (exception.code === 'P2025') return { statusCode: 404, code: 'NOT_FOUND', message: 'Not found' };
    }
    return { statusCode: 500, code: 'INTERNAL', message: 'Something went wrong' };
  }
}

function httpCode(status: number): string {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    default:
      return status >= 500 ? 'INTERNAL' : 'BAD_REQUEST';
  }
}
