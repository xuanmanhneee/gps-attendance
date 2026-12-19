import { PrismaAccessRepository } from '../src/account/prisma-access.repository';
import { localAccess } from '../src/auth/local-access';
import { PrismaService } from '../src/prisma/prisma.service';
import { RecordsService } from '../src/records/records.service';
import { REVIEW_RESOLUTION_WINDOW_MS } from '@gps-attendance/shared';
import { verifyConsumers } from './integration-consumers';
import { deviceProofMessage } from '@gps-attendance/shared';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import {
  randomUUID,
  createHash,
  randomBytes,
  generateKeyPairSync,
  sign,
} from 'node:crypto';
import request from 'supertest';
import { PrismaClient } from '../src/prisma/generated/client';
import { PrismaPg } from '@prisma/adapter-pg';
import Redis from 'ioredis';
import { MachinePermissions } from '@gps-attendance/shared';
import { ResponseInterceptor } from '../src/common/interceptors/response.interceptor';

const integration =
  process.env.REDIS_BUFFER_TEST_URL &&
  process.env.POSTGRES_RECOVERY_TEST_URL === process.env.DATABASE_URL
    ? it
    : it.skip;
integration(
  'khóa máy chủ, ủy quyền theo mã, thu hồi quyền và đối soát',
  async () => {
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    });
    const key = randomBytes(32).toString('hex');
    const digest = createHash('sha256').update(key).digest('hex');
    const limits = [
      'session.create',
      'session.read',
      'record.read',
      'session.cancel',
      'user.read',
      'session.mine',
      'attendance.checkin',
      'analytics.read',
    ].map((permission) => ({ permission, scope: 'own' }));
    await db.integrationKey.create({
      data: {
        digest,
        machinePermissions: [...MachinePermissions],
        delegationLimits: limits,
      },
    });
    const keyB = randomBytes(32).toString('hex');
    const unitB = await db.unit.create({
      data: { name: 'Other', externalId: 'D-other', level: 0 },
    });
    const ownerB = await db.user.create({
      data: { code: 'O-other', fullname: 'Different', unitId: unitB.id },
    });
    const otherSession = await db.attendanceSession.create({
      data: {
        unitId: unitB.id,
        externalId: 'S-other',
        title: 'Other',
        createdBy: ownerB.id,
        latitude: 21,
        longitude: 105,
        radius: 40,
        openAt: new Date(),
        closeAt: new Date(Date.now() + 50000),
      },
    });
    const { AppModule } =
      require('../src/app.module') as typeof import('../src/app.module');
    const prefix = randomUUID() + ':';
    const redis = new Redis(process.env.REDIS_BUFFER_TEST_URL!, {
      keyPrefix: prefix,
    });
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider('REDIS')
      .useValue(redis)
      .compile();
    const app = mod.createNestApplication();
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalInterceptors(new ResponseInterceptor());
    try {
      await app.listen(0, '127.0.0.1');
      const http = request(app.getHttpServer()),
        base = '/v2/integration';
      const headers = { 'x-api-key': key, 'x-forwarded-proto': 'https' };
      const as = (subject: string, ...actions: string[]) => ({
        ...headers,
        'X-Attendance-Delegation': JSON.stringify({
          subject,
          grants: limits.filter((g) => actions.includes(g.permission)),
        }),
      });
      const owner = as(
        'O',
        'session.create',
        'session.read',
        'session.cancel',
        'analytics.read',
      );
      const user = as('P', 'session.mine', 'user.read', 'attendance.checkin');
      const profilePath = base + '/mobile/users/me';
      await http
        .get(profilePath)
        .set('Authorization', 'Bearer local')
        .expect(401);
      await http
        .get(profilePath)
        .set(user)
        .set('Authorization', 'Bearer local')
        .expect(400);
      await http
        .get(profilePath)
        .set(user)
        .unset('x-forwarded-proto')
        .expect(401);
      await http.get('/v2/admin/permissions').set(headers).expect(403);
      await http.post('/v2/admin/auth/login').send({}).expect(400);
      const units = { units: [{ name: 'Class', externalCode: 'D' }] };
      await http
        .put(base + '/units')
        .set(owner)
        .send(units)
        .expect(400);
      await http
        .put(base + '/units')
        .set(headers)
        .send(units)
        .expect(200);
      const users = ['P', 'O'].map((code) => ({
        code,
        fullname: code,
        unitCode: 'D',
      }));
      await http
        .put(base + '/users')
        .set(headers)
        .send({ users: [{ ...users[0], role: 'admin' }] })
        .expect(400);
      await http
        .put(base + '/users')
        .set(headers)
        .send({ users })
        .expect(200);
      const rights = base + '/users/P/permissions';
      const subjectOnly = {
        ...headers,
        'X-Attendance-Delegation': JSON.stringify({ subject: 'P' }),
      };
      await http.get(profilePath).set(user).expect(403);
      await http
        .put(rights)
        .set(headers)
        .send({
          mode: 'grant',
          grants: [{ permission: 'session.read', scope: 'all' }],
        })
        .expect(403);
      await http
        .put(base + '/users/O/permissions')
        .set(headers)
        .send({ mode: 'replace', grants: limits })
        .expect(200);
      const student = limits.filter((g) =>
        [
          'session.mine',
          'user.read',
          'attendance.checkin',
          'session.read',
        ].includes(g.permission),
      );
      await http
        .put(rights)
        .set(headers)
        .send({ mode: 'grant', grants: student })
        .expect(200);
      await http.get(profilePath).set(subjectOnly).expect(200);
      await http
        .put(rights)
        .set(headers)
        .send({ mode: 'revoke', grants: student })
        .expect(200);
      await http.get(profilePath).set(subjectOnly).expect(403);
      await http
        .put(rights)
        .set(headers)
        .send({ mode: 'replace', grants: student })
        .expect(200);
      await http
        .put(base + '/tags')
        .set(headers)
        .send({
          tags: [
            {
              organizerCode: 'O',
              participantCodes: ['P'],
              name: 'T',
              externalCode: 'T',
            },
          ],
        })
        .expect(200);
      const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const der = pair.publicKey.export({ format: 'der', type: 'spki' }),
        publicKey = der.toString('base64');
      const device = {
        deviceId: randomUUID(),
        model: 'Test',
        platform: 'android' as const,
      };
      const person = await db.user.findFirstOrThrow({
        where: { code: 'P' },
      });
      expect(
        (await http.get(rights).set(headers).expect(200)).body.data,
      ).toEqual({ code: 'P', userId: person.id, grants: student });
      const catalog = await localAccess.run(
        {
          userId: ownerB.id,
          username: 'operator',
          permissions: ['permission.read'],
        },
        () => new PrismaAccessRepository(app.get(PrismaService)).catalog(),
      );
      expect(catalog.users.find((u) => u.code === 'P')).toMatchObject({
        id: person.id,
        access: { grants: student, permissions: [] },
      });
      await db.registeredDevice.create({
        data: {
          ...device,
          userId: person.id,
          publicKey,
          fingerprint: createHash('sha256').update(der).digest('hex'),
          trustStatus: 'TRUSTED',
        },
      });
      const sessions = base + '/sessions';
      const input = {
        title: 'Test',
        externalId: 'S',
        participantCodes: ['P'],
        latitude: 21,
        longitude: 105,
        radius: 40,
        openAt: new Date(Date.now() - 5000).toISOString(),
        closeAt: new Date(Date.now() + 600000).toISOString(),
      };
      await http.post(sessions).set(headers).send(input).expect(401);
      await http.post(sessions).set(owner).send(input).expect(201);
      await http.post(sessions).set(owner).send(input).expect(201);
      await http
        .post(sessions)
        .set(owner)
        .send({ ...input, title: 'other' })
        .expect(409);
      const own = await http
        .get(sessions + '/S')
        .set(owner)
        .expect(200);
      expect(own.body.data.title).toBe('Test');
      await http
        .get(sessions + '/S')
        .set({ ...owner, 'x-api-key': keyB })
        .expect(401);
      await http
        .get(sessions + '/S')
        .set({ ...owner, 'x-user-code': 'O' })
        .expect(400);
      await http
        .get(sessions + '/S')
        .set({
          ...owner,
          'X-Attendance-Delegation': JSON.stringify({
            subject: 'O',
            grants: [...limits, { permission: 'session.read', scope: 'all' }],
          }),
        })
        .expect(403);
      await http
        .post(sessions + '/S/cancel')
        .set({ ...owner, 'x-api-key': keyB })
        .expect(401);
      await http
        .post(base + '/analytics/query')
        .set({ ...owner, 'x-api-key': keyB })
        .send({ scope: 'all', externalIds: ['S'] })
        .expect(401);
      await http
        .get(sessions + '/S')
        .set(as('P', 'session.read'))
        .expect(404);
      await http
        .get(sessions + '/S/records')
        .set(owner)
        .expect(403);
      const records = await http
        .get(sessions + '/S/records')
        .set(as('O', 'record.read'))
        .expect(200);
      expect(records.body.data.records[0].code).toBe('P');
      await http
        .post(base + '/analytics/query')
        .set(owner)
        .send({ scope: 'all', externalIds: ['S'] })
        .expect(200);
      await http
        .get(base + '/mobile/users/me')
        .set(user)
        .expect(200);
      const mine = await http
        .get(base + '/mobile/attendance-sessions/me')
        .set(user)
        .expect(200);
      const sessionId = mine.body.data[0].id;
      const assigned = {
        permission: 'session.read',
        scope: 'assigned',
        sessionId: 'S',
      };
      const byUnit = {
        permission: 'analytics.read',
        scope: 'unit',
        unitId: 'D',
      };
      await db.integrationKey.update({
        where: { digest },
        data: { delegationLimits: [...limits, assigned, byUnit] },
      });
      await http
        .put(rights)
        .set(headers)
        .send({ mode: 'grant', grants: [assigned, byUnit] })
        .expect(200);
      const assistant = {
        ...headers,
        'X-Attendance-Delegation': JSON.stringify({
          subject: 'P',
          grants: [assigned],
        }),
      };
      await http
        .get(sessions + '/S')
        .set(assistant)
        .expect(404);
      await db.sessionAssignment.create({
        data: { sessionId, userId: person.id },
      });
      await http
        .get(sessions + '/S')
        .set(assistant)
        .expect(200);
      await http
        .post(sessions + '/S/cancel')
        .set(assistant)
        .expect(403);
      await db.sessionAssignment.deleteMany({
        where: { sessionId, userId: person.id },
      });
      await http
        .get(sessions + '/S')
        .set(assistant)
        .expect(404);
      const hrm = {
        ...headers,
        'X-Attendance-Delegation': JSON.stringify({
          subject: 'P',
          grants: [byUnit],
        }),
      };
      const summary = await http
        .post(base + '/analytics/query')
        .set(hrm)
        .send({ scope: 'all', externalIds: ['S'] })
        .expect(200);
      expect(
        summary.body.data.sessions.map(
          (s: { externalId: string }) => s.externalId,
        ),
      ).toEqual(['S']);
      await http
        .post(base + '/mobile/attendance/challenge')
        .set(user)
        .send({ sessionId: otherSession.id })
        .expect(400);
      await http
        .post(base + '/mobile/attendance/challenge')
        .set(user)
        .send({ sessionId: 2147483647 })
        .expect(404);
      const challenge = await http
        .post(base + '/mobile/attendance/challenge')
        .set(user)
        .send({ sessionId })
        .expect(201);
      const nonce = challenge.body.data.nonce;
      const location = {
        latitude: 21,
        longitude: 105,
        accuracy: 4,
        timestamp: Date.now(),
        isMockLocation: false,
      };
      const signature = sign(
        'sha256',
        Buffer.from(
          deviceProofMessage(person.id, nonce, device, publicKey, {
            sessionId,
            location,
          }),
        ),
        pair.privateKey,
      ).toString('base64');
      expect(await db.account.count({ where: { userId: person.id } })).toBe(0);
      await db.user.update({
        where: { id: person.id },
        data: { checkInLocked: true },
      });
      await http
        .post(base + '/mobile/attendance/check-in')
        .set(user)
        .send({
          sessionId,
          location,
          device,
          integrity: { nonce, publicKey, signature, integrityToken: null },
        })
        .expect(403);
      await db.user.update({
        where: { id: person.id },
        data: { checkInLocked: false },
      });
      const accepted = await http
        .post(base + '/mobile/attendance/check-in')
        .set(user)
        .send({
          sessionId,
          location,
          device,
          integrity: { nonce, publicKey, signature, integrityToken: null },
        })
        .expect(201);
      expect(accepted.body.data.status).toBe('VALID');
      const attended = await http
        .get(sessions + '/S/records')
        .set(as('O', 'record.read'))
        .expect(200);
      expect(attended.body.data.records[0].status).toBe('present');
      expect(attended.body.data.finalized).toBe(false);
      // Đẩy lịch fixture qua cửa sổ duyệt rồi chạy flush thật.
      const end = Date.now() - REVIEW_RESOLUTION_WINDOW_MS - 60000;
      await db.attendanceSession.update({
        where: { id: sessionId },
        data: {
          openAt: new Date(end - 600000),
          closeAt: new Date(end),
          status: 'closed',
        },
      });
      await app.get(RecordsService).flushSessionToDb(sessionId);
      const finalResult = await http
        .get(sessions + '/S/records')
        .set(as('O', 'record.read'))
        .expect(200);
      expect(finalResult.body.data).toMatchObject({
        finalized: true,
        records: [{ status: 'present', code: 'P' }],
      });
      if (process.env.SDK_TEST_DENO === '1') {
        // Fixture SDK đồng bộ giảng viên, sinh viên và tạo phiên ngoài O/P.
        const demoUsers = {
          code: {
            in: [
              ...Array.from({ length: 3 }, (_, i) => `GV00${i + 1}`),
              ...Array.from(
                { length: 20 },
                (_, i) => `SV${String(i + 1).padStart(3, '0')}`,
              ),
            ],
          },
        };
        const demoUnits = {
          externalId: {
            in: [
              'DLU',
              'CNTT',
              'QTKD',
              'NN',
              'CNTT-K47',
              'CNTT-K48',
              'QTKD-K47',
              'NN-K47',
            ],
          },
        };
        const useMappers = !!process.env.SDK_LMS_DIR;
        if (useMappers) {
          expect(await db.user.count({ where: demoUsers })).toBe(0);
          expect(await db.unit.count({ where: demoUnits })).toBe(0);
        }
        await db.sessionAssignment.create({
          data: { sessionId, userId: person.id },
        });
        try {
          await verifyConsumers(await app.getUrl(), key, input);
        } finally {
          await db.sessionAssignment.deleteMany({
            where: { sessionId, userId: person.id },
          });
          if (useMappers) {
            await db.$transaction([
              db.attendanceSession.deleteMany({ where: { creator: demoUsers } }),
              db.tag.deleteMany({ where: { owner: demoUsers } }),
              db.user.deleteMany({ where: demoUsers }),
              db.unit.deleteMany({ where: demoUnits }),
            ]);
            expect(await db.user.count({ where: demoUsers })).toBe(0);
            expect(await db.unit.count({ where: demoUnits })).toBe(0);
          }
        }
      }
      await http
        .post(base + '/mobile/attendance/check-in')
        .set(as('P', 'session.mine'))
        .send({ sessionId })
        .expect(403);
      await http
        .post(sessions + '/S/cancel')
        .set(user)
        .expect(403);
      await http
        .post(sessions)
        .set(owner)
        .send({ ...input, externalId: 'C' })
        .expect(201);
      await http
        .post(sessions + '/C/cancel')
        .set(owner)
        .expect(201);
      await db.integrationKey.update({
        where: { digest },
        data: { revokedAt: new Date() },
      });
      await http
        .get(base + '/mobile/users/me')
        .set(user)
        .expect(401);
    } finally {
      const keys = await redis.keys(prefix + '*');
      if (keys.length)
        await redis.del(...keys.map((k) => k.slice(prefix.length)));
      await app.close();
      expect(
        (
          await db.attendanceSession.findUniqueOrThrow({
            where: { id: otherSession.id },
          })
        ).status,
      ).not.toBe('cancelled');
      const owned = { code: { in: ['O', 'P', 'O-other'] } };
      const ids = (await db.user.findMany({ where: owned })).map((u) => u.id);
      await db.registeredDevice.deleteMany({ where: { userId: { in: ids } } });
      await db.riskFlag.deleteMany({ where: { userId: { in: ids } } });
      await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
      await db.attendanceSession.deleteMany({
        where: { createdBy: { in: ids } },
      });
      await db.tag.deleteMany({ where: { ownerId: { in: ids } } });
      await db.user.deleteMany({ where: owned });
      await db.unit.deleteMany({
        where: { externalId: { in: ['D', 'D-other'] } },
      });
      await db.integrationKey.deleteMany({ where: { digest } });
      await db.$disconnect();
    }
  },
  60000,
);
