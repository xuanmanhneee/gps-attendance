import { AnalyticsService } from '../../src/analytics/analytics.service';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
const repository = { query: jest.fn() };
const service = new AnalyticsService(repository);
const viewer = { userId: 11, username: 'test', role: 'organizer' } as const;
const openAt = { gte: '2026-01-01T00:00:00Z', lt: '2027-01-01T00:00:00Z' };
const query = { select: { total: true }, where: { openAt } };
it.each<Record<string, unknown>>([
  { select: {} },
  { select: { constructor: true } },
  { select: { total: false } },
  { scope: 'admin' },
  {
    select: { absentSessionIds: true },
    having: { absentSessionIds: { gt: 0 } },
  },
  { select: { absentSessionIds: true }, orderBy: { absentSessionIds: 'asc' } },
  { measures: ['attendance.total'] },
  { orderBy: { total: 'desc; --' } },
  { orderBy: { absent: 'asc' } },
  { groupBy: { 'userCode; SELECT': true } },
  { groupBy: { openAt: 'year' } },
  { having: { total: { in: [1] } } },
  { having: { absent: { gte: 3 } } },
  { having: { total: { gt: '1' } } },
  { having: { total: { gte: 1.1 } } },
  { select: { attendanceRate: true }, having: { attendanceRate: { lt: 1.2 } } },
  { where: { openAt, userCode: { gt: 'a' } } },
  { where: { openAt, userCode: { equals: 1 } } },
  { where: { openAt, sessionId: { equals: '1' } } },
  { where: { openAt, sessionId: { in: [] } } },
  { where: { openAt, sessionId: { in: [1, '2'] } } },
  { where: { openAt, currentUnitId: { in: Array<number>(101).fill(1) } } },
  { where: { openAt, userCode: {}, creatorId: 1 } },
  { where: { openAt, sessionId: {} } },
  { take: 501 },
  { skip: -1 },
  { skip: 2147483648 },
  { scope: 'all', skip: 10020 },
  { where: {} },
  { where: { openAt: { gte: '2026-01-01', lt: '2027-01-01' } } },
  { where: { openAt: { ...openAt, gte: '2024-01-01T00:00:00Z' } } },
])('rejects %j before querying', (patch) => {
  expect(() => service.query(viewer, { ...query, ...patch })).toThrow(
    BadRequestException,
  );
  expect(repository.query).not.toHaveBeenCalled();
});
it.each([
  { from: '2026-W01-1' },
  { until: '2026-12-18T15:30:00+07' },
  { from: openAt.lt, until: openAt.gte },
])('rejects invalid statistics dates %j before querying', async (range) => {
  await expect(service.statistics(viewer, range)).rejects.toMatchObject({
    status: 400,
    response: { code: 'ATTENDANCE_SESSION_INVALID_TIME_RANGE' },
  });
  expect(repository.query).not.toHaveBeenCalled();
});
it('enforces creator scope', async () => {
  expect(() =>
    service.query({ ...viewer, role: 'participant' }, query),
  ).toThrow(ForbiddenException);
  await service.query(viewer, query);
  expect(repository.query).toHaveBeenCalledWith(query, expect.any(Date), 11);
  await service.query({ ...viewer, role: 'admin' }, query);
  expect(repository.query).toHaveBeenLastCalledWith(
    query,
    expect.any(Date),
    null,
  );
});
