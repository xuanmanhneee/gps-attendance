import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/prisma/generated/client';
import { PrismaService, sourceAdapter } from '../../src/prisma/prisma.service';
import { isDelegation } from '@gps-attendance/shared';

const fixture = process.env.POSTGRES_RECOVERY_TEST_URL;
const integration =
  fixture && fixture === process.env.DATABASE_URL ? it : it.skip;

integration(
  'Core tách hai nguồn trùng mã, không cần tài khoản nội bộ',
  async () => {
    const owner = new PrismaClient({
      adapter: new PrismaPg({ connectionString: fixture }),
    });
    const local = new PrismaService();
    const code = randomUUID();
    const sources = await owner.attendanceSource.createManyAndReturn({
      data: ['x', 'y'].map((suffix) => ({
        code: code + suffix,
        delegationLimits: [{ permission: 'session.read', scope: 'assigned' }],
      })),
    });
    const ids = sources.map((s) => s.id);
    const clients = ids.map(
      (id) => new PrismaClient({ adapter: sourceAdapter(id) }),
    );
    try {
      const [x, y] = await Promise.all(
        clients.map(async (db, i) => {
          const sourceId = ids[i];
          const unit = await db.unit.create({
            data: { sourceId, externalId: 'D01', name: 'Test', level: 0 },
          });
          const user = await db.user.create({
            data: {
              sourceId,
              code: 'U01',
              fullname: 'An',
              unitId: unit.id,
              active: i === 0,
            },
          });
          const session = await db.attendanceSession.create({
            data: {
              sourceId,
              unitId: unit.id,
              externalId: 'S01',
              createdBy: user.id,
              title: 'Test',
              openAt: new Date(),
              closeAt: new Date(Date.now() + 60000),
              radius: 50,
              latitude: 10,
              longitude: 106,
              rosterUserIds: [user.id],
            },
          });
          return { user, session, db, sourceId };
        }),
      );
      const grant = {
        permission: 'session.read',
        scope: 'assigned',
        sessionId: 'S01',
      };
      expect(isDelegation({ subject: 'U01', grants: [grant] })).toBe(true);
      expect(isDelegation({ subject: 'U01', grants: [] })).toBe(false);
      expect(y.user.active).toBe(false);
      expect(await x.db.user.findMany({ where: { code: 'U01' } })).toEqual([
        x.user,
      ]);
      expect(await y.db.$queryRaw`SELECT id FROM attendance_sessions`).toEqual([
        { id: y.session.id },
      ]);
      expect(
        await local.user.count({
          where: { id: { in: [x.user.id, y.user.id] } },
        }),
      ).toBe(0);
      await x.db.userPermission.create({
        data: { sourceId: x.sourceId, userId: x.user.id, grants: [grant] },
      });
      expect(await y.db.userPermission.findMany()).toEqual([]);
      await expect(
        x.db.userPermission.update({
          where: { userId: x.user.id },
          data: { permissions: ['dashboard.login'] },
        }),
      ).rejects.toThrow();
      await expect(x.db.account.findMany()).rejects.toThrow();
      const data = {
        sourceId: x.sourceId,
        sessionId: x.session.id,
        userId: x.user.id,
      };
      await x.db.sessionAssignment.create({ data });
      expect(await y.db.sessionAssignment.count()).toBe(0);
      await expect(
        x.db.sessionAssignment.create({ data: { ...data, userId: y.user.id } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      await expect(
        x.db.attendanceSession.update({
          where: { id: x.session.id },
          data: { rosterUserIds: [y.user.id] },
        }),
      ).rejects.toThrow('Invalid roster source');
      await expect(
        x.db.attendanceRecord.create({
          data: { ...data, userId: y.user.id, status: 'absent' },
        }),
      ).rejects.toMatchObject({ code: 'P2003' });
    } finally {
      const where = { sourceId: { in: ids } };
      await owner.attendanceSession.deleteMany({ where });
      await owner.user.deleteMany({ where });
      await owner.unit.deleteMany({ where });
      await owner.attendanceSource.deleteMany({ where: { id: { in: ids } } });
      await Promise.all(
        [owner, local, ...clients].map((db) => db.$disconnect()),
      );
    }
  },
  20000,
);
