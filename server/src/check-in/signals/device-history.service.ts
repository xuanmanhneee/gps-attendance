import { Injectable } from '@nestjs/common';

import { RedisService } from '../../redis/redis.service';

export const DEVICE_HISTORY_TTL_SEC = 14 * 24 * 60 * 60;

export const suspensionKey = (fingerprint: string) =>
  'attendance:duplicate-device:' + fingerprint;

@Injectable()
export class DeviceHistoryService {
  constructor(private readonly redis: RedisService) {}

  async suspended(fingerprint: string) {
    return (await this.redis.get(suspensionKey(fingerprint))) !== null;
  }

  suspend(fingerprint: string) {
    return this.redis.set(suspensionKey(fingerprint), '1', {
      ttlSec: DEVICE_HISTORY_TTL_SEC,
    });
  }
}
