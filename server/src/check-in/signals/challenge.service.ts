import { randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { RedisService } from '../../redis/redis.service';

export const CHALLENGE_TTL_SEC = 120;

const keyFor = (nonce: string) => `attendance:challenge:${nonce}`;

/**
 * Nonce ngắn hạn, dùng một lần, gắn với (user, phiên). Bằng chứng integrity
 * phải mang nonce này nên một bằng chứng hợp lệ bị sao chép sang người khác,
 * phiên khác hoặc dùng lại đều bị từ chối.
 */
@Injectable()
export class ChallengeService {
  constructor(private readonly redis: RedisService) {}

  async issue(userId: number, sessionId: number | 'register'): Promise<string> {
    const nonce = randomBytes(24).toString('base64url');
    await this.redis.set(keyFor(nonce), `${userId}:${sessionId}`, {
      ttlSec: CHALLENGE_TTL_SEC,
    });
    return nonce;
  }

  /**
   * Tiêu thụ nonce. Xoá ngay cả khi sai chủ để nonce bị lộ không thử lại được;
   * trả true chỉ khi nonce tồn tại và đúng (user, phiên).
   */
  async consume(
    nonce: string | null | undefined,
    userId: number,
    sessionId: number | 'register',
  ): Promise<boolean> {
    if (!nonce) return false;
    const owner = await this.redis.getdel(keyFor(nonce));
    return owner === `${userId}:${sessionId}`;
  }
}
