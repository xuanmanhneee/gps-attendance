import { randomUUID } from 'node:crypto';
import type { PermissionGrant } from '@gps-attendance/shared';
import {
  current,
  runAs,
  sessionScope,
  withAssignment,
  checkSession,
  rejectGrants,
} from '../../src/permissions/policy';
import { PrismaPermissionRepository } from '../../src/permissions/prisma-permission.repository';
import { PrismaService } from '../../src/prisma/prisma.service';
import { PrismaSessionRepository } from '../../src/sessions/infra/prisma/prisma-session.repository';
import { SessionsService } from '../../src/sessions/sessions.service';
import { CheckInService } from '../../src/check-in/check-in.service';
import { RiskService } from '../../src/risk/risk.service';
import { DeviceTrustService } from '../../src/device-trust/device-trust.service';
import { TagService } from '../../src/tags/tag.service';
import { UserFilterService } from '../../src/users/user-filter.service';
import { PrismaRiskRepository } from '../../src/risk/repositories/prisma-risk.repository';
import { PrismaAnalyticsRepository } from '../../src/analytics/infra/prisma/prisma-analytics.repository';
import { actor } from './actor';

const permissions = { sourceId: 1 } as PrismaPermissionRepository;
const principal = { ...actor(7), grants: [] as PermissionGrant[] };
const as = <T>(grants: PermissionGrant[], work: () => T) =>
  runAs({ ...principal, grants }, permissions, work);
