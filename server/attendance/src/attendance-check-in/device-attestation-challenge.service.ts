import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { AttendanceCheckInErrorCode } from '@gps-attendance/shared';

import { AttendanceSessionsService } from '../attendance-sessions/attendance-sessions.service';
import { RedisService } from '../redis/redis.service';

const CHALLENGE_TTL_SECONDS = 120;
const challengeKey = (nonce: string) =>
  `attendance:attestation:challenge:${nonce}`;

const CONSUME_CHALLENGE_SCRIPT = `
local value = redis.call('GET', KEYS[1])
if value ~= ARGV[1] then
  return 0
end
redis.call('DEL', KEYS[1])
return 1
`;

@Injectable()
export class DeviceAttestationChallengeService {
  constructor(
    private readonly attendanceSessionsService: AttendanceSessionsService,
    private readonly redisService: RedisService,
  ) {}

  async issue(
    userId: number,
    sessionId: number,
    deviceId: string,
  ): Promise<{ nonce: string; expiresAt: string }> {
    const session = await this.attendanceSessionsService.findById(sessionId);
    const now = Date.now();
    if (
      session.status !== 'open' ||
      now < session.openAt.getTime() ||
      now > session.closeAt.getTime()
    ) {
      throw new BadRequestException({
        code: AttendanceCheckInErrorCode.ATTESTATION_CHALLENGE_INVALID,
        message: 'Chỉ phiên đang mở mới có thể cấp challenge attestation',
      });
    }

    const nonce = randomBytes(32).toString('base64url');
    const binding = JSON.stringify({ userId, sessionId, deviceId });
    const stored = await this.redisService.set(
      challengeKey(nonce),
      binding,
      { ttlSec: CHALLENGE_TTL_SECONDS, ifNotExists: true },
    );
    if (stored !== 'OK') {
      throw new Error('Unable to persist device attestation challenge');
    }

    return {
      nonce,
      expiresAt: new Date(now + CHALLENGE_TTL_SECONDS * 1000).toISOString(),
    };
  }

  async consume(
    userId: number,
    sessionId: number,
    deviceId: string,
    nonce: string,
  ): Promise<boolean> {
    const binding = JSON.stringify({ userId, sessionId, deviceId });
    const result = await this.redisService.eval(
      CONSUME_CHALLENGE_SCRIPT,
      [challengeKey(nonce)],
      [binding],
    );
    return Number(result) === 1;
  }
}
