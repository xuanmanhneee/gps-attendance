import { BadRequestException, ConflictException } from '@nestjs/common';
import { DeviceTrustStatus } from '@prisma/client';
import { DeviceTrustService } from './device-trust.service';

describe('DeviceTrustService device bindings', () => {
  const activeDevice = {
    id: 101,
    userId: 12,
    deviceId: 'old-device',
    isActive: true,
    platform: 'android',
    model: 'Pixel',
    trustStatus: DeviceTrustStatus.TRUSTED,
    trustedPermanentlyAt: null,
    blockedAt: null,
    firstSeenAt: new Date('2026-01-01T00:00:00.000Z'),
    lastSeenAt: new Date('2026-01-02T00:00:00.000Z'),
    user: { id: 12, code: 'S001', fullname: 'Student' },
  };

  it('reports an admin-approved device as permanently trusted', async () => {
    const trustedAt = new Date('2026-01-03T00:00:00.000Z');
    const prisma = {
      registeredDevice: {
        findFirst: jest.fn().mockResolvedValue({
          ...activeDevice,
          trustedPermanentlyAt: trustedAt,
          trustedExceptionSessionId: null,
          trustedExceptionExpiresAt: null,
          trustedExceptionReason: null,
          trustedExceptionUsedAt: null,
        }),
      },
    };
    const service = new DeviceTrustService(prisma as never, {} as never);

    await expect(service.getMyDevice(12)).resolves.toMatchObject({
      trustStatus: DeviceTrustStatus.TRUSTED,
    });
  });

  it('permanently approves an unverified active device and audits the change', async () => {
    const unverifiedDevice = {
      ...activeDevice,
      trustStatus: DeviceTrustStatus.UNVERIFIED,
    };
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const auditCreate = jest.fn().mockResolvedValue({});
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(unverifiedDevice),
      },
      $transaction: jest.fn((callback) =>
        callback({
          registeredDevice: { updateMany },
          auditLog: { create: auditCreate },
        }),
      ),
    };
    const redis = { del: jest.fn().mockResolvedValue(1), set: jest.fn() };
    const service = new DeviceTrustService(prisma as never, redis as never);

    await expect(service.approvePermanently(101, 3)).resolves.toMatchObject({
      id: 101,
      deviceId: 'old-device',
      trustStatus: DeviceTrustStatus.TRUSTED,
    });

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 101,
        isActive: true,
        trustStatus: DeviceTrustStatus.UNVERIFIED,
      },
      data: expect.objectContaining({
        trustStatus: DeviceTrustStatus.TRUSTED,
        trustedPermanentlyAt: expect.any(Date),
        trustedExceptionSessionId: null,
      }),
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: 3,
        action: 'DEVICE_TRUST_PERMANENTLY_APPROVED',
        metadata: expect.objectContaining({
          before: DeviceTrustStatus.UNVERIFIED,
          after: DeviceTrustStatus.TRUSTED,
        }),
      }),
    });
    expect(redis.set).toHaveBeenCalledWith(
      'attendance:device-trust:12:old-device',
      DeviceTrustStatus.TRUSTED,
      { ttlSec: 7200 },
    );
  });

  it('does not permanently approve a device that is no longer unverified', async () => {
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(activeDevice),
      },
      $transaction: jest.fn(),
    };
    const service = new DeviceTrustService(
      prisma as never,
      { del: jest.fn(), set: jest.fn() } as never,
    );

    await expect(service.approvePermanently(101, 3)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires an organizer note before blocking a scoped student device', async () => {
    const scopeService = {
      assertCanManageSectionDeviceTrust: jest
        .fn()
        .mockResolvedValue({ id: 8, termId: 3 }),
      assertDeviceInSection: jest.fn().mockResolvedValue({ userId: 12 }),
    };
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(activeDevice),
      },
    };
    const service = new DeviceTrustService(
      prisma as never,
      {} as never,
      scopeService as never,
    );

    await expect(
      service.updateTrust(
        101,
        99,
        { trustStatus: DeviceTrustStatus.BLOCKED, note: '  ' },
        'organizer',
        8,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(scopeService.assertDeviceInSection).toHaveBeenCalledWith(8, 101);
  });

  it('blocks organizer replacements after the two-change semester limit', async () => {
    const scopeService = {
      assertCanManageSectionDeviceTrust: jest
        .fn()
        .mockResolvedValue({ id: 8, termId: 3 }),
      assertDeviceInSection: jest.fn().mockResolvedValue({ userId: 12 }),
    };
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(activeDevice),
      },
      academicTerm: {
        findUnique: jest.fn().mockResolvedValue({
          startDate: new Date('2026-09-01T00:00:00.000Z'),
          endDate: new Date('2027-01-31T00:00:00.000Z'),
        }),
      },
      auditLog: {
        findMany: jest.fn().mockResolvedValue([
          {
            metadata: { targetUserId: 12, actorRole: 'organizer' },
          },
          {
            metadata: { targetUserId: 12, actorRole: 'organizer' },
          },
        ]),
      },
      $transaction: jest.fn(),
    };
    const service = new DeviceTrustService(
      prisma as never,
      {} as never,
      scopeService as never,
    );

    await expect(
      service.replaceDevice(
        101,
        99,
        { newDeviceId: 'new-device', note: 'Student replacement request' },
        'organizer',
        8,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'DEVICE_TRUST_SEMESTER_CHANGE_LIMIT_REACHED',
      }),
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('unblocks an active device as unverified and refreshes the trust cache', async () => {
    const blockedDevice = {
      ...activeDevice,
      trustStatus: DeviceTrustStatus.BLOCKED,
      blockedAt: new Date('2026-01-03T00:00:00.000Z'),
    };
    const update = jest.fn().mockResolvedValue({
      ...blockedDevice,
      trustStatus: DeviceTrustStatus.UNVERIFIED,
      blockedAt: null,
    });
    const auditCreate = jest.fn().mockResolvedValue({});
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(blockedDevice),
      },
      $transaction: jest.fn((callback) =>
        callback({
          registeredDevice: { update },
          auditLog: { create: auditCreate },
        }),
      ),
    };
    const redis = { del: jest.fn().mockResolvedValue(1), set: jest.fn() };
    const service = new DeviceTrustService(prisma as never, redis as never);

    await expect(
      service.updateTrust(101, 3, {
        trustStatus: DeviceTrustStatus.UNVERIFIED,
        note: 'Unblocked for re-verification',
      }),
    ).resolves.toMatchObject({
      trustStatus: DeviceTrustStatus.UNVERIFIED,
      blockedAt: null,
    });

    expect(update).toHaveBeenCalledWith({
      where: { id: 101 },
      data: {
        trustStatus: DeviceTrustStatus.UNVERIFIED,
        blockedAt: null,
        trustedPermanentlyAt: null,
        trustedExceptionSessionId: null,
        trustedExceptionExpiresAt: null,
        trustedExceptionReason: null,
        trustedExceptionUsedAt: null,
      },
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'DEVICE_TRUST_UPDATED',
        metadata: expect.objectContaining({
          before: DeviceTrustStatus.BLOCKED,
          after: DeviceTrustStatus.UNVERIFIED,
          reason: 'Unblocked for re-verification',
        }),
      }),
    });
    expect(redis.set).toHaveBeenCalledWith(
      'attendance:device-trust:12:old-device',
      DeviceTrustStatus.UNVERIFIED,
      { ttlSec: 7200 },
    );
  });

  it('grants a reasoned exception only for an open session and audits it transactionally', async () => {
    const now = new Date();
    const exceptionSession = {
      id: 8,
      openAt: new Date(now.getTime() - 60_000),
      closeAt: new Date(now.getTime() + 300_000),
      createdBy: 3,
      status: 'open',
    };
    const updatedDevice = {
      ...activeDevice,
      trustStatus: DeviceTrustStatus.TRUSTED,
      trustedExceptionSessionId: exceptionSession.id,
      trustedExceptionExpiresAt: exceptionSession.closeAt,
      trustedExceptionReason: 'Provider unavailable',
      trustedExceptionUsedAt: null,
    };
    const update = jest.fn().mockResolvedValue(updatedDevice);
    const auditCreate = jest.fn().mockResolvedValue({});
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(activeDevice),
      },
      attendanceSession: {
        findUnique: jest.fn().mockResolvedValue(exceptionSession),
      },
      $transaction: jest.fn((callback) =>
        callback({
          registeredDevice: { update },
          auditLog: { create: auditCreate },
        }),
      ),
    };
    const redis = { del: jest.fn().mockResolvedValue(1), set: jest.fn() };
    const service = new DeviceTrustService(prisma as never, redis as never);

    await expect(
      service.updateTrust(
        101,
        3,
        {
          trustStatus: DeviceTrustStatus.TRUSTED,
          note: 'Provider unavailable',
          sessionId: exceptionSession.id,
        },
        'organizer',
      ),
    ).resolves.toMatchObject({
      trustStatus: DeviceTrustStatus.TRUSTED,
      trustedExceptionSessionId: exceptionSession.id,
      trustedExceptionUsedAt: null,
    });

    expect(update).toHaveBeenCalledWith({
      where: { id: 101 },
      data: expect.objectContaining({
        trustStatus: DeviceTrustStatus.TRUSTED,
        trustedExceptionSessionId: exceptionSession.id,
        trustedExceptionExpiresAt: exceptionSession.closeAt,
        trustedExceptionReason: 'Provider unavailable',
        trustedExceptionUsedAt: null,
        trustedPermanentlyAt: null,
      }),
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'DEVICE_TRUST_UPDATED',
        metadata: expect.objectContaining({
          sessionId: exceptionSession.id,
          reason: 'Provider unavailable',
          maxUses: 1,
        }),
      }),
    });
  });

  it('rejects organizer exceptions for another organizer session', async () => {
    const now = new Date();
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(activeDevice),
      },
      attendanceSession: {
        findUnique: jest.fn().mockResolvedValue({
          id: 8,
          openAt: new Date(now.getTime() - 60_000),
          closeAt: new Date(now.getTime() + 300_000),
          createdBy: 99,
          status: 'open',
        }),
      },
      $transaction: jest.fn(),
    };
    const service = new DeviceTrustService(
      prisma as never,
      { del: jest.fn(), set: jest.fn() } as never,
    );

    await expect(
      service.updateTrust(
        101,
        3,
        {
          trustStatus: DeviceTrustStatus.TRUSTED,
          note: 'Provider unavailable',
          sessionId: 8,
        },
        'organizer',
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not complete a trust change when its audit write fails', async () => {
    const update = jest.fn().mockResolvedValue({
      ...activeDevice,
      trustStatus: DeviceTrustStatus.BLOCKED,
    });
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(activeDevice),
      },
      $transaction: jest.fn((callback) =>
        callback({
          registeredDevice: { update },
          auditLog: {
            create: jest.fn().mockRejectedValue(new Error('audit unavailable')),
          },
        }),
      ),
    };
    const redis = { del: jest.fn().mockResolvedValue(1), set: jest.fn() };
    const service = new DeviceTrustService(prisma as never, redis as never);

    await expect(
      service.updateTrust(101, 3, {
        trustStatus: DeviceTrustStatus.BLOCKED,
      }),
    ).rejects.toThrow('audit unavailable');
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('keeps the old device as inactive history when an admin replaces it', async () => {
    const registeredDevice = {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ ...activeDevice, isActive: false }),
      create: jest.fn().mockResolvedValue({
        ...activeDevice,
        id: 202,
        deviceId: 'new-device',
        isActive: true,
        trustStatus: DeviceTrustStatus.UNVERIFIED,
      }),
    };
    const transaction = {
      registeredDevice,
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(activeDevice),
      },
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const redis = { del: jest.fn().mockResolvedValue(1), set: jest.fn() };
    const service = new DeviceTrustService(prisma as never, redis as never);

    await expect(
      service.replaceDevice(101, 3, {
        newDeviceId: 'new-device',
        newModel: 'iPhone',
        newPlatform: 'ios',
      }),
    ).resolves.toMatchObject({
      id: 202,
      deviceId: 'new-device',
      isActive: true,
      trustStatus: DeviceTrustStatus.UNVERIFIED,
    });

    expect(registeredDevice.update).toHaveBeenCalledWith({
      where: { id: 101 },
      data: expect.objectContaining({
        isActive: false,
        trustStatus: DeviceTrustStatus.BLOCKED,
      }),
    });
    expect(registeredDevice.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 12,
        deviceId: 'new-device',
        isActive: true,
        trustStatus: DeviceTrustStatus.UNVERIFIED,
      }),
    });
  });

  it('resets a session-scoped trust exception when device metadata changes', async () => {
    const updatedDevice = { ...activeDevice, model: 'Pixel 9' };
    const update = jest.fn().mockResolvedValue(updatedDevice);
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(activeDevice),
      },
      $transaction: jest.fn((callback) =>
        callback({
          registeredDevice: { update },
          auditLog: { create: jest.fn().mockResolvedValue({}) },
        }),
      ),
    };
    const redis = { del: jest.fn().mockResolvedValue(1), set: jest.fn() };
    const service = new DeviceTrustService(prisma as never, redis as never);

    await service.replaceDevice(101, 3, { newModel: 'Pixel 9' });

    expect(update).toHaveBeenCalledWith({
      where: { id: 101 },
      data: expect.objectContaining({
        model: 'Pixel 9',
        trustStatus: DeviceTrustStatus.UNVERIFIED,
        trustedExceptionSessionId: null,
        trustedExceptionExpiresAt: null,
        trustedExceptionReason: null,
        trustedExceptionUsedAt: null,
        trustedPermanentlyAt: null,
      }),
    });
  });

  it('does not replace a device with one actively assigned to another account', async () => {
    const registeredDevice = {
      findUnique: jest.fn().mockResolvedValue(activeDevice),
      findFirst: jest
        .fn()
        .mockResolvedValue({ id: 303, userId: 99, deviceId: 'owned-device' }),
      update: jest.fn(),
      create: jest.fn(),
    };
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(activeDevice),
      },
      $transaction: jest.fn((callback) =>
        callback({
          registeredDevice,
          auditLog: { create: jest.fn() },
        }),
      ),
    };
    const redis = { del: jest.fn().mockResolvedValue(1), set: jest.fn() };
    const service = new DeviceTrustService(prisma as never, redis as never);

    await expect(
      service.replaceDevice(101, 3, { newDeviceId: 'owned-device' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(registeredDevice.update).not.toHaveBeenCalled();
    expect(registeredDevice.create).not.toHaveBeenCalled();
  });

  it('resets the binding without deleting the registered-device history', async () => {
    const registeredDevice = {
      update: jest.fn().mockResolvedValue({ ...activeDevice, isActive: false }),
    };
    const auditLog = { create: jest.fn().mockResolvedValue({}) };
    const prisma = {
      registeredDevice: {
        findUnique: jest.fn().mockResolvedValue(activeDevice),
      },
      $transaction: jest.fn((callback) =>
        callback({ registeredDevice, auditLog }),
      ),
    };
    const redis = { del: jest.fn().mockResolvedValue(1), set: jest.fn() };
    const service = new DeviceTrustService(prisma as never, redis as never);

    await service.resetDevice(101, 3, 'approved reset');

    expect(registeredDevice.update).toHaveBeenCalledWith({
      where: { id: 101 },
      data: expect.objectContaining({
        isActive: false,
        trustStatus: DeviceTrustStatus.BLOCKED,
      }),
    });
    expect(redis.set).toHaveBeenCalledWith(
      'attendance:device-binding:12',
      'NONE',
      { ttlSec: 7200 },
    );
  });
});
