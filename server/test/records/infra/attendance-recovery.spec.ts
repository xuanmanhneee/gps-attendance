import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { RedisJobSchedulerService } from '../../../src/job-scheduler/redis-job-scheduler.service';
import { SessionsService } from '../../../src/sessions/sessions.service';
import { RedisAttendanceReviewRepository } from '../../../src/reviews/infra/redis/redis-attendance-review.repository';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { RedisService } from '../../../src/redis/redis.service';
import { PrismaAttendanceSessionRepository } from '../../../src/sessions/infra/prisma/prisma-attendance-session.repository';
import { RedisAttendanceRecordBuffer } from '../../../src/records/infra/redis/redis-attendance-record-buffer';
import { PrismaAttendanceRecordRepository } from '../../../src/records/infra/redis/prisma-attendance-record.repository';
import { RecordsService } from '../../../src/records/records.service';
import {
  criteriaKeyFor,
  rosterInitializedKeyFor,
} from '../../../src/sessions/attendance-session-keys';

const { POSTGRES_RECOVERY_TEST_URL, REDIS_BUFFER_TEST_URL } = process.env;
const integration =
  POSTGRES_RECOVERY_TEST_URL && REDIS_BUFFER_TEST_URL ? it : it.skip;

integration(
  'đối soát từng người và lịch sử sau mất Redis và lỗi sau commit',
  async () => {
    const previous = process.env.DATABASE_URL;
    process.env.DATABASE_URL = POSTGRES_RECOVERY_TEST_URL;
    const db = new PrismaService();
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
    const client = new Redis(REDIS_BUFFER_TEST_URL!);
    const redis = new RedisService(client);
    const buffer = new RedisAttendanceRecordBuffer(redis);
    const repository = new PrismaAttendanceRecordRepository(db);
    const records = new RecordsService(repository, buffer, {
      create: () => ({ log: jest.fn() }),
    } as never);
    const sessions = new PrismaAttendanceSessionRepository(db);
    try {
      if (await client.dbsize())
        throw new Error('Redis test database phải trống');
      if (await db.attendanceSession.count())
        throw new Error('PostgreSQL test không được có phiên khác');
      const unit = await db.unit.create({
        data: { name: randomUUID(), level: 1 },
      });
      const [owner, a, b] = await db.user.createManyAndReturn({
        data: (['organizer', 'participant', 'participant'] as const).map(
          (role) => ({
            role,
            unitId: unit.id,
            fullname: role,
            code: randomUUID(),
          }),
        ),
      });
      const session = await sessions.create({
        title: 'Recovery',
        latitude: 10,
        longitude: 106,
        radius: 50,
        createdBy: owner.id,
        openAt: new Date(0),
        closeAt: new Date(60_000),
      });
      const { id } = session;
      try {
        const updated = await sessions.update(id, {
          closeAt: new Date(120_000),
        });
        await sessions.acknowledgeSchedule(session);
        expect(await sessions.pendingSchedules()).toContainEqual(updated);
        const logger = {
          create: () => ({ warn: jest.fn(), error: jest.fn() }),
        } as never;
        const scheduler = new RedisJobSchedulerService(redis, logger);
        const reviews = new RedisAttendanceReviewRepository(redis);
        const service = new SessionsService(
          sessions,
          {} as never,
          records,
          reviews as never,
          redis,
          scheduler,
          logger,
        );
        await redis.set(criteriaKeyFor(id), '{}');
        const now = Date.now();
        for (const minutes of [40, 15]) {
          const openAt = new Date(now + minutes * 60000);
          const closeAt = new Date(openAt.getTime() + 600000);
          await sessions.update(id, { openAt, closeAt });
          await client.hset(`attendance:review:${id}`, a.id, 'pending');
          await service.recoverSchedules();
          await service.recoverSchedules();
          expect(await client.zscore('scheduler:index', `flush:${id}`)).toBe(
            String(closeAt.getTime() + 600000),
          );
          expect(
            await client.zscore('scheduler:index', `init-roster:${id}`),
          ).toBe(String(openAt.getTime() - 300000));
          expect(await client.ttl(`attendance:review:${id}`)).toBeCloseTo(
            (minutes + 20) * 60,
            -1,
          );
          expect(
            (await sessions.pendingSchedules()).some((s) => s.id === id),
          ).toBe(false);
        }
        await reviews.clearSession(id);
        await scheduler.cancel(`flush:${id}`);
        await scheduler.cancel(`init-roster:${id}`);
        await sessions.acknowledgeSchedule(
          await sessions.update(id, {
            openAt: session.openAt,
            closeAt: session.closeAt,
          }),
        );
        await records.initializeForSession(id, [a.id, b.id]);
        await redis.del(criteriaKeyFor(id));
        await redis.set(rosterInitializedKeyFor(id), '1');
        const checked = new Date();
        for (const [user, decision] of [
          [a, 'approve'],
          [b, 'reject'],
        ] as const) {
          const result = await records.resolveReviewRecord(
            id,
            user.id,
            decision,
            owner.id,
            checked,
            undefined,
            {
              reasons: ['LOW_ACCURACY'],
              reason: decision,
            },
          );
          expect(result.status).toBe('resolved');
        }

        expect(await buffer.getRecord(id, a.id)).not.toHaveProperty(
          'review.reason',
        );
        const reviewedAt = (await buffer.getRecord(id, a.id))!.updatedAt;
        const firstPage = await sessions.participantSessions(
          a.id,
          { scope: 'history', limit: 1 },
          new Date(),
        );
        expect(firstPage.map((s) => s.id)).toEqual([id]);
        const correction = { status: 'late' as const, reason: 'Đối soát' };
        await expect(
          service.correct(id, a.id, b.id, correction),
        ).rejects.toThrow();
        await service.correct(id, a.id, owner.id, correction);
        const key = `attendance:buffer:${id}`;
        const backup = await client.hgetall(key);
        await client.del(
          key,
          rosterInitializedKeyFor(id),
          'attendance:open-buffers',
        );
        await expect(records.flushSessionToDb(id)).rejects.toThrow('buffer');
        expect(await repository.findBySession(id)).toHaveLength(0);
        await client.hset(key, String(a.id), backup[a.id]);
        await expect(records.flushSessionToDb(id)).rejects.toThrow('buffer');
        expect(await client.hlen(key)).toBe(1);
        service.onModuleInit();
        await Promise.all([
          service.reconcileOverdue(),
          service.reconcileOverdue(),
        ]);
        expect((await service.operations()).overdue).toEqual([id]);
        expect(await scheduler.metrics()).toMatchObject({ due: 1, queued: 1 });
        await scheduler['tick']();
        expect(await scheduler.metrics()).toMatchObject({
          due: 0,
          failures: 1,
          retrying: ['flush:' + id],
        });
        expect(await client.hlen(key)).toBe(1);
        const job = await client.hget('scheduler:data', 'flush:' + id);
        await service.reconcileOverdue();
        expect(await client.hget('scheduler:data', 'flush:' + id)).toEqual(job);
        await client.hset(key, backup);
        await redis.set(rosterInitializedKeyFor(id), '1');
        const snapshot = await buffer.beginSessionFlush(id);
        await expect(
          service.correct(id, b.id, owner.id, correction),
        ).rejects.toThrow();
        // Lỗi giữa giao dịch phải rollback cả kết quả và cờ hoàn tất.
        jest
          .spyOn(repository, 'saveReviews')
          .mockRejectedValueOnce(new Error('DB down'));
        await expect(records.flushSessionToDb(id)).rejects.toThrow('DB down');
        expect(await sessions.isFlushed(id)).toBe(false);
        expect(await repository.findBySession(id)).toHaveLength(0);
        expect(await client.hlen(key)).toBe(2);
        // Mô phỏng đường ghi ngay đã thành công nhưng mất phản hồi.
        await repository.saveReviews(
          snapshot.filter((row) => row.userId === a.id),
        );
        jest
          .spyOn(buffer, 'completeSessionFlush')
          .mockRejectedValueOnce(new Error('Redis down'));
        await expect(records.flushSessionToDb(id)).rejects.toThrow(
          'Redis down',
        );
        expect(await redis.get(rosterInitializedKeyFor(id))).toBe('1');
        await client.zadd('scheduler:index', Date.now(), 'flush:' + id);
        await Promise.all([scheduler['tick'](), service.reconcileOverdue()]);
        expect((await service.operations()).overdue).toEqual([]);
        expect((await scheduler.metrics()).retrying).toEqual([]);
        expect(await scheduler.metrics()).toMatchObject({ queued: 0 });
        await records.flushSessionToDb(id);
        expect(await redis.get(rosterInitializedKeyFor(id))).toBeNull();
        expect(await sessions.isFlushed(id)).toBe(true);
        const rows = await repository.findBySession(id);
        const logs = await db.auditLog.findMany({
          where: { reviewKey: { startsWith: `${id}:` } },
        });
        expect(rows).toHaveLength(2);
        expect(logs).toHaveLength(2);
        for (const [user, status, decision] of [
          [a, 'present', 'approve'],
          [b, 'absent', 'reject'],
        ] as const) {
          expect(rows.find((r) => r.userId === user.id)).toMatchObject({
            status: user === a ? 'late' : status,
            updateBy: owner.id,
            checkedInAt: user === a ? checked : null,
          });
          expect(
            logs.find((l) => l.entityId === `${id}:${user.id}`),
          ).toMatchObject({
            actorId: owner.id,
            reason: decision,
            oldValue: { status: 'absent' },
            newValue: { status },
            metadata: { decision, reasons: ['LOW_ACCURACY'] },
            createdAt:
              user === a
                ? reviewedAt
                : snapshot.find((r) => r.userId === user.id)!.updatedAt,
          });
        }
        const page = await sessions.participantSessions(
          a.id,
          { scope: 'history', limit: 1 },
          new Date(),
        );
        expect(page.map((s) => s.id)).toEqual([id]);
        expect(
          await sessions.participantSessions(
            a.id,
            { scope: 'history', before: id },
            new Date(),
          ),
        ).toEqual([]);
        await service.correct(id, b.id, owner.id, {
          status: 'excused',
          reason: 'Đơn phép',
        });
        expect((await repository.getRecord(id, b.id))?.status).toBe('excused');
        expect(
          await db.auditLog.count({
            where: {
              entityId: { startsWith: `${id}:` },
              action: 'RECORD_CORRECTED',
            },
          }),
        ).toBe(2);
      } finally {
        await db.auditLog.deleteMany({
          where: {
            entityId: { startsWith: `${id}:` },
            action: 'RECORD_CORRECTED',
          },
        });
        await client.del(`attendance:review:${id}`);
        await client.hdel('scheduler:data', `flush:${id}`, `init-roster:${id}`);
        await client.zrem(
          'scheduler:index',
          `flush:${id}`,
          `init-roster:${id}`,
        );
        await buffer.clearSession(id);
        await db.auditLog.deleteMany({
          where: { reviewKey: { startsWith: `${id}:` } },
        });
        await db.attendanceSession.delete({ where: { id } });
        await db.user.deleteMany({ where: { unitId: unit.id } });
        await db.unit.delete({ where: { id: unit.id } });
      }
    } finally {
      client.disconnect();
      await db.$disconnect();
    }
  },
  20000,
);
