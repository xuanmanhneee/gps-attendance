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
      trustStatus: DeviceTrustStatus.TRUSTED,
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
