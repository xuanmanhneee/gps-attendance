import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { requestAudit } from '../src/audit-log/request-audit';
import { AuditLogService } from '../src/audit-log/audit-log.service';
import { ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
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
    const base = '/v0/attendance-sessions';
    const prefix = randomUUID();
    try {
      expect(await redis.dbsize()).toBe(0);
      expect(await db.attendanceSession.count()).toBe(0);
      await app.init();
      const unit = await db.unit.create({ data: { level: 0, name: prefix } });
      const people = await Promise.all(
        ['owner', 'other', 'a', 'b', 'c'].map(async (name) => {
          const role = name.length === 1 ? 'participant' : 'organizer';
          const username = prefix + name;
          const user = await db.user.create({
            data: { fullname: name, role, code: username, unitId: unit.id },
          });
          const token = jwt.sign({ sub: user.id, username, role });
          return { ...user, token };
        }),
      );
      const [owner, other, ...students] = people;
      try {
        const devices = await Promise.all(
          students.map(async (user) => {
            await db.account.create({
              data: {
                userId: user.id,
                username: user.code,
                passwordHash: 'unused',
              },
            });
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
        const admin = auth(
          jwt.sign({ sub: other.id, username: other.code, role: 'admin' }),
        );
        await http
          .get(base + '/operations')
          .set(organizer)
          .expect(403);
        await http
          .patch('/v0/users/' + students[0].id + '/unit/' + unit.id)
          .set(organizer)
          .expect(403);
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
          .expect(403);
        expect(
          (
            await http
              .get(base + '/places')
              .set(auth(other.token))
              .expect(200)
          ).body.data,
        ).toEqual([]);
        await http
          .patch('/v0/users/me')
          .set(a)
          .send({ fullname: ' ' })
          .expect(400);
        await http
          .patch('/v0/users/me')
          .set(a)
          .send({ fullname: ' An ', role: 'admin' })
          .expect(200);
        expect(
          await db.user.findUniqueOrThrow({ where: { id: students[0].id } }),
        ).toMatchObject({ fullname: 'An', role: 'participant' });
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
        const temporary = (
          await http
            .post('/units')
            .set(admin)
            .send({ name: prefix + '-new', parentId: unit.id, level: 9 })
            .expect(201)
        ).body.data;
        expect(temporary).toMatchObject({ parentId: unit.id, level: 1 });
        const childPath = '/units/' + temporary.id;
        const filter = async (exclude: number[] = []) =>
          (
            await http
              .post('/v0/users/test-filter')
              .set(organizer)
              .send({ unitFilter: { include: [unit.id], exclude } })
              .expect(201)
          ).body.data;
        const changeUnit = (unitId: number) =>
          http
            .patch('/v0/users/' + students[0].id + '/unit/' + unitId)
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
            .delete('/units/' + unit.id)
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
            .patch('/units/' + unit.id)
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
          .expect(403);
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
          .expect(403);
        const qr = await http
          .get(session + '/qr')
          .set(organizer)
          .expect('Cache-Control', 'no-store')
          .expect(200);
        const check = async (index: number, qrToken?: string) => {
          const user = students[index],
            headers = auth(user.token);
          const challenge = await http
            .post('/v0/attendance/challenge')
            .set(headers)
            .send({ sessionId: id })
            .expect(201);
          const nonce: string = challenge.body.data.nonce;
          const { device, publicKey, privateKey } = devices[index];
          const location = {
            latitude: 10.0009,
            longitude: 106,
            accuracy: 10,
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
            id,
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
            .post('/v0/attendance/check-in')
            .set(headers)
            .send({
              sessionId: id,
              device,
              location,
              qrToken,
              integrity: { publicKey, signature, nonce, integrityToken: null },
            })
            .expect(201);
          return response.body.data.status;
        };
        expect(await check(0, qr.body.data.token)).toBe('VALID');
        expect(await check(1, qr.body.data.token)).toBe('VALID');
        expect(await check(2)).toBe('REVIEW');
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
        const summary = async () =>
          (
            await http
              .get(base + '/statistics?sessionId=' + id)
              .set(organizer)
              .expect(200)
          ).body.data;
        expect(await summary()).toMatchObject({
          present: 2,
          pending: 1,
          absent: 0,
          provisional: true,
        });
        await http
          .patch('/v0/attendance/sessions/' + id + '/reviews/' + students[2].id)
          .set(organizer)
          .send({ decision: 'approve', reason: 'Đã xác minh' })
          .expect(200);
        await http
          .patch(session + '/close')
          .set(organizer)
          .expect(200);
        await http
          .get(session + '/qr')
          .set(organizer)
          .expect(409);
        await http
          .post('/v0/attendance/challenge')
          .set(a)
          .send({ sessionId: id })
          .expect(400);
        await app.get(RecordsService).flushSessionToDb(id);
        await http
          .patch(session + '/records/' + students[0].id)
          .set(organizer)
          .send({ status: 'absent', reason: 'Đối soát' })
          .expect(200);
        expect((await summary()).absences).toContainEqual(
          expect.objectContaining({
            code: students[0].code,
            total: 1,
            absent: [id],
          }),
        );
        await http
          .patch(session + '/records/' + students[0].id)
          .set(organizer)
          .send({ status: 'excused', reason: 'Đã xác nhận' })
          .expect(200);
        expect(await summary()).toMatchObject({
          total: 3,
          present: 2,
          excused: 1,
          completionRate: 1,
          provisional: false,
        });
        const attempts =
          '/v0/audit-logs?sessionId=' + id + '&participantId=' + students[2].id;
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
        expect((await summary()).absences).toContainEqual(
          expect.objectContaining({
            code: students[0].code,
            excused: 1,
            total: 1,
            absent: [],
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
      } finally {
        const ids = people.map((p) => p.id);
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
      await app.close();
    }
  },
  30000,
);
