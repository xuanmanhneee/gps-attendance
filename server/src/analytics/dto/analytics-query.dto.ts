import { BadRequestException } from '@nestjs/common';
import { isISO8601 } from 'class-validator';
import {
  attendanceMeasures,
  isAttendanceRate,
  attendanceComparisons,
  attendanceDimensions,
  AttendanceAnalyticsErrorCode as Codes,
  type AttendanceAnalyticsQuery,
} from '@gps-attendance/shared';

function check(ok: unknown, limit = false): asserts ok {
  if (!ok)
    throw new BadRequestException({
      code: limit ? Codes.LIMIT_EXCEEDED : Codes.INVALID_QUERY,
      message: limit
        ? 'Truy vấn vượt giới hạn thống kê.'
        : 'Truy vấn thống kê không hợp lệ.',
    });
}
function fields(
  value: unknown,
  keys: readonly string[],
): asserts value is Record<string, unknown> {
  check(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).every((k) => keys.includes(k)),
  );
}
function integer(n: unknown, min: number, max: number) {
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
}

function timestamp(value: unknown): number {
  check(
    typeof value === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(
        value,
      ) &&
      isISO8601(value, { strict: true }),
  );
  return Date.parse(value);
}

// Kiểm tra body gốc để từ chối cả các thuộc tính mà whitelist toàn cục sẽ bỏ qua.
export function validateAnalyticsQuery(
  q: unknown,
): asserts q is AttendanceAnalyticsQuery {
  fields(q, [
    'scope',
    'select',
    'groupBy',
    'where',
    'having',
    'orderBy',
    'take',
    'skip',
  ]);
  const {
    select,
    groupBy = {},
    where,
    having = {},
    orderBy = {},
    take = 100,
    skip = 0,
  } = q;
  check(
    q.scope === undefined ||
      q.scope === 'all' ||
      q.scope === 'finalized' ||
      q.scope === 'provisional',
  );
  fields(select, attendanceMeasures);
  const measures = Object.keys(select);
  check(measures.length && Object.values(select).every((v) => v === true));
  fields(groupBy, [...attendanceDimensions, 'openAt']);
  for (const [key, value] of Object.entries(groupBy)) {
    check(
      key === 'openAt' ? value === 'day' || value === 'month' : value === true,
    );
  }
  const numeric = measures.filter((key) => key !== 'absentSessionIds');
  fields(orderBy, [...numeric, ...Object.keys(groupBy)]);
  check(Object.values(orderBy).every((v) => v === 'asc' || v === 'desc'));

  fields(where, [...attendanceDimensions, 'openAt']);
  if (where.openAt !== undefined) {
    fields(where.openAt, ['gte', 'lt']);
    const duration = timestamp(where.openAt.lt) - timestamp(where.openAt.gte);
    check(duration > 0);
    check(duration <= 366 * 86400000, true);
  } else check('sessionId' in where);
  const finalized = (q.scope ?? 'finalized') === 'finalized';
  check(
    integer(take, 1, 500) && integer(skip, 0, finalized ? 2147483647 : 10000),
    true,
  );
  let count = 0;
  for (const key of attendanceDimensions) {
    if (!(key in where)) continue;
    const filter = where[key];
    fields(filter, ['equals', 'in']);
    const valid = (v: unknown) =>
      key === 'userCode'
        ? typeof v === 'string' &&
          v.trim().length > 0 &&
          v.length <= 100 &&
          !v.includes('\0')
        : integer(v, 1, 2147483647);
    check(Object.keys(filter).length);
    if ('equals' in filter) check(valid(filter.equals));
    if ('in' in filter) {
      check(Array.isArray(filter.in) && filter.in.length > 0);
      check(filter.in.length <= 100, true);
      check(filter.in.every(valid));
    }
    count += Object.keys(filter).length;
  }
  fields(having, numeric);
  for (const [key, filter] of Object.entries(having)) {
    fields(filter, attendanceComparisons);
    check(Object.keys(filter).length);
    for (const value of Object.values(filter)) {
      check(
        typeof value === 'number' &&
          value >= 0 &&
          (isAttendanceRate(key) ? value <= 1 : Number.isSafeInteger(value)),
      );
      count++;
    }
  }
  check(count <= 10, true);
}
