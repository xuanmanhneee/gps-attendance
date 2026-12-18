import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  AttendanceAnalyticsErrorCode,
  type AttendanceStatus,
} from '@gps-attendance/shared';
import { RedisService } from '#redis/redis.service';
import {
  bufferKeyFor,
  criteriaKeyFor,
  reviewKeyFor,
} from '../../../sessions/session-keys';

// Chụp record và hàng đợi duyệt cùng lúc. Không chuyển GPS, thiết bị hay lịch sử sang SQL.
const SNAPSHOT = `
local batches = {}
local remaining = tonumber(ARGV[#ARGV])
for i=1,#KEYS,3 do
  local n = (i+2)/3
  local spec = cjson.decode(ARGV[n])
  local rows = {}
  local cursor = '0'
  local count = 0
  local valid = redis.call('EXISTS',KEYS[i+2]) == 0
  while valid do
    local page = redis.call('HSCAN',KEYS[i],cursor,'COUNT',256,'NOVALUES')
    cursor = page[1]
    for _,field in ipairs(page[2]) do
      if string.match(field, '^[1-9]%d*$') then
        if spec.size and spec.users[field] == nil then
          valid = false
          break
        end
        count = count + 1
        if not spec.users or spec.users[field] then
          remaining = remaining - 1
          if remaining < 0 then return 'limit' end
          local r = cjson.decode(redis.call('HGET',KEYS[i],field))
          if tostring(r.userId) ~= field or r.sessionId ~= spec.id then
            return redis.error_reply('invalid attendance record')
          end
          local locked = r.updateBy and r.updateBy ~= cjson.null and r.updateBy ~= 0
          local pending = redis.call('HEXISTS', KEYS[i+1], field)
          rows[#rows+1] = {r.userId,r.status,locked and 1 or 0,pending}
        end
      elseif redis.call('HGET',KEYS[i],field) ~= '@device' then
        valid = false
        break
      end
    end
    if cursor == '0' then break end
  end
  if valid and (spec.size == count or (not spec.size and count > 0)) then
    batches[n] = rows
  else
    batches[n] = false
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
export class LiveRecordSource {
  constructor(private readonly redis: RedisService) {}
  async read(
    sessions: { id: number; roster: number[] | null }[],
    wanted: Set<number> | undefined,
    remaining: number,
  ) {
    const result = new Map<number, LiveRecord[]>();
    try {
      const specs = sessions.map(({ id, roster }) => {
        const users: Record<number, boolean> = {};
        if (roster !== null) {
          if (!Array.isArray(roster)) throw new Error('Invalid roster');
          for (const uid of roster) {
            if (!Number.isSafeInteger(uid) || uid in users)
              throw new Error('Invalid roster user');
            users[uid] = !wanted || wanted.has(uid);
          }
        } else if (wanted) {
          for (const uid of wanted) users[uid] = true;
        }
        return JSON.stringify({
          id,
          size: roster?.length,
          users: roster || wanted ? users : undefined,
        });
      });
      const snapshots = (await this.redis.eval(
        SNAPSHOT,
        sessions.flatMap(({ id }) => [
          bufferKeyFor(id),
          reviewKeyFor(id),
          criteriaKeyFor(id),
        ]),
        [...specs, String(remaining)],
      )) as 'limit' | ([number, AttendanceStatus, number, number][] | null)[];
      if (snapshots === 'limit')
        throw new BadRequestException({
          code: AttendanceAnalyticsErrorCode.LIMIT_EXCEEDED,
          message: 'Quá 100.000 lượt điểm danh tạm thời. Hãy thu hẹp bộ lọc.',
        });
      snapshots.forEach((rows, index) => {
        if (!rows) return;
        const id = sessions[index].id;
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
      return result;
    } catch (cause) {
      if (cause instanceof BadRequestException) throw cause;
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
