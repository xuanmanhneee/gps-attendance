// redis-attendance-checkin-device-usage.repository.ts
import { Injectable } from '@nestjs/common';

import { IAttendanceCheckInDeviceUsageRepository } from '../../repositories/attendance-check-in-device-usage.repository';
import { RedisService } from '#redis/redis.service';

const keyFor = (sessionId: number, deviceId: string) =>
  `attendance:device:${sessionId}:${deviceId}`;

const SAFETY_TTL_SECONDS = 12 * 60 * 60;

@Injectable()
export class RedisAttendanceCheckInDeviceUsageRepository implements IAttendanceCheckInDeviceUsageRepository {
  constructor(private readonly redisService: RedisService) {} // đổi từ Redis sang RedisService

  async isUsed(
    sessionId: number,
    deviceId: string,
    userId?: number,
  ): Promise<boolean> {
    const exists = await this.redisService.eval(
      `
        local owner=redis.call('GET',KEYS[1])
        if owner==ARGV[1] then return 0 end
        if owner then return 1 end
        if redis.call('HEXISTS',KEYS[2],KEYS[1])==0 then return 0 end
        local raw=redis.call('HGET',KEYS[2],ARGV[1])
        if raw and cjson.decode(raw).status=='present' then return 0 end
        return 1
      `,
      [keyFor(sessionId, deviceId), 'attendance:buffer:' + sessionId],
      [String(userId ?? '')],
    );
    return exists === 1;
  }

  async markUsed(sessionId: number, deviceId: string): Promise<boolean> {
    const result = await this.redisService.set(
      keyFor(sessionId, deviceId),
      '1',
      { ttlSec: SAFETY_TTL_SECONDS, ifNotExists: true },
    );
    return result === 'OK';
  }
}
