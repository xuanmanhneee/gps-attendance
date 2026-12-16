import { closedKeyFor } from '../../../sessions/attendance-session-keys';
import {
  AttendanceSessionErrorCode,
  REVIEW_RESOLUTION_WINDOW_MS,
} from '@gps-attendance/shared';
import { BadRequestException, Injectable } from '@nestjs/common';

import { RedisService } from '../../../redis/redis.service';
import type { AttendanceReviewCandidate } from '../../attendance-review.model';
import type { IAttendanceReviewRepository } from '../../attendance-review.repository';

const reviewKeyFor = (sessionId: number) => `attendance:review:${sessionId}`;

const UPSERT_WITH_TTL_SCRIPT = `
local time = redis.call('TIME')
if time[1]*1000+math.floor(time[2]/1000) >= tonumber(ARGV[4]) or redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('PEXPIREAT', KEYS[1], ARGV[3])
return 1
`;

@Injectable()
export class RedisAttendanceReviewRepository implements IAttendanceReviewRepository {
  constructor(private readonly redisService: RedisService) {}

  async noteFollowUp(
    sessionId: number,
    userId: number,
    fingerprint: string,
    closeAt: Date,
  ) {
    // Ghi nhớ thiết bị cần xác minh, tách khỏi danh sách yêu cầu đã gửi.
    const previous = await this.redisService.eval(
      "return redis.call('SET',KEYS[1],ARGV[1],'GET','PXAT',ARGV[2])",
      [`attendance:follow-up:${sessionId}:${userId}`],
      [fingerprint, String(closeAt.getTime())],
    );
    return previous === fingerprint;
  }

  async upsert(
    candidate: AttendanceReviewCandidate,
    expiresAt: Date,
  ): Promise<void> {
    const saved = await this.redisService.eval(
      UPSERT_WITH_TTL_SCRIPT,
      [reviewKeyFor(candidate.sessionId), closedKeyFor(candidate.sessionId)],
      [
        String(candidate.userId),
        JSON.stringify(candidate),
        String(expiresAt.getTime()),
        String(expiresAt.getTime() - REVIEW_RESOLUTION_WINDOW_MS),
      ],
    );
    if (!saved)
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Phiên đã đóng',
      });
  }

  async find(
    sessionId: number,
    userId: number,
  ): Promise<AttendanceReviewCandidate | null> {
    const raw = await this.redisService.hget(
      reviewKeyFor(sessionId),
      String(userId),
    );

    return raw ? this.deserialize(raw) : null;
  }

  async findBySession(sessionId: number): Promise<AttendanceReviewCandidate[]> {
    const candidates = await this.redisService.hgetall(reviewKeyFor(sessionId));

    return Object.values(candidates).map((raw) => this.deserialize(raw));
  }

  async updateSessionExpiry(sessionId: number, expiresAt: Date): Promise<void> {
    await this.redisService.eval(
      "return redis.call('PEXPIREAT', KEYS[1], ARGV[1])",
      [reviewKeyFor(sessionId)],
      [String(expiresAt.getTime())],
    );
  }

  async delete(sessionId: number, userId: number): Promise<void> {
    await this.redisService.hdel(reviewKeyFor(sessionId), String(userId));
  }

  async clearSession(sessionId: number): Promise<void> {
    await this.redisService.del(reviewKeyFor(sessionId));
  }

  private deserialize(raw: string): AttendanceReviewCandidate {
    const parsed = JSON.parse(raw) as Omit<
      AttendanceReviewCandidate,
      'createdAt'
    > & { createdAt: string };

    return {
      ...parsed,
      createdAt: new Date(parsed.createdAt),
    };
  }
}
