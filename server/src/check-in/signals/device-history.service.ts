import { Injectable } from '@nestjs/common';

import { RedisService } from '../../redis/redis.service';

export const DEVICE_HISTORY_TTL_SEC = 14 * 24 * 60 * 60;

const keyFor = (deviceId: string) => `attendance:device-owner:${deviceId}`;

/**
 * Nhớ thiết bị đã dùng để điểm danh cho tài khoản nào, xuyên các phiên (chống
 * trùng thiết bị sẵn có chỉ xét trong một phiên). Một thiết bị gắn với hai tài
 * khoản là tín hiệu "nhờ bạn điểm danh hộ" → chuyển organizer duyệt, không từ
 * chối vì hai người thật có thể dùng chung máy. `deviceId` do app tự sinh nên
 * đây chỉ là tín hiệu nâng chi phí gian lận, không phải bằng chứng danh tính.
 */
@Injectable()
export class DeviceHistoryService {
  constructor(private readonly redis: RedisService) {}

  async isSharedWithOtherUser(
    deviceId: string,
    userId: number,
  ): Promise<boolean> {
    const owner = await this.redis.get(keyFor(deviceId));
    return owner !== null && owner !== String(userId);
  }

  /** Gắn thiết bị với user nếu chưa có chủ; gia hạn nếu đúng chủ. */
  async remember(deviceId: string, userId: number): Promise<void> {
    const key = keyFor(deviceId);
    const claimed = await this.redis.set(key, String(userId), {
      ttlSec: DEVICE_HISTORY_TTL_SEC,
      ifNotExists: true,
    });
    if (claimed === null && (await this.redis.get(key)) === String(userId)) {
      await this.redis.expire(key, DEVICE_HISTORY_TTL_SEC);
    }
  }
}
