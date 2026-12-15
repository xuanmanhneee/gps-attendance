import { DeviceTrustService } from '../../src/device-trust/device-trust.service';
import { PrismaDeviceTrustRepository } from '../../src/device-trust/repositories/prisma-device-trust.repository';

describe('đăng ký máy chung', () => {
  it('cảnh báo cả hai người cùng phiên mở, không cộng điểm hay tạo trùng', async () => {
    const create = jest.fn();
    const db = {
      registeredDevice: {
        findMany: jest.fn().mockResolvedValue([{ userId: 5 }]),
        findFirst: jest.fn().mockResolvedValue({ id: 1 }),
      },
      attendanceSession: {
        findMany: jest.fn().mockResolvedValue([{ id: 2 }, { id: 3 }]),
      },
      auditLog: {
        create,
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValue({ id: 1 }),
      },
      riskFlag: { findFirst: jest.fn().mockResolvedValue({ id: 1 }) },
    };
    const repo = new PrismaDeviceTrustRepository({
      ...db,
      $transaction: (run: Function) => run(db),
    } as never);
    const service = new DeviceTrustService(repo, {
      bufferedSessionIds: async (uid: number) =>
        uid === 5 ? [1, 2, 4] : [2, 3, 4],
    } as never);
    const fingerprint = 'a'.repeat(64);
    expect(await service.warnSharedLogin(6, fingerprint)).toBe(true);
    await service.warnSharedLogin(6, fingerprint);
    expect(db.registeredDevice.findMany.mock.calls[0][0].where).toMatchObject({
      fingerprint,
      trustStatus: 'TRUSTED',
      userId: { not: 6 },
      resetAt: null,
    });
    expect(db.attendanceSession.findMany.mock.calls[0][0].where).toMatchObject({
      openAt: { lte: expect.any(Date) },
      closeAt: { gt: expect.any(Date) },
      status: { notIn: ['cancelled', 'closed'] },
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data).toMatchObject({
      actorId: 6,
      entityId: '2',
      metadata: { linkedUserId: 5, loginUserId: 6 },
      riskFlags: {
        createMany: {
          skipDuplicates: true,
          data: [
            { userId: 5, points: 0, kind: 'DEVICE_SHARED' },
            { userId: 6, points: 0, kind: 'DEVICE_SHARED' },
          ],
        },
      },
    });
  });
  it('không cảnh báo khi không có phiên hoặc đã gỡ tin cậy', async () => {
    const db = {
      registeredDevice: { findMany: async () => [] },
      attendanceSession: { findMany: async () => [{ id: 1 }] },
      riskFlag: { findFirst: async () => null },
    };
    const repo = new PrismaDeviceTrustRepository({
      ...db,
      $transaction: (run: Function) => run(db),
    } as never);
    const service = new DeviceTrustService(repo, {
      bufferedSessionIds: async (uid: number) => (uid === 1 ? [] : [1]),
    } as never);
    expect(await service.warnSharedLogin(1, 'key')).toBe(false);
    expect(await service.warnSharedLogin(2, 'key')).toBe(false);
  });
});
