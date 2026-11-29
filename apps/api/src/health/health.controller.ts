import { Controller, Get, HttpException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/auth.decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Liveness: the process is up. Used by Railway's healthcheck. */
  @Get()
  live() {
    return { status: 'ok', uptimeSeconds: Math.round(process.uptime()), version: process.env['npm_package_version'] ?? '0.1.0' };
  }

  /** Readiness: the database answers. */
  @Get('ready')
  async ready() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'up' };
    } catch {
      throw new HttpException({ statusCode: 503, code: 'DATABASE_UNAVAILABLE', message: 'Database unavailable' }, 503);
    }
  }
}
