import { ConflictException } from '@nestjs/common';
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
    blockedAt: null,
    firstSeenAt: new Date('2026-01-01T00:00:00.000Z'),
    lastSeenAt: new Date('2026-01-02T00:00:00.000Z'),
    user: { id: 12, code: 'S001', fullname: 'Student' },
  };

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
      registeredDevice: { findUnique: jest.fn().mockResolvedValue(blockedDevice) },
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
      },
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'DEVICE_TRUST_UPDATED',
        metadata: expect.objectContaining({
          before: DeviceTrustStatus.BLOCKED,
          after: DeviceTrustStatus.UNVERIFIED,
          note: 'Unblocked for re-verification',
        }),
      }),
    });
    expect(redis.set).toHaveBeenCalledWith(
      'attendance:device-trust:12:old-device',
      DeviceTrustStatus.UNVERIFIED,
      { ttlSec: 7200 },
    );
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
      registeredDevice: { findUnique: jest.fn().mockResolvedValue(activeDevice) },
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

  it('preserves trust when an admin only updates metadata for the same device', async () => {
    const updatedDevice = { ...activeDevice, model: 'Pixel 9' };
    const update = jest.fn().mockResolvedValue(updatedDevice);
    const prisma = {
      registeredDevice: { findUnique: jest.fn().mockResolvedValue(activeDevice) },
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
        trustStatus: DeviceTrustStatus.TRUSTED,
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
      registeredDevice: { findUnique: jest.fn().mockResolvedValue(activeDevice) },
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
      registeredDevice: { findUnique: jest.fn().mockResolvedValue(activeDevice) },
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
