import { authenticated } from '../security/actor';
import {
  DeviceHistoryService,
  suspensionKey,
  DEVICE_HISTORY_TTL_SEC,
} from '../../src/check-in/signals/device-history.service';
import Redis from 'ioredis';
import { RedisService } from '../../src/redis/redis.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { PrismaDeviceTrustRepository } from '../../src/device-trust/repositories/prisma-device-trust.repository';
import { DeviceTrustService } from '../../src/device-trust/device-trust.service';

it('bỏ cache cũ khi thu hồi trong lúc nạp hoặc ghi lastSeenAt và khi Redis lỗi', async () => {
  const before = process.env.ATTENDANCE_DEVICE_CACHE;
  process.env.ATTENDANCE_DEVICE_CACHE = 'single-process';
  try {
    const device = {
      deviceId: 'id',
      platform: 'android' as const,
      model: 'test',
    };
    const key = { publicKey: 'public', fingerprint: 'fp' };
    const row = { id: 5, userId: 2, ...device, ...key };
    const repository = {
      trustedDevices: jest
        .fn()
        .mockResolvedValue([
          row,
          { ...row, id: 6, userId: 3, fingerprint: 'other' },
        ]),
      change: jest.fn().mockResolvedValue(row),
      register: jest.fn().mockResolvedValue({ id: 5, trustStatus: 'BLOCKED' }),
      recordSeen: jest.fn(),
    };
    const redis = { eval: jest.fn() };
    const service = authenticated(
      new DeviceTrustService(repository as never, redis as never),
    );
    const read = () => service.register(2, device, key, 3);
    const preload = () => service.preload(3, [2]);
    await preload();
    expect((await read())?.trustStatus).toBe('TRUSTED');
    expect(
      (await service.register(3, device, { ...key, fingerprint: 'other' }, 3))
        ?.id,
    ).toBe(6);
    expect(
      (await service.register(2, device, { ...key, publicKey: 'other' }, 3))
        ?.trustStatus,
    ).toBe('BLOCKED');
    for (const change of [
      () => service.updateTrust(5, 1, { trustStatus: 'BLOCKED' }),
      () =>
        service.replaceDevice(5, 1, {
          newDeviceId: 'other',
          trustStatus: 'TRUSTED',
        }),
      () => service.updateTrust(5, 1, { trustStatus: 'UNVERIFIED' }),
    ]) {
      await preload();
      const inFlight = read();
      const loading = preload();
      await change();
      await loading;
      expect((await inFlight)?.trustStatus).toBe('BLOCKED');
      expect((await read())?.trustStatus).toBe('BLOCKED');
    }
    const loading = preload();
    await service.resetDevice(5, 1);
    await loading;
    expect((await read())?.trustStatus).toBe('BLOCKED');
    await preload();
    const checking = read();
    await service.resetDevice(5, 1);
    expect((await checking)?.trustStatus).toBe('BLOCKED');
    await preload();
    redis.eval.mockRejectedValueOnce(new Error('Redis down'));
    expect((await read())?.trustStatus).toBe('BLOCKED');
    service.release(3);
    expect((await read())?.trustStatus).toBe('BLOCKED');
    redis.eval.mockResolvedValueOnce(['5:fp', '1000']);
    repository.recordSeen.mockRejectedValueOnce(new Error('DB down'));
    await expect(service.flushSeen()).rejects.toThrow('DB down');
    redis.eval.mockResolvedValueOnce(['5:fp', '1000']);
    await service.flushSeen();
    expect(repository.recordSeen).toHaveBeenLastCalledWith([
      { id: 5, fingerprint: 'fp', seen: 1000 },
    ]);
  } finally {
    if (before === undefined) delete process.env.ATTENDANCE_DEVICE_CACHE;
    else process.env.ATTENDANCE_DEVICE_CACHE = before;
  }
});

const integration =
  process.env.POSTGRES_RECOVERY_TEST_URL && process.env.REDIS_BUFFER_TEST_URL
    ? it
    : it.skip;
