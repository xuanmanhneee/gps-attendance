import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { IntegrationErrorCode } from '@gps-attendance/shared';
import { FastifyHttpReply } from '../common/http/fastify-http.types';

import { RedisService } from '../redis/redis.service';
import type { IIntegrationRepository } from './integration.repository';
import { INTEGRATION_REPOSITORY } from './integration.token';

const RATE_LIMIT_WINDOW_MS = 60_000;

const RATE_LIMIT_SCRIPT = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local count = redis.call('ZCARD', KEYS[1])
if count >= limit then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  local retry = window
  if oldest[2] then
    retry = math.max(1, tonumber(oldest[2]) + window - now)
  end
  return {0, retry}
end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], window)
return {1, 0}
`;

export interface IntegrationAuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  integrationClient: { id: number };
}

@Injectable()
export class IntegrationApiKeyGuard implements CanActivate {
  constructor(
    @Inject(INTEGRATION_REPOSITORY)
    private readonly repository: IIntegrationRepository,
    private readonly redisService: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<IntegrationAuthenticatedRequest>();
    const response = context.switchToHttp().getResponse<FastifyHttpReply>();
    const header = request.headers['x-api-key'];
    const apiKey = typeof header === 'string' ? header : '';
    if (!apiKey || apiKey.length > 512) this.throwUnauthorized();

    const submittedHash = createHash('sha256').update(apiKey).digest('hex');
    const client =
      await this.repository.findActiveClientByApiKeyHash(submittedHash);
    if (!client || !this.hashesMatch(submittedHash, client.apiKeyHash)) {
      this.throwUnauthorized();
    }

    if (
      !Number.isSafeInteger(client.rateLimitPerMin) ||
      client.rateLimitPerMin < 1
    ) {
      throw new InternalServerErrorException(
        'Integration client has an invalid rate limit configuration',
      );
    }

    const now = Date.now();
    const result = await this.redisService.eval(
      RATE_LIMIT_SCRIPT,
      [`integration:rate:${client.id}`],
      [
        String(now),
        String(RATE_LIMIT_WINDOW_MS),
        String(client.rateLimitPerMin),
        `${now}:${randomUUID()}`,
      ],
    );
    const [allowed, retryAfterMs] = Array.isArray(result)
      ? [Number(result[0]), Number(result[1])]
      : [0, Number.NaN];

    if (allowed !== 1) {
      const retryAfterSeconds = Number.isFinite(retryAfterMs)
        ? Math.max(1, Math.ceil(retryAfterMs / 1000))
        : 60;
      response.header('Retry-After', String(retryAfterSeconds));
      throw new HttpException(
        {
          code: IntegrationErrorCode.RATE_LIMITED,
          message: 'Đã vượt giới hạn request của integration client',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    request.integrationClient = { id: client.id };
    return true;
  }

  private hashesMatch(submittedHash: string, storedHash: string): boolean {
    if (!/^[a-f0-9]{64}$/i.test(storedHash)) return false;
    const submitted = Buffer.from(submittedHash, 'hex');
    const stored = Buffer.from(storedHash, 'hex');
    return submitted.length === stored.length && timingSafeEqual(submitted, stored);
  }

  private throwUnauthorized(): never {
    throw new UnauthorizedException({
      code: IntegrationErrorCode.UNAUTHORIZED,
      message: 'Thiếu hoặc sai X-Api-Key',
    });
  }
}
