import { Injectable } from '@nestjs/common';
import { RedisService } from '../../redis/redis.service';

const RATE_LIMIT_SCRIPT = `
local results = {}
for i, key in ipairs(KEYS) do
  local limit = tonumber(ARGV[(i - 1) * 2 + 1])
  local ttlSeconds = tonumber(ARGV[(i - 1) * 2 + 2])
  local current = redis.call('INCR', key)
  if current == 1 then
    redis.call('EXPIRE', key, ttlSeconds)
  end
  table.insert(results, current)
  table.insert(results, redis.call('TTL', key))
end
return results
`;

export interface RateLimitRequest {
  key: string;
  limit: number;
  ttlSeconds: number;
}

@Injectable()
export class RateLimitService {
  constructor(private readonly redisService: RedisService) {}

  async allowRequest(
    key: string,
    limit: number,
    ttlSeconds: number,
  ): Promise<RateLimitResult> {
    const [result] = await this.allowRequests([{ key, limit, ttlSeconds }]);
    return result;
  }

  async allowRequests(
    requests: RateLimitRequest[],
  ): Promise<RateLimitResult[]> {
    const response = await this.redisService.eval(
      RATE_LIMIT_SCRIPT,
      requests.map(({ key }) => `rate_limit:${key}`),
      requests.flatMap(({ limit, ttlSeconds }) => [
        String(limit),
        String(ttlSeconds),
      ]),
    );
    if (!Array.isArray(response) || response.length !== requests.length * 2) {
      throw new Error('Unexpected Redis rate-limit response');
    }

    return requests.map(({ limit }, index) => {
      const current = Number(response[index * 2]);
      const ttl = Number(response[index * 2 + 1]);
      if (!Number.isSafeInteger(current) || !Number.isFinite(ttl)) {
        throw new Error('Invalid Redis rate-limit result');
      }

      return {
        allowed: current <= limit,
        remaining: Math.max(limit - current, 0),
        resetInSec: Math.max(ttl, 0),
        current,
      };
    });
  }
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetInSec: number;
  current: number;
}
