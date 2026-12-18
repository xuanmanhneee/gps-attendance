import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import {
  AttendanceAnalyticsErrorCode,
  type AttendanceStatus,
} from '@gps-attendance/shared';
import { RedisService } from '#redis/redis.service';
import {
  bufferKeyFor,
  criteriaKeyFor,
  reviewKeyFor,
} from '../../../sessions/attendance-session-keys';

// Chụp record và hàng đợi duyệt cùng lúc. Không chuyển GPS, thiết bị hay lịch sử sang SQL.
const SNAPSHOT = `
local batches = {}
for i=1,#KEYS,3 do
  local rows = {}
  if redis.call('EXISTS',KEYS[i+2])==0 then
    local entries = redis.call('HGETALL',KEYS[i])
    for j=1,#entries,2 do
      if entries[j+1] ~= '@device' then
        local r = cjson.decode(entries[j+1])
        if tostring(r.userId) ~= entries[j] or tostring(r.sessionId) ~= ARGV[(i+2)/3] then
          return redis.error_reply('invalid attendance record')
        end
        local locked = r.updateBy and r.updateBy ~= cjson.null and r.updateBy ~= 0
        local pending = redis.call('HEXISTS', KEYS[i+1], entries[j])
        rows[#rows+1] = {r.userId,r.status,locked and 1 or 0,pending}
      end
    end
    batches[#batches+1] = rows
  else
    batches[#batches+1] = false
  end
end
return batches`;

export interface LiveRecord {
  session_id: number;
  user_id: number;
  status: AttendanceStatus;
  locked: boolean;
  pending: boolean;
}

@Injectable()
export class LiveAttendanceSource {
  constructor(private readonly redis: RedisService) {}
  async read(ids: number[]) {
    const result = new Map<number, LiveRecord[]>();
    try {
      for (let i = 0; i < ids.length; i += 8) {
        const batch = ids.slice(i, i + 8);
        const snapshots = (await this.redis.eval(
          SNAPSHOT,
          batch.flatMap((id) => [
            bufferKeyFor(id),
            reviewKeyFor(id),
            criteriaKeyFor(id),
          ]),
          batch.map(String),
        )) as ([number, AttendanceStatus, number, number][] | null)[];
        snapshots.forEach((rows, index) => {
          if (!rows) return;
          const id = batch[index];
          result.set(
            id,
            rows.map(([user, status, locked, pending]) => {
              if (
                !Number.isSafeInteger(user) ||
                !['present', 'absent', 'late', 'excused'].includes(status)
              )
                throw new Error('Invalid attendance record');
              return {
                session_id: id,
                user_id: user,
                status,
                locked: !!locked,
                pending: !!pending,
              };
            }),
          );
        });
      }
      return result;
    } catch (cause) {
      throw new ServiceUnavailableException(
        {
          code: AttendanceAnalyticsErrorCode.RECORD_UNAVAILABLE,
          message: 'Không đọc được dữ liệu điểm danh tạm thời.',
        },
        { cause },
      );
    }
  }
}