integration(
  'hai phiên dùng chung máy, ghi lại sau mất ACK và bỏ qua máy đã reset',
  async () => {
    const url = process.env.DATABASE_URL,
      mode = process.env.ATTENDANCE_DEVICE_CACHE;
    process.env.DATABASE_URL = process.env.POSTGRES_RECOVERY_TEST_URL;
    process.env.ATTENDANCE_DEVICE_CACHE = 'single-process';
    const db = new PrismaService();
    if (url) process.env.DATABASE_URL = url;
    else delete process.env.DATABASE_URL;
    const client = new Redis(process.env.REDIS_BUFFER_TEST_URL!);
    const redis = new RedisService(client);
    const repo = new PrismaDeviceTrustRepository(db);
    const service = authenticated(new DeviceTrustService(repo, redis));
    const key = { fingerprint: 'a'.repeat(64), publicKey: 'b'.repeat(124) };
    const device = {
      deviceId: 'cache-test',
      model: 'test',
      platform: 'android' as const,
    };
    try {
      if (await client.dbsize()) throw new Error('Cần Redis riêng');
      const history = new DeviceHistoryService(redis);
      const fp = key.fingerprint;
      try {
        expect(await history.suspended(fp)).toBe(false);
        await history.suspend(fp);
        expect(await history.suspended(fp)).toBe(true);
        expect(await client.ttl(suspensionKey(fp))).toBeGreaterThanOrEqual(
          DEVICE_HISTORY_TTL_SEC - 1,
        );
        await client.expire(suspensionKey(fp), 0);
        expect(await history.suspended(fp)).toBe(false);
      } finally {
        await client.del(suspensionKey(fp));
      }
      const unit = await db.unit.create({
        data: { name: 'cache-test', level: 0 },
      });
      const user = await db.user.create({
        data: {
          unitId: unit.id,
          code: 'cache-test-' + unit.id,
          fullname: 'test',
        },
      });
      try {
        const row = await db.registeredDevice.create({
          data: {
            ...key,
            ...device,
            userId: user.id,
            trustStatus: 'TRUSTED',
            approved: true,
            lastSeenAt: new Date(0),
          },
        });
        const eligible = async () =>
          (await service.register(user.id, device, key, 2))?.eligible;
        expect(await eligible()).toBe(true);
        for (const id of [1, 2]) {
          await service.preload(id, [user.id]);
          await service.register(user.id, device, key, id);
        }
        expect(await eligible()).toBe(true);
        delete process.env.ATTENDANCE_DEVICE_CACHE;
        expect(await eligible()).toBe(true);
        process.env.ATTENDANCE_DEVICE_CACHE = 'single-process';
        expect(await eligible()).toBe(true);
        service.release(1);
        const queue = 'attendance:device-last-seen';
        expect(await client.zcard(queue)).toBe(1);
        const member = row.id + ':' + key.fingerprint;
        const score = Number(await client.zscore(queue, member));
        const original = repo.recordSeen.bind(repo);
        jest.spyOn(repo, 'recordSeen').mockImplementationOnce(async (rows) => {
          await original(rows);
          throw new Error('lost ack');
        });
        await expect(service.flushSeen()).rejects.toThrow('lost ack');
        await service.flushSeen();
        expect(await client.zcard(queue)).toBe(0);
        const read = () =>
          db.registeredDevice.findUniqueOrThrow({ where: { id: row.id } });
        expect((await read()).lastSeenAt.getTime()).toBe(score);
        const replacement = { ...device, deviceId: 'replacement' };
        const replacementKey = {
          fingerprint: 'c'.repeat(64),
          publicKey: 'd'.repeat(124),
        };
        await service.submit(
          user.id,
          replacementKey,
          replacement,
          'test',
          row.id,
        );
        expect(await eligible()).toBe(false);
        await service.preload(2, [user.id]);
        expect(await eligible()).toBe(false);
        const pendingSeen = (await read()).lastSeenAt.getTime();
        const next = (await repo.requests())[0].target;
        const beforeSeen = (
          await db.registeredDevice.findUniqueOrThrow({
            where: { id: next.id },
          })
        ).lastSeenAt;
        await service.replaceDevice(row.id, user.id, {
          newDeviceId: replacement.deviceId,
          trustStatus: 'TRUSTED',
        });
        expect(
          (await service.register(user.id, device, key, 2))?.trustStatus,
        ).toBe('UNVERIFIED');
        await client.zadd(queue, pendingSeen + 100, member);
        await service.flushSeen();
        expect((await read()).lastSeenAt.getTime()).toBe(pendingSeen);
        expect(
          (
            await db.registeredDevice.findUniqueOrThrow({
              where: { id: next.id },
            })
          ).lastSeenAt.getTime(),
        ).toBe(beforeSeen.getTime());
        const readNext = () =>
          service.register(user.id, replacement, replacementKey, 2);
        await service.preload(2, [user.id]);
        expect((await readNext())?.trustStatus).toBe('TRUSTED');
        await service.updateTrust(next.id, user.id, { trustStatus: 'BLOCKED' });
        expect((await readNext())?.trustStatus).toBe('BLOCKED');
        await service.updateTrust(next.id, user.id, { trustStatus: 'TRUSTED' });
        await service.preload(2, [user.id]);
        await service.resetDevice(next.id, user.id);
        expect((await readNext())?.trustStatus).toBe('UNVERIFIED');
      } finally {
        await db.auditLog.deleteMany({ where: { actorId: user.id } });
        await client.del('attendance:device-last-seen');
        await db.user.delete({ where: { id: user.id } });
        await db.unit.delete({ where: { id: unit.id } });
      }
    } finally {
      if (mode === undefined) delete process.env.ATTENDANCE_DEVICE_CACHE;
      else process.env.ATTENDANCE_DEVICE_CACHE = mode;
      client.disconnect();
      await db.$disconnect();
    }
  },
);
