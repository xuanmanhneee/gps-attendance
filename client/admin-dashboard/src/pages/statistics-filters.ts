import type { AttendanceWhere } from '@gps-attendance/shared';

const day = 86_400_000;

export function reportDates(now: number) {
  const local = now + 7 * 3_600_000;
  return {
    from: new Date(local - 365 * day).toISOString().slice(0, 10),
    until: new Date(local).toISOString().slice(0, 10),
  };
}

export function reportWhere(
  { from, until }: { from: string; until: string },
  sessionId = '',
  code = '',
): AttendanceWhere | null {
  const user = code ? { userCode: { equals: code } } : {};
  const session = sessionId
    ? { sessionId: { equals: Number(sessionId) } }
    : undefined;
  if (!from && !until) return session ? { ...session, ...user } : null;
  const start = Date.parse(from + 'T00:00:00+07:00');
  const end = Date.parse(until + 'T00:00:00+07:00') + day;
  if (!(end > start && end - start <= 366 * day)) return null;
  return {
    openAt: {
      gte: new Date(start).toISOString(),
      lt: new Date(end).toISOString(),
    },
    ...session,
    ...user,
  };
}
