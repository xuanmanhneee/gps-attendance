import { actor } from '../security/actor';
import { PermissionsModule } from '../../src/permissions/permissions.module';
import { PrismaModule } from '../../src/prisma/prisma.module';
import { LiveRecordSource } from '../../src/analytics/infra/redis/live-record-source';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import {
  type AttendanceAnalyticsResult,
  type ApiSuccessResponse,
  attendanceMeasures,
  attendanceSummary,
  REVIEW_RESOLUTION_WINDOW_MS,
} from '@gps-attendance/shared';
import { PrismaAnalyticsRepository } from '../../src/analytics/infra/prisma/prisma-analytics.repository';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/prisma/generated/client';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AnalyticsModule } from '../../src/analytics/analytics.module';
import { JwtStrategy } from '../../src/auth/strategies/jwt.strategy';
import { AccountService } from '../../src/account/account.service';
import { ResponseInterceptor } from '../../src/common/interceptors/response.interceptor';

const url = process.env.ANALYTICS_TEST_DATABASE_URL;
(url ? describe : describe.skip)('analytics HTTP + PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: url,
      max: 1,
      idleTimeoutMillis: 0,
    }),
  });
  let app: INestApplication;
  const secret = 'analytics-test';
  const jwt = new JwtService({ secret });
  const sid = (id: number) => 'ea43f97d-9f30-4fe8-85a2-61aa52ccf44' + id;
  const grants: ReturnType<typeof actor>['grants'][] = [
    [{ permission: 'analytics.read', scope: 'all' }],
    [{ permission: 'analytics.read', scope: 'own' }],
    [],
  ];
  const openAt = {
    gte: '2026-01-01T00:00:00+07:00',
    lt: '2026-03-01T00:00:00+07:00',
  };
  const post = (patch: object = {}, id = 1) => {
    const req = request(app.getHttpServer() as Server).post(
      '/v2/attendance/analytics/query',
    );
    if (id)
      req.set(
        'Authorization',
        'Bearer ' + jwt.sign({ sub: id, ver: 2, sid: sid(id) }),
      );
    return req.send({
      select: Object.fromEntries(attendanceMeasures.map((key) => [key, true])),
      where: { openAt },
      ...patch,
    });
  };
  async function reportBody(patch: object = {}, id = 1) {
    const response = await post(patch, id).expect(200);
    return response.body as ApiSuccessResponse<AttendanceAnalyticsResult>;
  }
  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      imports: [PermissionsModule, AnalyticsModule, PrismaModule],
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: new ConfigService({ JWT_SECRET: secret }),
        },
        {
          provide: AccountService,
          useValue: {
            findActiveUsers: (ids: string[]) =>
              ids.map((sid) => ({
                ...actor(
                  Number(sid.slice(-1)),
                  grants[Number(sid.slice(-1)) - 1],
                ),
                sid,
                username: 'tester',
              })),
          },
        },
      ],
    })
      .overrideProvider(LiveRecordSource)
      .useValue({ read: () => new Map() })
      .overrideProvider(PrismaService)
      .useValue(Object.assign(db, { sourceId: 1 }))
      .compile();
    app = mod.createNestApplication();
    app.useGlobalInterceptors(new ResponseInterceptor());
    await app.init();
    await db.$executeRaw`CREATE TEMP TABLE users AS SELECT * FROM (VALUES (1,'O''Neil',5),(2,'B',5),(3,'C',6)) u(id,code,unit_id)`;
    await db.$executeRaw`CREATE TEMP TABLE attendance_sessions AS SELECT id, creator AS created_by, status, opened::timestamp AS open_at,
 date_trunc('milliseconds', (CASE WHEN id=5 THEN now() ELSE now()-interval '1 day' END) AT TIME ZONE 'UTC') AS close_at,
 CASE WHEN id IN (3,6,10) THEN NULL ELSE now() END AS flushed_at, roster::jsonb AS roster_user_ids
 FROM (VALUES (1,2,'pending','2025-12-31 17:00','[1]'),(2,4,'closed','2026-01-31 17:00','[1,2,3]'),
 (3,2,'open','2026-01-01','[1]'),(4,2,'cancelled','2026-01-01','[1]'),
 (5,2,'closed','2026-01-01','[1]'),(6,2,'closed','2026-01-01','[1]'),
 (7,2,'closed','2026-02-28 17:00','[1]'),(8,2,'closed','2026-01-02','[]'),
 (9,4,'closed','2026-03-15','[2]'),(10,2,'pending','2026-01-01','[1]')) s(id,creator,status,opened,roster)`;
    await db.$executeRaw`CREATE TEMP TABLE attendance_records AS SELECT * FROM (VALUES
 (1,1,'present'),(2,1,'late'),(2,2,'absent'),(2,3,'excused'),(3,1,'absent'),(4,1,'absent'),
 (5,1,'absent'),(6,1,'absent'),(7,1,'absent'),(9,1,'absent'),(10,1,'absent')) r(session_id,user_id,status)`;
  });
  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });
  it('guards and rejects unsupported requests', async () => {
    await post({}, 0).expect(401);
    await post({}, 3).expect(403);
    await post({ scope: 'admin' }).expect(400);
  });
  it('computes weighted rates across finalized sessions', async () => {
    const body = await reportBody();
    const summary = attendanceSummary([
      { status: 'present' },
      { status: 'late' },
      { status: 'absent' },
      { status: 'excused' },
    ]);
    for (const [key, value] of Object.entries(summary)) {
      if (key !== 'pending' && key !== 'unmarked')
        expect(body.data.rows[0]).toMatchObject({
          [key]: value,
        });
    }
    expect(body).toMatchObject({
      success: true,
      data: {
        scope: 'finalized',
        hasMore: false,
        rows: [
          {
            total: 4,
            present: 1,
            late: 1,
            absent: 1,
            excused: 1,
            attended: 2,
            attendanceRate: 0.5,
            absenceRate: 0.25,
            completionRate: 0.75,
            userCount: 3,
            sessionCount: 2,
          },
        ],
      },
    });
  });
  it('restricts sessions even with explicit filters', async () => {
    await post({ where: { openAt, sessionId: { in: [2] } } }, 2).expect(404);
  });
  it('filters aggregated values and binds user codes', async () => {
    const opts = {
      groupBy: { userCode: true },
      where: { openAt, userCode: { equals: "O'Neil" } },
      having: { total: { gte: 2, lt: 3 }, attendanceRate: { gt: 0.8 } },
    };
    const body = await reportBody(opts);
    expect(body.data.rows).toMatchObject([{ userCode: "O'Neil", total: 2 }]);
    opts.where.userCode.equals = "' OR TRUE --";
    expect((await reportBody(opts)).data.rows).toEqual([]);
  });
  it('groups by local month and unit and pages in stable order', async () => {
    const opts = {
      groupBy: { currentUnitId: true, openAt: 'month' },
      orderBy: { total: 'desc' },
      take: 1,
    };
    expect((await reportBody(opts)).data).toMatchObject({
      rows: [
        {
          openAt: '2026-02',
          currentUnitId: 5,
          total: 2,
        },
      ],
      hasMore: true,
    });
    expect(
      (await reportBody({ ...opts, skip: 1 })).data.rows[0]['openAt'],
    ).toBe('2026-01');
  });
  it('paginates finalized groups beyond the live offset limit', async () => {
    const body = await reportBody({ groupBy: { userCode: true }, skip: 10020 });
    expect(body.data.rows).toEqual([]);
    expect(body.data.hasMore).toBe(false);
  });
  it('returns only selected measures and grouping keys', async () => {
    const body = await reportBody({
      select: { absent: true, attendanceRate: true },
      groupBy: { sessionId: true, openAt: 'day' },
      where: { openAt, currentUnitId: { equals: 5 } },
      having: { absent: { gte: 1 } },
    });
    expect(body.data.rows).toEqual([
      { sessionId: 2, openAt: '2026-02-01', absent: 1, attendanceRate: 0.5 },
    ]);
  });
  it('includes a session exactly at the review deadline', async () => {
    const [session] = await db.$queryRaw<
      { closed: Date }[]
    >`SELECT date_trunc('milliseconds',close_at) AS closed FROM attendance_sessions WHERE id=5`;
    const repository = new PrismaAnalyticsRepository(
      db as PrismaService,
      app.get(LiveRecordSource),
    );
    const report = (delta: number) =>
      repository.query(
        {
          select: { total: true },
          where: {
            openAt: { gte: '2026-01-01T00:00:00Z', lt: '2026-02-01T00:00:00Z' },
            sessionId: { equals: 5 },
          },
        },
        new Date(
          session.closed.getTime() + REVIEW_RESOLUTION_WINDOW_MS + delta,
        ),
        2,
      );
    expect((await report(-1)).rows).toEqual([{ total: 0 }]);
    expect((await report(0)).rows).toEqual([{ total: 1 }]);
  });
  it('rejects a roster with the right size but wrong user', async () => {
    await post({
      where: {
        openAt: { gte: '2026-03-10T00:00:00Z', lt: '2026-03-20T00:00:00Z' },
      },
    }).expect(503);
  });
});
