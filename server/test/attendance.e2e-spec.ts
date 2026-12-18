import { PrismaClient } from '../src/prisma/generated/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { requestAudit } from '../src/audit-log/request-audit';
import { AuditLogService } from '../src/audit-log/audit-log.service';
import { ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RecordsService } from '../src/records/records.service';
import { ResponseInterceptor } from '../src/common/interceptors/response.interceptor';

const integration =
  process.env.POSTGRES_RECOVERY_TEST_URL &&
  process.env.POSTGRES_RECOVERY_TEST_URL === process.env.DATABASE_URL &&
  process.env.REDIS_BUFFER_TEST_URL
    ? it
    : it.skip;

integration(
  'QR dùng chung, duyệt, đóng, hiệu chỉnh và đối soát lịch sử cá nhân',
  async () => {
    const setup = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    });
    const keyPrefix = randomUUID() + ':';
    const redis = new Redis(process.env.REDIS_BUFFER_TEST_URL!, { keyPrefix });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider('REDIS')
      .useValue(redis)
      .compile();
    const app = module.createNestApplication();
    app.use(requestAudit(app.get(AuditLogService)));
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    app.useGlobalInterceptors(new ResponseInterceptor());
    const db = app.get(PrismaService);
    const jwt = new JwtService({ secret: process.env.JWT_SECRET });
    const http = request(app.getHttpServer());
    const base = '/v2/attendance-sessions';
    const prefix = randomUUID();
    try {
      expect(await redis.dbsize()).toBe(0);
      expect(await db.attendanceSession.count()).toBe(0);
      await app.init();
      const unit = await db.unit.create({ data: { level: 0, name: prefix } });
      const people = await Promise.all(
        ['owner', 'other', 'admin', 'a', 'b', 'c'].map(async (name) => {
          const mobile = name.length === 1;
          const audience = mobile ? 'mobile.login' : 'dashboard.login';
          const own = mobile
            ? [
                'session.mine',
                'user.update',
                'user.read',
                'attendance.checkin',
                'device.register',
                'device.read',
                'device.request.read',
                'device.request.create',
                'device.request.cancel',
                'risk.read',
                'risk.explain',
                'notice.read',
                'notice.ack',
              ]
            : name === 'admin'
              ? ['session.mine', 'user.read', 'user.update']
              : [
                  'session.mine',
                  'user.update',
                  'user.read',
                  'analytics.read',
                  'audit.read',
                  'review.history',
                  'review.read',
                  'review.decide',
                  'device.trustFromReview',
                  'risk.alerts',
                  'risk.readSession',
                  'risk.refer',
                  'place.read',
                  'place.create',
                  'place.update',
                  'session.create',
                  'session.cancel',
                  'session.live',
                  'session.qr',
                  'session.finalize',
                  'session.update',
                  'session.list',
                  'record.correct',
                  'session.read',
                  'roster.criteria',
                  'tag.create',
                  'tag.read',
                  'tag.members',
                  'tag.assign',
                  'tag.unassign',
                  'tag.delete',
                ];
          const all = mobile
            ? []
            : name === 'admin'
              ? [
                  'analytics.read',
                  'audit.read',
                  'device.read',
                  'device.request.read',
                  'device.request.decide',
                  'device.trust',
                  'device.replace',
                  'device.reset',
                  'risk.alerts',
                  'risk.read',
                  'risk.confirm',
                  'risk.dismiss',
                  'risk.clear',
                  'risk.lock',
                  'risk.unlock',
                  'operations.read',
                  'session.list',
                  'session.listByCreator',
                  'session.read',
                  'unit.read',
                  'unit.preview',
                  'unit.delete',
                  'unit.create',
                  'unit.update',
                  'user.list',
                  'user.assignUnit',
                  'user.read',
                  'roster.preview',
                ]
              : [
                  'device.read',
                  'device.trust',
                  'device.reset',
                  'session.list',
                  'unit.read',
                  'user.list',
                  'user.read',
                  'roster.preview',
                ];
          const username = prefix + name;
          const user = await db.user.create({
            data: {
              fullname: name,
              code: username,
              unitId: unit.id,
              account: { create: { username, passwordHash: 'unused' } },
            },
          });
          const access = {
            userId: user.id,
            permissions: [audience],
            riskLockable: mobile,
            grants: [
              ...own.map((permission) => ({ permission, scope: 'own' })),
              ...all.map((permission) => ({ permission, scope: 'all' })),
            ],
          };
          await setup.userAccess.create({ data: access });
          const { accessToken: token } = await app
            .get(AuthService)
            .login({ userId: user.id }, audience);
          return { ...user, token, audience, access } as const;
        }),
      );
      const [owner, other, administrator, ...students] = people;
      try {
        for (const [authPath, person] of [
          ['/v2/user/auth', students[0]],
          ['/v2/admin/auth', owner],
        ] as const) {
          const { refreshToken } = await app
            .get(AuthService)
            .login({ userId: person.id }, person.audience);
          const refresh = (token: string) =>
            http.post(authPath + '/refresh').send({ refreshToken: token });
          const wrongPath =
            authPath === '/v2/user/auth' ? '/v2/admin/auth' : '/v2/user/auth';
          await http
            .post(wrongPath + '/refresh')
            .send({ refreshToken })
            .expect(401);
          const rotated = await refresh(refreshToken).expect(200);
          await refresh(refreshToken).expect(401);
          const payload = jwt.verify(rotated.body.data.accessToken);
          expect(payload).toMatchObject({
            sub: person.id,
            ver: 2,
            sid: expect.any(String),
          });
          expect(payload).not.toHaveProperty('role');
          expect(payload).not.toHaveProperty('grants');
          const next = rotated.body.data.refreshToken;
          const access = {
            Authorization: 'Bearer ' + rotated.body.data.accessToken,
          };
          const profile = await http
            .get('/v2/users/me')
            .set(access)
            .expect(200);
          expect(Object.keys(profile.body.data).sort()).toEqual([
            'code',
            'fullname',
            'permissions',
          ]);
          expect(profile.body.data.permissions).toContain('session.mine');
          const catalog = await http
            .get('/v2/permissions')
            .set(access)
            .expect(200);
          expect(catalog.body.data['session.update']).toEqual([
            'own',
            'assigned',
          ]);
          expect(catalog.body.data).not.toHaveProperty('role.manage');
          await http
            .post(authPath + '/logout')
            .send({ refreshToken: next })
            .expect(200);
          await refresh(next).expect(401);
          await http.get('/v2/users/me').set(access).expect(401);
        }
        await http.get('/v2/permissions').expect(401);
        const otherAuth = { Authorization: 'Bearer ' + other.token };
        await http.get(base).set(otherAuth).expect(200);
        await setup.userAccess.delete({ where: { userId: other.id } });
        await http.get(base).set(otherAuth).expect(401);
        const adminHeaders = { Authorization: 'Bearer ' + administrator.token };
        await http.get('/v2/users').set(adminHeaders).expect(200);
        await http.get('/v2/admin/roles').set(adminHeaders).expect(404);
        await setup.userAccess.create({
          data: {
            userId: other.id,
            permissions: ['dashboard.login'],
            grants: [{ permission: 'session.list', scope: 'all' }],
          },
        });
        await http.get(base).set(otherAuth).expect(200);
        await http.post(base).set(otherAuth).send({}).expect(403);
        await setup.userAccess.update({
          where: { userId: other.id },
          data: other.access,
        });
        await http.get(base).set(otherAuth).expect(200);
        const devices = await Promise.all(
          students.map(async (user) => {
            const pair = generateKeyPairSync('ec', {
              namedCurve: 'prime256v1',
            });
            const der = pair.publicKey.export({ format: 'der', type: 'spki' });
            const device = {
              deviceId: randomUUID(),
              model: 'Test',
              platform: 'android',
            };
            const publicKey = der.toString('base64');
            await db.registeredDevice.create({
              data: {
                ...device,
                publicKey,
                userId: user.id,
                fingerprint: createHash('sha256').update(der).digest('hex'),
                trustStatus: 'TRUSTED',
              },
            });
            return { device, publicKey, privateKey: pair.privateKey };
          }),
        );
        const auth = (token: string) => ({ Authorization: 'Bearer ' + token });
        const a = auth(students[0].token);
        const organizer = auth(owner.token);
        const admin = auth(administrator.token);
        await http
          .get(base + '/operations')
          .set(
            auth(
              jwt.sign({ sub: other.id, username: other.code, role: 'admin' }),
            ),
          )
          .expect(401);
        await db.account.update({
          where: { userId: owner.id },
          data: { status: 'locked' },
        });
        await http.get(base).set(organizer).expect(401);
        await db.account.update({
          where: { userId: owner.id },
          data: { status: 'active' },
        });
        await http
          .get(base + '/operations')
          .set(organizer)
          .expect(403);
        await http
          .patch('/v2/users/' + students[0].id + '/unit/' + unit.id)
          .set(organizer)
          .expect(403);
        const requestPath = '/v2/devices/requests';
        const queue = '/v2/admin/devices/requests';
        await http.get(queue).set(organizer).expect(403);
        await http.get(queue).set(a).expect(403);
        const proof = async () => {
          const { nonce } = (
            await http.post('/v2/devices/challenge').set(a).expect(201)
          ).body.data;
          const { device, publicKey, privateKey } = devices[0];
          const payload = JSON.stringify([
            'gps-register-v1',
            students[0].id,
            nonce,
            publicKey,
            device.deviceId,
            device.platform,
            device.model,
          ]);
          const signature = sign(
            'sha256',
            Buffer.from(payload),
            privateKey,
          ).toString('base64');
          return {
            device,
            integrity: { nonce, signature, publicKey, integrityToken: null },
            reason: 'Test',
          };
        };
        const signed = await proof();
        await http.post(requestPath).set(a).send(signed).expect(201);
        await http.post(requestPath).set(a).send(signed).expect(400);
        const pending = (await http.get(queue).set(admin).expect(200)).body
          .data[0];
        expect(pending.status).toBe('PENDING');
        expect(
          (await http.get(requestPath).set(auth(students[1].token)).expect(200))
            .body.data,
        ).toEqual([]);
        const resolve = queue + '/' + pending.id + '/decision';
        const decision = { status: 'APPROVED', note: 'Verified' };
        await http.post(resolve).set(organizer).send(decision).expect(403);
        await http.post(resolve).set(admin).send(decision).expect(201);
        await http
          .post(requestPath + '/' + pending.id + '/cancel')
          .set(a)
          .expect(409);
        const mine = await http.get('/v2/devices/me').set(a).expect(200);
        expect(mine.body.data[0].approved).toBe(true);
        const location = {
          name: 'A',
          address: '',
          notes: '',
          active: true,
          latitude: 10,
          longitude: 106,
          radius: 100,
        };
        const place = (
          await http
            .post(base + '/places')
            .set(organizer)
            .send(location)
            .expect(201)
        ).body.data;
        await http
          .patch(base + '/places/' + place.id)
          .set(auth(other.token))
          .send(location)
          .expect(404);
        expect(
          (
            await http
              .get(base + '/places')
              .set(auth(other.token))
              .expect(200)
          ).body.data,
        ).toEqual([]);
        await http
          .patch('/v2/users/me')
          .set(a)
          .send({ fullname: ' ' })
          .expect(400);
        await http
          .patch('/v2/users/me')
          .set(a)
          .send({ fullname: 'Fake', role: 'admin' })
          .expect(400);
        await http
          .patch('/v2/users/me')
          .set(a)
          .send({ fullname: ' An ' })
          .expect(200);
        expect(
          await db.user.findUniqueOrThrow({
            where: { id: students[0].id },
            include: { access: true },
          }),
        ).toMatchObject({
          fullname: 'An',
          access: { permissions: ['mobile.login'] },
        });
        for (const invalid of [
          { title: '  ' },
          { radius: 0.001 },
          { radius: 1e6 },
          { openAt: '2026-02-30T10:00:00Z' },
        ]) {
          await http
            .post(base)
            .set(organizer)
            .send({
              title: prefix,
              latitude: 10,
              longitude: 106,
              radius: 100,
              openAt: new Date(Date.now() - 60000),
              closeAt: new Date(Date.now() + 600000),
              participantCriteria: {
                codeFilter: { include: [students[0].code] },
              },
              ...invalid,
            })
            .expect(400);
        }
        const created = await http
          .post(base)
          .set(organizer)
          .send({
            title: prefix,
            latitude: 10,
            longitude: 106,
            radius: 100,
            openAt: new Date(Date.now() - 60000),
            closeAt: new Date(Date.now() + 600000),
            participantCriteria: {
              codeFilter: { include: students.map((s) => s.code) },
            },
          })
          .expect(201);
        const id: number = created.body.data.id;
        const session = base + '/' + id;
        await http
          .patch(session)
          .set(organizer)
          .send({ closeAt: null })
          .expect(400);
        const temporary = (
          await http
            .post('/v2/units')
            .set(admin)
            .send({ name: prefix + '-new', parentId: unit.id, level: 9 })
            .expect(201)
        ).body.data;
        expect(temporary).toMatchObject({ parentId: unit.id, level: 1 });
        const childPath = '/v2/units/' + temporary.id;
        const filter = async (exclude: number[] = []) =>
          (
            await http
              .post('/v2/users/test-filter')
              .set(organizer)
              .send({ unitFilter: { include: [unit.id], exclude } })
              .expect(201)
          ).body.data;
        const changeUnit = (unitId: number) =>
          http
            .patch('/v2/users/' + students[0].id + '/unit/' + unitId)
            .set(admin)
            .expect(200);
        try {
          const confirmation = 'xac-nhan';
          const preview = childPath + '/delete-preview';
          await http.get(preview).set(organizer).expect(403);
          await http
            .delete(childPath)
            .set(organizer)
            .send({ confirmation })
            .expect(403);
          await http.delete(childPath).set(admin).expect(400);
          await http
            .delete(childPath)
            .set(admin)
            .send({ confirmation: 'xac-nha' })
            .expect(400);
          const blocked = await http
            .delete('/v2/units/' + unit.id)
            .set(admin)
            .send({ confirmation: '  xac-nhan  ' })
            .expect(409);
          expect(blocked.body.code).toBe('UNIT_HAS_CHILDREN');
          expect(
            (await http.get(preview).set(admin).expect(200)).body.data,
          ).toEqual({ children: 0, users: 0, participants: 0 });
          await changeUnit(temporary.id);
          const occupied = await http
            .delete(childPath)
            .set(admin)
            .send({ confirmation })
            .expect(409);
          expect(occupied.body.code).toBe('UNIT_HAS_USERS');
          expect(
            (await http.get(preview).set(admin).expect(200)).body.data,
          ).toEqual({ children: 0, users: 1, participants: 1 });
          await changeUnit(temporary.id);
          expect(await filter()).toHaveLength(people.length);
          expect(await filter([temporary.id])).not.toContain(students[0].id);
          await http
            .patch(childPath)
            .set(organizer)
            .send({ parentId: null })
            .expect(403);
          await http
            .patch('/v2/units/' + unit.id)
            .set(admin)
            .send({ parentId: temporary.id, confirmation })
            .expect(400);
          await http
            .patch(childPath)
            .set(admin)
            .send({ name: '   ' })
            .expect(400);
          const renamed = await http
            .patch(childPath)
            .set(admin)
            .send({ name: 'Team', level: 99 })
            .expect(200);
          expect(renamed.body.data).toMatchObject({
            parentId: unit.id,
            level: 1,
            name: 'Team',
          });
          for (const value of [undefined, 'xac-nha']) {
            const rejected = await http
              .patch(childPath)
              .set(admin)
              .send({ parentId: null, confirmation: value })
              .expect(400);
            expect(rejected.body.code).toBe('UNIT_INVALID_CONFIRMATION');
          }
          const moved = await http
            .patch(childPath)
            .set(admin)
            .send({ parentId: null, confirmation })
            .expect(200);
          expect(moved.body.data).toMatchObject({
            parentId: null,
            level: 0,
            name: 'Team',
          });
          expect(await filter()).not.toContain(students[0].id);
          expect(
            (await http.get(session).set(organizer).expect(200)).body.data
              .participants,
          ).toHaveLength(3);
          await changeUnit(unit.id);
          await http
            .delete(childPath)
            .set(admin)
            .send({ confirmation })
            .expect(200);
          await http
            .delete(childPath)
            .set(admin)
            .send({ confirmation })
            .expect(404);
        } finally {
          await changeUnit(unit.id);
          await db.unit.deleteMany({ where: { id: temporary.id } });
        }
        await http
          .patch(session + '/cancel?pendingOnly=true')
          .set(organizer)
          .expect(409);
        await http
          .patch(session + '?pendingOnly=true')
          .set(organizer)
          .send({ closeAt: new Date(Date.now() + 1200000) })
          .expect(409);
        await http
          .patch(base + '/places/' + place.id)
          .set(organizer)
          .send({ ...location, active: false, radius: 500 })
          .expect(200);
        const live = (
          await http
            .get(session + '/live')
            .set(organizer)
            .expect(200)
        ).body.data;
        expect(live.detail.radius).toBe(100);
        expect(
          (
            await http
              .get(session + '/live?version=' + live.version)
              .set(organizer)
              .expect(200)
          ).body.data.detail,
        ).toBeNull();
        await http
          .get(session + '/live')
          .set(auth(other.token))
          .expect(404);
        const notices = async (token = students[0].token) =>
          (
            await http
              .get(base + '/notices')
              .set(auth(token))
              .expect(200)
          ).body.data;
        const [notice] = await notices();
        expect(notice).toMatchObject({
          read: false,
          kind: 'new',
          session: { id },
        });
        await http
          .patch(base + '/notices/' + id)
          .set(a)
          .send({ version: notice.version })
          .expect(200);
        expect((await notices())[0].read).toBe(true);
        expect((await notices(students[1].token))[0].read).toBe(false);
        await http
          .get(session + '/qr')
          .set(auth(other.token))
          .expect(404);
        const qr = await http
          .get(session + '/qr')
          .set(organizer)
          .expect('Cache-Control', 'no-store')
          .expect(200);
        const check = async (
          index: number,
          qrToken?: string,
          machine = index,
          sessionId = id,
          expected = 201,
          centered = false,
          requestReview = false,
          accuracy = 10,
        ) => {
          const user = students[index],
            headers = auth(user.token);
          const challenge = await http
            .post('/v2/attendance/challenge')
            .set(headers)
            .send({ sessionId })
            .expect(201);
          const nonce: string = challenge.body.data.nonce;
          const { device, publicKey, privateKey } = devices[machine];
          const location = {
            latitude: centered ? 10 : 10.0009,
            longitude: 106,
            accuracy,
            timestamp: Date.now(),
            isMockLocation: false,
          };
          const message = JSON.stringify([
            'gps-check-in-v1',
            user.id,
            nonce,
            publicKey,
            device.deviceId,
            device.platform,
            device.model,
            sessionId,
            location.latitude,
            location.longitude,
            location.accuracy,
            location.timestamp,
            false,
          ]);
          const signature = sign(
            'sha256',
            Buffer.from(message),
            privateKey,
          ).toString('base64');
          const response = await http
            .post('/v2/attendance/check-in')
            .set(headers)
            .send({
              sessionId,
              device,
              location,
              qrToken,
              requestReview,
              integrity: { publicKey, signature, nonce, integrityToken: null },
            })
            .expect(expected);
          const result = response.body.data;
          if (result?.status === 'ACTION_REQUIRED')
            expect(result.nextStep).toBe(
              qrToken ? 'MEET_ORGANIZER' : 'SCAN_QR',
            );
          return result?.status;
        };
        // Mượn máy vẫn hợp lệ. Chỉ tài khoản cố dùng lại máy đã điểm danh bị gắn cờ.
        expect(await check(0, qr.body.data.token, 1)).toBe('VALID');
        expect(await db.riskFlag.count({ where: { sessionId: id } })).toBe(0);
        const fp = createHash('sha256')
          .update(Buffer.from(devices[1].publicKey, 'base64'))
          .digest('hex');
        const suspended = 'attendance:duplicate-device:' + fp;
        expect(await redis.exists(suspended)).toBe(0);
        expect(await check(1, qr.body.data.token)).toBe('REJECTED');
        expect(await redis.exists(suspended)).toBe(1);
        expect(
          await db.riskFlag.findMany({ where: { sessionId: id } }),
        ).toMatchObject([
          { kind: 'DUPLICATE_DEVICE', userId: students[1].id, points: 30 },
        ]);
        expect(await check(1, qr.body.data.token, 0)).toBe('VALID');
        expect(
          await db.registeredDevice.count({
            where: { userId: { in: students.map((s) => s.id) } },
          }),
        ).toBe(students.length);
        const reviewsFor = async (sid: number) =>
          (
            await http
              .get('/v2/attendance/sessions/' + sid + '/reviews')
              .set(organizer)
              .expect(200)
          ).body.data as { userId: number; reviewId: string }[];
        expect(await check(2)).toBe('ACTION_REQUIRED');
        expect(await reviewsFor(id)).toHaveLength(0);
        const manualCheck = (i: number, machine: number, sid: number) =>
          check(i, undefined, machine, sid, 201, false, true);
        expect(await manualCheck(2, 2, id)).toBe('REVIEW');
        const [old] = await reviewsFor(id);
        expect(await manualCheck(2, 2, id)).toBe('REVIEW');
        const [latest] = await reviewsFor(id);
        expect(latest.reviewId).not.toBe(old.reviewId);
        const resolveInPerson = (
          reviewId: string,
          confirmedInPerson?: boolean,
        ) =>
          http
            .patch(
              '/v2/attendance/sessions/' + id + '/reviews/' + students[2].id,
            )
            .set(organizer)
            .send({
              decision: 'approve',
              reviewId,
              confirmedInPerson,
              reason: 'Đã xác minh',
            });
        await resolveInPerson(old.reviewId, true).expect(400);
        await resolveInPerson(latest.reviewId).expect(400);
        expect(await check(2, 'invalid')).toBe('REJECTED');
        const metrics = (
          await http
            .get(base + '/operations')
            .set(admin)
            .expect(200)
        ).body.data;
        expect(metrics).toMatchObject({
          rejected: { INVALID_QR: 1 },
          scheduler: { failures: 0 },
        });
        expect(JSON.stringify(metrics)).not.toContain(
          devices[0].device.deviceId,
        );
        expect(JSON.stringify(metrics)).not.toContain(qr.body.data.token);
        const analytics = (where: object, grouped = false) =>
          http
            .post('/v2/attendance/analytics/query')
            .set(organizer)
            .send({
              scope: 'all',
              where,
              ...(grouped ? { groupBy: { userCode: true } } : {}),
              select: grouped
                ? {
                    finalizedTotal: true,
                    finalizedExcused: true,
                    absentSessionIds: true,
                  }
                : {
                    total: true,
                    present: true,
                    pending: true,
                    absent: true,
                    excused: true,
                    completionRate: true,
                  },
            });
        const summary = async (grouped = false) =>
          (await analytics({ sessionId: { equals: id } }, grouped).expect(200))
            .body.data;
        expect(await summary()).toMatchObject({
          rows: [{ present: 2, pending: 1, absent: 0 }],
          provisional: true,
        });
        await resolveInPerson(latest.reviewId, true).expect(200);
        await http
          .patch(session + '/close')
          .set(organizer)
          .expect(200);
        await http
          .get(session + '/qr')
          .set(organizer)
          .expect(409);
        await http
          .post('/v2/attendance/challenge')
          .set(a)
          .send({ sessionId: id })
          .expect(400);
        await app.get(RecordsService).flushSessionToDb(id);
        const reviewLog = await db.auditLog.findUniqueOrThrow({
          where: {
            sourceId_reviewKey: {
              sourceId: 1,
              reviewKey: id + ':' + students[2].id,
            },
          },
        });
        expect(reviewLog.metadata).toMatchObject({
          reviewId: latest.reviewId,
          confirmedInPerson: true,
          decision: 'approve',
        });
        await http
          .patch(session + '/records/' + students[0].id)
          .set(organizer)
          .send({ status: 'absent', reason: 'Đối soát' })
          .expect(200);
        const corrected = (await http.get(session).set(organizer).expect(200))
          .body.data.participants;
        expect(corrected).toContainEqual(
          expect.objectContaining({ status: 'absent', checkedInAt: null }),
        );
        const historyRows = (
          await http
            .get(base + '/me?scope=history')
            .set(a)
            .expect(200)
        ).body.data;
        expect(historyRows).toContainEqual(
          expect.objectContaining({
            id,
            myAttendance: expect.objectContaining({
              status: 'absent',
              checkedInAt: null,
            }),
          }),
        );
        expect((await summary(true)).rows).toContainEqual(
          expect.objectContaining({
            userCode: students[0].code,
            finalizedTotal: 1,
            absentSessionIds: [id],
          }),
        );
        await http
          .patch(session + '/records/' + students[0].id)
          .set(organizer)
          .send({ status: 'excused', reason: 'Đã xác nhận' })
          .expect(200);
        expect(await summary()).toMatchObject({
          rows: [{ total: 3, present: 2, excused: 1, completionRate: 1 }],
          provisional: false,
        });
        const attempts =
          '/v2/audit-logs?sessionId=' + id + '&participantId=' + students[2].id;
        const logs = (await http.get(attempts).set(organizer).expect(200)).body
          .data.items;
        expect(logs).toContainEqual(
          expect.objectContaining({
            action: 'CHECK_IN_REJECTED',
            reason: 'INVALID_QR',
          }),
        );
        expect(logs).toContainEqual(
          expect.objectContaining({ action: 'REVIEW_RESOLVED' }),
        );
        expect(
          (await http.get(attempts).set(auth(other.token)).expect(200)).body
            .data.items,
        ).toEqual([]);
        const history = await http
          .get(base + '/me?scope=history&limit=1')
          .set(a)
          .expect(200);
        expect(history.body.data).toMatchObject([
          { id, myAttendance: { status: 'excused' } },
        ]);
        expect(history.body.data[0]).not.toHaveProperty('latitude');
        expect((await notices())[0]).toMatchObject({
          kind: 'correction',
          read: false,
          session: { id, myAttendance: { status: 'excused' } },
        });
        expect(
          (
            await http
              .get(base + '/me?scope=report')
              .set(a)
              .expect(200)
          ).body.data,
        ).toMatchObject([{ id, provisional: false }]);
        expect((await summary(true)).rows).toContainEqual(
          expect.objectContaining({
            userCode: students[0].code,
            finalizedExcused: 1,
            finalizedTotal: 1,
            absentSessionIds: [],
          }),
        );
        const repeat = {
          seriesId: randomUUID(),
          title: 'weekly',
          latitude: 10,
          longitude: 106,
          radius: 100,
          openAt: new Date(Date.now() + 3600000),
          closeAt: new Date(Date.now() + 7200000),
          participantCriteria: { codeFilter: { include: [students[0].code] } },
        };
        const add = async () =>
          (await http.post(base).set(organizer).send(repeat).expect(201)).body
            .data;
        const first = await add();
        expect((await add()).id).toBe(first.id);
        const initial = (await notices()).find(
          (n: { session: { id: number } }) => n.session.id === first.id,
        );
        await http
          .patch(base + '/' + first.id)
          .set(organizer)
          .send({ closeAt: new Date(Date.now() + 8000000) })
          .expect(200);
        expect(await notices()).toContainEqual(
          expect.objectContaining({ kind: 'changed' }),
        );
        await http
          .patch(base + '/notices/' + first.id)
          .set(a)
          .send({ version: initial.version })
          .expect(200);
        expect(await notices()).toContainEqual(
          expect.objectContaining({ kind: 'changed', read: false }),
        );
        await http
          .patch(base + '/' + first.id + '/cancel')
          .set(organizer)
          .expect(200);
        expect(await notices()).toContainEqual(
          expect.objectContaining({ kind: 'cancelled' }),
        );

        const newSession = async () =>
          (
            await http
              .post(base)
              .set(organizer)
              .send({
                title: randomUUID(),
                latitude: 10,
                longitude: 106,
                radius: 100,
                openAt: new Date(Date.now() - 60000),
                closeAt: new Date(Date.now() + 600000),
                participantCriteria: {
                  codeFilter: { include: students.map((s) => s.code) },
                },
              })
              .expect(201)
          ).body.data.id as number;
        const next = await newSession();
        // Máy 0 vừa cho tài khoản 1 mượn. Chủ máy vẫn được dùng ở phiên sau.
        expect(await check(0, undefined, 0, next, 201, true)).toBe('VALID');
        await check(0, undefined, 0, next, 409, true);
        expect(
          await db.riskFlag.count({ where: { userId: students[0].id } }),
        ).toBe(0);
        const weak = await newSession();
        expect(await check(0, undefined, 0, weak, 201, true, false, 65)).toBe(
          'ACTION_REQUIRED',
        );
        expect(await reviewsFor(weak)).toHaveLength(0);
        const code = (
          await http
            .get(base + '/' + weak + '/qr')
            .set(organizer)
            .expect(200)
        ).body.data.token;
        expect(await check(0, code, 0, weak, 201, true, false, 76)).toBe(
          'ACTION_REQUIRED',
        );
        expect(await reviewsFor(weak)).toHaveLength(0);
        expect(await check(0, code, 0, weak, 201, true, false, 65)).toBe(
          'VALID',
        );
        expect(await reviewsFor(weak)).toHaveLength(0);
        const race = await newSession();
        const results = await Promise.all(
          [0, 2].map((i) => check(i, undefined, 2, race, 201, true)),
        );
        expect(results.sort()).toEqual(['REJECTED', 'VALID']);
        const manual = await newSession();
        for (const i of [0, 2]) {
          expect(await manualCheck(i, 0, manual)).toBe('ACTION_REQUIRED');
          expect(await manualCheck(i, 0, manual)).toBe('REVIEW');
        }
        const pendingReviews = await reviewsFor(manual);
        const approvals = await Promise.all(
          [0, 2].map((i) =>
            http
              .patch(
                '/v2/attendance/sessions/' +
                  manual +
                  '/reviews/' +
                  students[i].id,
              )
              .set(organizer)
              .send({
                decision: 'approve',
                confirmedInPerson: true,
                reviewId: pendingReviews.find(
                  (c) => c.userId === students[i].id,
                )!.reviewId,
                reason: 'Đã xác minh',
              }),
          ),
        );
        expect(approvals.map((r) => r.status).sort()).toEqual([200, 409]);
        // Ứng dụng có thể mất phản hồi sau khi máy chủ đã nhận điểm danh.
        const retry = await newSession();
        expect(await check(0, undefined, 0, retry, 201, true, false, 65)).toBe(
          'ACTION_REQUIRED',
        );
        expect(await check(0, undefined, 0, retry, 201, true, true, 65)).toBe(
          'REVIEW',
        );
        const [priorReview] = await reviewsFor(retry);
        expect(await check(0, undefined, 0, retry, 201, true)).toBe('VALID');
        expect(await reviewsFor(retry)).toEqual([]);
        await http
          .patch(
            '/v2/attendance/sessions/' + retry + '/reviews/' + students[0].id,
          )
          .set(organizer)
          .send({ decision: 'reject', reviewId: priorReview.reviewId })
          .expect(400);
        const reloaded = (
          await http
            .get(base + '/me?scope=current')
            .set(a)
            .expect(200)
        ).body.data;
        expect(reloaded).toContainEqual(
          expect.objectContaining({
            id: retry,
            myAttendance: expect.objectContaining({ status: 'present' }),
          }),
        );
        const closing = await newSession();
        const closeResults = await Promise.all(
          [1, 2].map(() =>
            http.patch(base + '/' + closing + '/close').set(organizer),
          ),
        );
        expect(closeResults.map((r) => r.status).sort()).toEqual([200, 409]);
        await http
          .patch(base + '/' + closing)
          .set(organizer)
          .send({ closeAt: new Date(Date.now() + 120000) })
          .expect(409);
        const invalidRange = { from: '2026-12-20', until: '2026-12-19' };
        await analytics({
          openAt: { gte: '2026-12-20T00:00:00Z', lt: '2026-12-19T00:00:00Z' },
        }).expect(400);
        await http
          .get(base + '/me?scope=report')
          .query(invalidRange)
          .set(a)
          .expect(400);
        const damaged = await newSession();
        await redis.hdel(
          'attendance:buffer:' + damaged,
          String(students[0].id),
        );
        const unavailable = await analytics({
          sessionId: { equals: damaged },
        }).expect(503);
        expect(unavailable.body.code).toBe(
          'ATTENDANCE_ANALYTICS_RECORD_UNAVAILABLE',
        );
        for (const [path, headers] of [
          [base + '/' + damaged, organizer],
          [base + '/me?scope=current', a],
          [base + '/me?scope=report', a],
        ] as const) {
          const response = await http.get(path).set(headers).expect(503);
          expect(response.body.code).toBe(
            'ATTENDANCE_SESSION_RECORD_UNAVAILABLE',
          );
        }
      } finally {
        const ids = people.map((p) => p.id);
        await db.riskFlag.deleteMany({ where: { userId: { in: ids } } });
        await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
        await db.attendanceSession.deleteMany({
          where: { createdBy: owner.id },
        });
        await db.account.deleteMany({ where: { userId: { in: ids } } });
        await db.user.deleteMany({ where: { id: { in: ids } } });
        await db.unit.delete({ where: { id: unit.id } });
        const keys = (await redis.keys(keyPrefix + '*')).filter((key) =>
          key.startsWith(keyPrefix),
        );
        if (keys.length)
          await redis.del(...keys.map((key) => key.slice(keyPrefix.length)));
      }
    } finally {
      await setup.$disconnect();
      await app.close();
    }
  },
  30000,
);
