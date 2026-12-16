import { PrismaService } from '../../src/prisma/prisma.service';
import { PrismaDeviceTrustRepository } from '../../src/device-trust/repositories/prisma-device-trust.repository';

const integration = process.env.POSTGRES_RECOVERY_TEST_URL ? it : it.skip;
integration(
  'liên kết 1–1, ba phiên riêng biệt, đăng ký, hủy và đổi máy đồng thời',
  async () => {
    const url = process.env.DATABASE_URL;
    process.env.DATABASE_URL = process.env.POSTGRES_RECOVERY_TEST_URL;
    const db = new PrismaService();
    if (url) process.env.DATABASE_URL = url;
    else delete process.env.DATABASE_URL;
    const repo = new PrismaDeviceTrustRepository(db);
    const unit = await db.unit.create({ data: { name: 'devices', level: 0 } });
    const create = (code: string) =>
      db.user.create({
        data: {
          unitId: unit.id,
          role: 'participant',
          code: code + unit.id,
          fullname: 'test',
        },
      });
    const { id } = await create('request');
    const other = await create('other');
    const key = (name: string) => ({
      fingerprint: name.repeat(64),
      publicKey: name.repeat(124),
    });
    const device = (name: string) => ({
      deviceId: name,
      platform: 'android' as const,
      model: 'owner-test-' + unit.id,
    });
    const register = (name: string, user = id) =>
      repo.register(user, device(name), key(name));
    const submit = (name: string, previousId?: number) =>
      repo.submit(id, key(name), device(name), 'test', previousId);
    const pending = async () =>
      (await repo.requests(id)).find((r) => r.status === 'PENDING')!.id;
    try {
      const a = (await register('a'))!,
        b = (await register('b', other.id))!;
      expect(a.trustStatus).toBe('UNVERIFIED');
      expect(await register('a', other.id)).toMatchObject({
        id: null,
        ownedByOther: true,
        approved: false,
      });
      expect(await register('b')).toMatchObject({
        id: null,
        ownedByOther: true,
        approved: false,
      });
      expect(await register('c')).toMatchObject({
        id: null,
        ownedByOther: false,
      });
      const list = () =>
        repo.list({ page: 1, limit: 15, search: device('a').model });
      expect((await list()).total).toBe(2);
      expect(
        await db.registeredDevice.count({
          where: { userId: { in: [id, other.id] } },
        }),
      ).toBe(2);
      expect(await submit('b', a.id!)).toBe(false);
      expect(await submit('c', b.id!)).toBe(false);
      await Promise.all([1, 1, 2].map((s) => repo.recordSuccess(a.id!, s)));
      expect(await repo.trustedDevices([id])).toHaveLength(0);
      await repo.recordSuccess(a.id!, 3);
      expect(await repo.trustedDevices([id])).toHaveLength(1);
      expect(
        (await Promise.all([submit('c', a.id!), submit('d', a.id!)])).sort(),
      ).toEqual([false, true]);
      const swap = await pending();
      expect(await repo.trustedDevices([id])).toHaveLength(0);
      expect((await list()).total).toBe(2);
      expect(await repo.decide(swap, other.id, 'CANCELLED')).toBe(false);
      await expect(
        repo.decide(swap, id, 'APPROVED', 'x'.repeat(501)),
      ).rejects.toThrow();
      expect(await pending()).toBe(swap);
      expect((await repo.mine(id))[0].id).toBe(a.id);
      const results = await Promise.all([
        repo.decide(swap, id, 'CANCELLED'),
        repo.decide(swap, id, 'APPROVED', 'ok'),
      ]);
      expect(results.filter(Boolean)).toHaveLength(1);
      if (results[0]) {
        expect(await submit('c', a.id!)).toBe(true);
        expect(await repo.decide(await pending(), id, 'APPROVED', 'ok')).toBe(
          true,
        );
      }
      const current = await repo.mine(id);
      expect(current).toHaveLength(1);
      expect(current[0].id).not.toBe(a.id);
      expect(await register('a')).toMatchObject({ id: null });
      expect(await submit('e', current[0].id)).toBe(true);
      await repo.change(current[0].id, id, {
        action: 'DEVICE_TRUST_UPDATED',
        data: { trustStatus: 'BLOCKED' },
      });
      expect(await repo.decide(await pending(), id, 'APPROVED', 'ok')).toBe(
        false,
      );
      expect(
        await repo.decide(await pending(), id, 'REJECTED', 'blocked'),
      ).toBe(true);
      expect(await register(current[0].deviceId, other.id)).toMatchObject({
        trustStatus: 'BLOCKED',
      });
    } finally {
      await db.auditLog.deleteMany({
        where: { actorId: { in: [id, other.id] } },
      });
      await db.user.deleteMany({ where: { unitId: unit.id } });
      await db.unit.delete({ where: { id: unit.id } });
      await db.$disconnect();
    }
  },
);