it('Core chỉ nhận định danh User, nguồn và quyền nghiệp vụ', () => {
  const data = as([], () => current().actor);
  expect(data).toEqual({ sourceId: 1, userId: 7, grants: [] });
});
it.each([
  'role',
  'roles',
  'groupId',
  'riskLockable',
  'access',
  'grants',
  'permissions',
  'sourceId',
  'allowedActions',
])('từ chối %s lồng trong payload', (key) => {
  expect(() => rejectGrants({ rows: [{ [key]: [] }] })).toThrow(
    expect.objectContaining({ status: 400 }),
  );
});
it('không nhận nguồn của pool khác hoặc grant sai scope', () => {
  for (const user of [
    { ...principal, sourceId: 2 },
    {
      ...principal,
      grants: [{ permission: 'session.cancel', scope: 'all' }] as never,
    },
  ]) {
    const work = jest.fn();
    expect(() => runAs(user, permissions, work)).toThrow(
      expect.objectContaining({ status: 403 }),
    );
    expect(work).not.toHaveBeenCalled();
  }
});
it('kiểm tra lại lúc gửi và cấm tự duyệt trước mọi tác dụng phụ', async () => {
  const findById = jest.fn().mockResolvedValue({
    id: 12,
    createdBy: 7,
    status: 'open',
    openAt: new Date(0),
    closeAt: new Date(Date.now() + 60000),
  });
  const resolveReview = jest.fn();
  const service = Object.assign(Object.create(CheckInService.prototype), {
    sessionsService: { findById },
    recordsService: { getBySessionAndUser: async () => ({}) },
    signals: { issueChallenge: async () => 'one' },
    checkInValidationService: {},
    reviewsService: { resolveReview },
  });
  await expect(
    as([{ permission: 'attendance.checkin', scope: 'own' }], () =>
      service.issueChallenge(12, 7),
    ),
  ).resolves.toMatchObject({ nonce: 'one' });
  await expect(
    as([], () => service.checkIn({ sessionId: 12 }, 7)),
  ).rejects.toMatchObject({ status: 403 });
  expect(findById).toHaveBeenCalledTimes(1);
  for (const target of [7, 8])
    await expect(
      as([{ permission: 'review.decide', scope: 'own' }], () =>
        service.resolveReview(12, target, 7, {
          decision: 'approve',
          confirmedInPerson: true,
          trustDeviceReviewId: 'r',
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  expect(resolveReview).not.toHaveBeenCalled();
});
it('chặn ghi tag ngoài đơn vị và kiểm tra cả tag loại trừ', async () => {
  const repo = {
    sourceId: 1,
    units: async () => [10],
    checkUser: jest.fn(async (id: number, scope: number[]) => {
      if (id !== 1 || !scope.includes(10)) throw new Error('outside');
    }),
  };
  const save = jest.fn();
  const tag = new TagService({
    findById: async () => ({ id: 2, ownerId: 7 }),
    findByOwner: async () => [{ id: 2 }],
    assignToUser: save,
  } as never);
  const filter = new UserFilterService(
    {
      findByCode: async (code: string) => ({ id: Number(code) }),
      findByIds: async () => [
        { id: 1, unitId: 10 },
        { id: 2, unitId: 11 },
      ],
    } as never,
    { findByOwner: async () => [{ id: 2 }] } as never,
    {} as never,
  );
  await expect(
    filter.resolveUserIds({ codeFilter: { include: ['1'] } }),
  ).rejects.toMatchObject({ status: 403 });
  await runAs(
    {
      ...principal,
      grants: [
        { permission: 'tag.assign', scope: 'own' },
        { permission: 'roster.preview', scope: 'unit', unitId: 'A' },
      ],
    },
    repo as never,
    async () => {
      await tag.assignToUser(2, 1, 7);
      await expect(tag.assignToUser(2, 2, 7)).rejects.toThrow('outside');
      expect(save).toHaveBeenCalledTimes(1);
      await expect(
        filter.preview({ tagFilter: { include: [], exclude: [3] } }),
      ).rejects.toMatchObject({ status: 400 });
      expect(
        await filter.preview({ codeFilter: { include: ['1', '2'] } }),
      ).toEqual([1]);
    },
  );
});
it('phân biệt quyền xem thiết bị, giải trình và khóa', async () => {
  const list = jest.fn(),
    change = jest.fn().mockResolvedValue(true);
  const devices = new DeviceTrustService({ list } as never);
  const risk = new RiskService({ change } as never);
  await as(
    [
      { permission: 'device.read', scope: 'own' },
      { permission: 'risk.explain', scope: 'own' },
    ],
    async () => {
      expect(() => devices.listDevices({} as never)).toThrow(
        expect.objectContaining({ status: 403 }),
      );
      await expect(
        risk.change(principal, 3, { action: 'LOCK', note: 'x' }),
      ).rejects.toMatchObject({ status: 403 });
      await risk.change(principal, 3, { action: 'EXPLAIN', note: 'ok' });
    },
  );
  expect(change).toHaveBeenCalledTimes(1);
  expect(list).not.toHaveBeenCalled();
});
it('chỉ đề nghị xử lý cờ đang mở, chưa gửi và thuộc phiên của mình', async () => {
  const updateMany = jest.fn().mockResolvedValue({ count: 0 });
  const risk = new PrismaRiskRepository({
    $transaction: (run: (tx: unknown) => unknown) =>
      run({ riskFlag: { findFirst: async () => ({ userId: 8 }), updateMany } }),
  } as never);
  expect(await risk.change(principal, 3, 'REFER', 'demo')).toBe(false);
  expect(updateMany.mock.calls[0][0].where).toMatchObject({
    id: 3,
    session: { createdBy: principal.userId },
    status: 'OPEN',
    referral: null,
  });
});
it('ẩn trường từng cờ khi đồng thời quản lý phiên và có cờ cá nhân', async () => {
  const base = {
    session: { title: 's', createdBy: 7 },
    user: { code: 'u' },
    audit: { metadata: {} },
    createdAt: new Date(),
    explanation: 'personal',
    referral: 'manager',
  };
  const risk = new PrismaRiskRepository({
    riskFlag: {
      findMany: async () => [
        { ...base, userId: 8 },
        { ...base, userId: 7, session: { title: 'other', createdBy: 9 } },
      ],
      groupBy: async () => [],
    },
  } as never);
  const result = await risk.list(
    {
      ...principal,
      grants: [
        { permission: 'risk.read', scope: 'own' },
        { permission: 'risk.readSession', scope: 'own' },
      ],
    },
    { page: 1 },
  );
  expect(result.items).toMatchObject([
    { explanation: null, referral: 'manager', score: null },
    { explanation: 'personal', referral: null, score: 0 },
  ]);
});
const integration =
  process.env.POSTGRES_RECOVERY_TEST_URL &&
  process.env.POSTGRES_RECOVERY_TEST_URL === process.env.DATABASE_URL
    ? it
    : it.skip;
integration(
  'cùng điều kiện khi liệt kê, ghi, thu hồi và tổng hợp nhiều phiên',
  async () => {
    const db = new PrismaService();
    const permissions = new PrismaPermissionRepository(db);
    const prefix = randomUUID();
    const unit = await db.unit.create({
      data: { name: prefix, externalId: prefix, level: 0 },
    });
    try {
      const [owner, viewer] = await db.user.createManyAndReturn({
        data: ['a', 'b'].map((code) => ({
          unitId: unit.id,
          code: prefix + code,
          fullname: code,
        })),
      });
      const [first, other] = await db.attendanceSession.createManyAndReturn({
        data: ['1', '2'].map((code) => ({
          unitId: unit.id,
          externalId: prefix + code,
          createdBy: owner.id,
          title: code,
          latitude: 1,
          longitude: 1,
          radius: 50,
          openAt: new Date(Date.now() + 3600000),
          closeAt: new Date(Date.now() + 7200000),
        })),
      });
      const assignment = {
        sessionId: first.id,
        userId: viewer.id,
        sourceId: 1,
      };
      await db.sessionAssignment.create({ data: assignment });
      const target = {
        scope: 'assigned',
        sessionId: first.externalId!,
      } as const;
      const user = {
        ...principal,
        userId: viewer.id,
        grants: [
          { permission: 'session.list', ...target },
          { permission: 'session.update', ...target },
          { permission: 'analytics.read', ...target },
          { permission: 'review.decide', ...target },
          { permission: 'session.read', scope: 'unit', unitId: prefix },
        ] as PermissionGrant[],
      };
      const repo = new PrismaSessionRepository(db);
      const service = new SessionsService(
        repo,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        { create: () => ({}) } as never,
      );
      await expect(
        service.update(first.id, { title: 'blocked' }, viewer.id),
      ).rejects.toMatchObject({ status: 403 });
      await runAs(user, permissions, async () => {
        expect((await service.findAll()).map((s) => s.id)).toEqual([first.id]);
        await checkSession('session.read', other, viewer.id);
        await expect(
          service.update(other.id, { title: 'wrong' }, viewer.id),
        ).rejects.toMatchObject({ status: 404 });
        await service.update(first.id, { title: 'allowed' }, viewer.id);
        const report = new PrismaAnalyticsRepository(db, {} as never);
        await expect(
          report.query(
            {
              select: { total: true },
              where: { sessionId: { in: [first.id, other.id] } },
            },
            new Date(),
            sessionScope(user, 'analytics.read'),
          ),
        ).rejects.toMatchObject({ status: 404 });
        const work = jest.fn(async () => true);
        await withAssignment(first, ['review.decide'], work);
        await db.sessionAssignment.updateMany({
          where: assignment,
          data: { expiresAt: new Date(0) },
        });
        expect(await service.findAll()).toEqual([]);
        await expect(
          withAssignment(first, ['review.decide'], work),
        ).rejects.toMatchObject({ status: 404 });
        expect(work).toHaveBeenCalledTimes(1);
        await db.sessionAssignment.deleteMany({ where: assignment });
        await expect(
          repo.update(
            first.id,
            { title: 'revoked' },
            undefined,
            undefined,
            sessionScope(user, 'session.update'),
          ),
        ).rejects.toThrow();
        expect((await repo.findById(first.id))?.title).toBe('allowed');
      });
    } finally {
      await db.attendanceSession.deleteMany({ where: { unitId: unit.id } });
      await db.user.deleteMany({ where: { unitId: unit.id } });
      await db.unit.delete({ where: { id: unit.id } });
      await db.$disconnect();
    }
  },
);
it('job không nhận nguồn hoặc quyền do payload tự chọn', async () => {
  const handlers = new Map();
  const repo = { findById: jest.fn() };
  const service = new SessionsService(
    repo as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {
      onJob: (type: string, handler: unknown) => handlers.set(type, handler),
    } as never,
    { create: () => ({}) } as never,
  );
  service.onModuleInit();
  expect([...handlers.keys()]).toEqual([
    'attendance:init-roster',
    'attendance:flush',
  ]);
  for (const handler of handlers.values())
    await expect(
      Promise.resolve().then(() => handler({ sessionId: 1, sourceId: 2 })),
    ).rejects.toThrow();
  expect(repo.findById).not.toHaveBeenCalled();
});
