import { authenticated } from '../security/actor';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AnalyticsService } from '../../src/analytics/analytics.service';
import { LiveRecordSource } from '../../src/analytics/infra/redis/live-record-source';
import { bufferKeyFor, reviewKeyFor } from '../../src/sessions/session-keys';
import type { AttendanceStatus } from '@gps-attendance/shared';

const integration =
  process.env.POSTGRES_RECOVERY_TEST_URL &&
  process.env.POSTGRES_RECOVERY_TEST_URL === process.env.DATABASE_URL &&
  process.env.REDIS_BUFFER_TEST_URL
    ? it
    : it.skip;
integration(
  'queries live and persisted attendance across scopes and groups',
  async () => {
    const prefix = randomUUID();
    const redis = new Redis(process.env.REDIS_BUFFER_TEST_URL!, {
      keyPrefix: prefix + ':',
    });
    const app = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider('REDIS')
      .useValue(redis)
      .compile();
    const db = app.get(PrismaService);
    const analytics = authenticated(app.get(AnalyticsService));

    const now = Date.now();
    const minute = (n: number) => new Date(now + n * 60000);
    const keys: string[] = [];
    try {
      expect(await db.attendanceSession.count()).toBe(0);
      const unit = await db.unit.create({ data: { name: prefix, level: 0 } });
      try {
        const people = await Promise.all(
          ['owner', 'other', 'A', 'B', 'C'].map((code) =>
            db.user.create({
              data: {
                unitId: unit.id,
                code: prefix + code,
                fullname: code,
              },
            }),
          ),
        );
        const [owner, other, a, b, c] = people;
        const users = [a, b, c];
        const viewer = {
          sourceId: 1,
          grants: [{ permission: 'analytics.read', scope: 'own' } as const],
          userId: owner.id,
          username: owner.code,
        };
        async function create(
          close: number,
          flushed: boolean,
          states: AttendanceStatus[],
          creator = owner.id,
        ) {
          const session = await db.attendanceSession.create({
            data: {
              title: prefix,
              createdBy: creator,
              latitude: 0,
              longitude: 0,
              radius: 100,
              openAt: minute(-120),
              closeAt: minute(close),
              flushedAt: flushed ? minute(-20) : null,
              rosterUserIds: users.map((u) => u.id),
            },
          });
          const records = users.map((u, i) => ({
            userId: u.id,
            sessionId: session.id,
            status: states[i],
          }));
          if (flushed) await db.attendanceRecord.createMany({ data: records });
          else {
            const key = bufferKeyFor(session.id);
            keys.push(key, reviewKeyFor(session.id));
            for (const r of records)
              await redis.hset(
                key,
                String(r.userId),
                JSON.stringify({
                  ...r,
                  updateBy: null,
                  updatedAt: new Date(),
                  checkedInAt: null,
                }),
              );
            await redis.hset(key, 'device:example', '@device');
          }
          return session.id;
        }
        const done = await create(-80, true, ['absent', 'late', 'excused']);
        const open = await create(30, false, ['present', 'absent', 'absent']);
        const closing = await create(-2, false, [
          'absent',
          'present',
          'absent',
        ]);
        const foreign = await create(
          -40,
          true,
          ['present', 'present', 'present'],
          other.id,
        );
        await redis.hset(
          reviewKeyFor(open),
          String(b.id),
          JSON.stringify({
            userId: b.id,
            sessionId: open,
            createdAt: new Date(),
          }),
        );
        await redis.hset(
          bufferKeyFor(closing),
          String(c.id),
          JSON.stringify({
            sessionId: closing,
            userId: c.id,
            status: 'absent',
            updateBy: owner.id,
            updatedAt: new Date(),
            checkedInAt: null,
          }),
        );
        const where = { sessionId: { in: [done, open, closing] } };
        const totals = {
          scope: 'all',
          where,
          select: {
            total: true,
            absent: true,
            present: true,
            late: true,
            excused: true,
            pending: true,
            unmarked: true,
            attendanceRate: true,
            completionRate: true,
          },
        };
        await expect(
          analytics.query(viewer, {
            ...totals,
            where: { sessionId: { equals: foreign } },
          }),
        ).rejects.toMatchObject({ status: 404 });
        expect(
          await analytics.query(
            {
              ...viewer,
              grants: [{ permission: 'analytics.read', scope: 'all' }],
            },
            {
              ...totals,
              where: { sessionId: { in: [done, open, closing, foreign] } },
            },
          ),
        ).toMatchObject({ rows: [{ total: 12, present: 5 }] });
        const byCode = (code: string) =>
          analytics.query(viewer, {
            ...totals,
            where: { ...where, userCode: { equals: code } },
          });
        expect(await byCode(a.code)).toMatchObject({
          rows: [{ total: 3, absent: 2 }],
          provisional: true,
        });
        expect(await byCode('no-match')).toMatchObject({
          rows: [{ total: 0 }],
          provisional: true,
        });
        const byTime = (from: number, until: number) =>
          analytics.query(viewer, {
            ...totals,
            where: {
              openAt: {
                gte: minute(from).toISOString(),
                lt: minute(until).toISOString(),
              },
            },
          });
        expect(await byTime(-1, 1)).toMatchObject({
          rows: [{ total: 0 }],
          provisional: false,
        });
        expect(await byTime(-121, -1)).toMatchObject({ rows: [{ total: 9 }] });
        expect(await analytics.query(viewer, totals)).toMatchObject({
          provisional: true,
          rows: [
            {
              total: 9,
              absent: 3,
              present: 2,
              late: 1,
              excused: 1,
              pending: 1,
              unmarked: 1,
              attendanceRate: 3 / 9,
              completionRate: 4 / 9,
            },
          ],
        });
        expect(
          (
            await analytics.query(viewer, {
              scope: 'all',
              where,
              groupBy: { userCode: true },
              select: {
                absentSessionIds: true,
                finalizedTotal: true,
                finalizedExcused: true,
                pending: true,
                unmarked: true,
                provisionalCount: true,
              },
            })
          ).rows,
        ).toEqual([
          {
            userCode: a.code,
            absentSessionIds: [done],
            finalizedTotal: 1,
            finalizedExcused: 0,
            pending: 0,
            unmarked: 0,
            provisionalCount: 2,
          },
          {
            userCode: b.code,
            absentSessionIds: [],
            finalizedTotal: 1,
            finalizedExcused: 0,
            pending: 1,
            unmarked: 0,
            provisionalCount: 1,
          },
          {
            userCode: c.code,
            absentSessionIds: [],
            finalizedTotal: 1,
            finalizedExcused: 1,
            pending: 0,
            unmarked: 1,
            provisionalCount: 1,
          },
        ]);
        const select = {
          userCount: true,
          sessionCount: true,
          total: true,
          absent: true,
          finalizedAbsent: true,
          absentSessionIds: true,
          attendanceRate: true,
        };
        expect(
          (await analytics.query(viewer, { scope: 'all', where, select })).rows,
        ).toEqual([
          {
            userCount: 3,
            sessionCount: 3,
            total: 9,
            absent: 3,
            finalizedAbsent: 1,
            absentSessionIds: [done],
            attendanceRate: 3 / 9,
          },
        ]);
        expect(
          (
            await analytics.query(viewer, {
              scope: 'provisional',
              where,
              select,
            })
          ).rows[0],
        ).toMatchObject({
          total: 6,
          sessionCount: 2,
          absent: 2,
          absentSessionIds: [],
        });
        expect(
          (await analytics.query(viewer, { where, select })).rows[0],
        ).toMatchObject({ total: 3, sessionCount: 1, absent: 1 });
        const grouped = await analytics.query(viewer, {
          scope: 'all',
          where,
          groupBy: { userCode: true },
          select: {
            total: true,
            pending: true,
            finalizedAbsent: true,
            absentSessionIds: true,
          },
          having: { total: { gte: 3 }, finalizedAbsent: { gte: 1 } },
          orderBy: { total: 'desc' },
          take: 1,
        });
        expect(grouped.rows).toEqual([
          {
            userCode: a.code,
            total: 3,
            pending: 0,
            finalizedAbsent: 1,
            absentSessionIds: [done],
          },
        ]);
        const source = app.get(LiveRecordSource);
        const roster = users.map((u) => u.id);
        const filtered = await source.read(
          [{ id: open, roster }],
          new Set([b.id]),
          1,
        );
        expect(filtered.get(open)).toEqual([
          expect.objectContaining({ user_id: b.id, pending: true }),
        ]);
        const legacy = await source.read(
          [{ id: open, roster: null }],
          new Set([b.id]),
          1,
        );
        expect(legacy.get(open)).toEqual(filtered.get(open));
        const wrongRoster = await source.read(
          [{ id: open, roster: [owner.id, b.id, c.id] }],
          new Set([b.id]),
          1,
        );
        expect(wrongRoster.has(open)).toBe(false);
        expect(
          (
            await analytics.query(viewer, {
              scope: 'all',
              where: {
                sessionId: { equals: open },
                currentUnitId: { equals: unit.id },
                userCode: { equals: b.code },
              },
              select: { total: true, pending: true },
            })
          ).rows,
        ).toEqual([{ total: 1, pending: 1 }]);
        const snapshot = await source.read(
          [{ id: closing, roster }],
          undefined,
          3,
        );
        jest.spyOn(source, 'read').mockImplementationOnce(async (batch) => {
          expect(batch).toMatchObject([{ id: closing }]);
          await db.$transaction([
            db.attendanceRecord.createMany({
              data: users.map((u) => ({
                sessionId: closing,
                userId: u.id,
                status: 'present' as const,
              })),
            }),
            db.attendanceSession.update({
              where: { id: closing },
              data: { closeAt: minute(-15), flushedAt: new Date() },
            }),
          ]);
          await redis.del(bufferKeyFor(closing));
          return snapshot;
        });
        expect(
          await analytics.query(viewer, {
            ...totals,
            where: { sessionId: { equals: closing } },
          }),
        ).toMatchObject({
          rows: [{ total: 3, present: 3, absent: 0 }],
          provisional: false,
        });
        await redis.hdel(bufferKeyFor(open), String(a.id));
        await expect(byCode(b.code)).rejects.toMatchObject({ status: 503 });
        await expect(analytics.query(viewer, totals)).rejects.toMatchObject({
          status: 503,
          response: { code: 'ATTENDANCE_ANALYTICS_RECORD_UNAVAILABLE' },
        });

        // 100.000 lượt trong đơn vị và một lượt ngoài đơn vị, trải qua nhiều lô Redis.
        const large = await db.unit.create({
          data: { name: prefix + '-large', level: 0 },
        });
        try {
          const participant = (i: number) => ({
            code: prefix + i,
            fullname: String(i),
            unitId: large.id,
          });
          const members = await db.user.createManyAndReturn({
            data: Array.from({ length: 1000 }, (_, i) => participant(i)),
            select: { id: true },
          });
          const ids = members.map((u) => u.id);
          const sessions = await db.attendanceSession.createManyAndReturn({
            data: Array.from({ length: 100 }, (_, i) => ({
              title: prefix,
              createdBy: owner.id,
              latitude: 0,
              longitude: 0,
              radius: 100,
              openAt: minute(-10),
              closeAt: minute(10),
              rosterUserIds: i ? ids : [...ids, a.id],
            })),
            select: { id: true, rosterUserIds: true },
          });
          for (const session of sessions) {
            const key = bufferKeyFor(session.id);
            keys.push(key);
            await redis.hset(
              key,
              Object.fromEntries(
                (session.rosterUserIds as number[]).map((userId) => [
                  userId,
                  JSON.stringify({
                    userId,
                    sessionId: session.id,
                    status: 'present',
                  }),
                ]),
              ),
            );
          }
          const report = (filtered: boolean) =>
            analytics.query(viewer, {
              scope: 'provisional',
              where: {
                sessionId: { in: sessions.map((s) => s.id) },
                ...(filtered ? { currentUnitId: { equals: large.id } } : {}),
              },
              select: { total: true },
            });
          expect((await report(true)).rows).toEqual([{ total: 100_000 }]);
          await db.user.create({ data: participant(1000) });
          expect((await report(true)).rows).toEqual([{ total: 100_000 }]);
          await expect(report(false)).rejects.toMatchObject({
            status: 400,
            response: { code: 'ATTENDANCE_ANALYTICS_LIMIT_EXCEEDED' },
          });
        } finally {
          await db.user.deleteMany({ where: { unitId: large.id } });
          await db.unit.delete({ where: { id: large.id } });
        }
      } finally {
        await db.attendanceSession.deleteMany({ where: { title: prefix } });
        await db.user.deleteMany({ where: { unitId: unit.id } });
        await db.unit.delete({ where: { id: unit.id } });
      }
    } finally {
      if (keys.length) await redis.del(...keys);
      await app.close();
    }
  },
  30000,
);
