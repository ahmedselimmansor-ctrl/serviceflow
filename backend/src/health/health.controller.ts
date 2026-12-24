import { Controller, Get, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Liveness / dependency health check',
    description:
      'Verifies PostgreSQL connectivity (required) and Redis connectivity (optional cache/WS adapter; reported as degraded when down). ' +
      'Returns 503 only when the database is unreachable.',
  })
  @ApiOkResponse({
    schema: {
      example: {
        status: 'ok',
        checks: { database: 'up', redis: 'up' },
        uptimeSeconds: 42,
        timestamp: '2026-12-23T12:00:00.000Z',
      },
    },
  })
  @ApiServiceUnavailableResponse({
    schema: {
      example: {
        status: 'error',
        checks: { database: 'down', redis: 'up' },
        uptimeSeconds: 42,
        timestamp: '2026-12-23T12:00:00.000Z',
      },
    },
  })
  async check(@Res({ passthrough: true }) res: Response) {
    let database: 'up' | 'down' = 'up';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'down';
    }

    const redisUp = await this.redis.ping();
    const status = database === 'down' ? 'error' : redisUp ? 'ok' : 'degraded';

    if (database === 'down') {
      res.status(503);
    }

    return {
      status,
      checks: {
        database,
        redis: redisUp ? 'up' : 'down',
      },
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
