import { authenticated } from '../security/actor';
import { AnalyticsService } from '../../src/analytics/analytics.service';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
const repository = { query: jest.fn() };
const service = authenticated(new AnalyticsService(repository));
const viewer = {
  userId: 11,
  username: 'test',
  sourceId: 1,
  grants: [{ permission: 'analytics.read', scope: 'own' } as const],
};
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
  { take: null },
  { where: { openAt: { gte: openAt.lt, lt: openAt.gte } } },
  { where: { openAt: { ...openAt, gte: '2026-W01-1' } } },
  { where: { openAt: { ...openAt, lt: '2026-12-18T15:30:00+07' } } },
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
it('enforces creator scope', async () => {
  expect(() => service.query({ ...viewer, grants: [] }, query)).toThrow(
    ForbiddenException,
  );
  await service.query(viewer, query);
  expect(repository.query).toHaveBeenCalledWith(query, expect.any(Date), 11);
  await service.query(
    { ...viewer, grants: [{ permission: 'analytics.read', scope: 'all' }] },
    query,
  );
  expect(repository.query).toHaveBeenLastCalledWith(
    query,
    expect.any(Date),
    null,
  );
});
