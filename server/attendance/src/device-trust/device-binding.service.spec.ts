import { DeviceBindingService } from './device-binding.service';

describe('DeviceBindingService', () => {
  const registeredDevice = {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    create: jest.fn<Promise<unknown>, [Record<string, unknown>]>(),
  };
  const deviceBindingRequest = { findUnique: jest.fn() };
  const prisma = {
    $transaction: jest.fn(),
    registeredDevice,
    deviceBindingRequest,
  };
  const redis = { set: jest.fn() };
  const service = new DeviceBindingService(prisma as never, redis as never);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(
      (callback: (transaction: typeof prisma) => unknown) =>
        callback({ registeredDevice, deviceBindingRequest } as never),
    );
    registeredDevice.findFirst.mockResolvedValue(null);
    registeredDevice.findUnique.mockResolvedValue(null);
    registeredDevice.create.mockResolvedValue({ trustStatus: 'UNVERIFIED' });
    registeredDevice.update.mockResolvedValue({ trustStatus: 'UNVERIFIED' });
    deviceBindingRequest.findUnique.mockResolvedValue(null);
    redis.set.mockResolvedValue('OK');
  });

  it('creates an active unverified binding for a student’s first device', async () => {
    await expect(
      service.ensureBinding({
        userId: 12,
        deviceId: 'device-12',
        platform: 'android',
        model: 'Pixel',
        cachedBindingDeviceId: 'NONE',
      }),
    ).resolves.toMatchObject({
      allowed: true,
      trustStatus: 'UNVERIFIED',
      databaseRead: true,
    });

    expect(registeredDevice.create.mock.calls[0]?.[0]).toMatchObject({
      data: {
        userId: 12,
        deviceId: 'device-12',
        isActive: true,
        trustStatus: 'UNVERIFIED',
      },
      select: { trustStatus: true },
    });
    expect(redis.set).toHaveBeenCalledWith(
      'attendance:device-binding:12',
      'device-12',
      { ttlSec: 7200 },
    );
  });

  it('rejects a device already actively assigned to another account', async () => {
    registeredDevice.findFirst
      .mockResolvedValueOnce({ id: 44, userId: 99, deviceId: 'device-12' })
      .mockResolvedValueOnce(null);

    await expect(
      service.ensureBinding({
        userId: 12,
        deviceId: 'device-12',
        platform: 'android',
        model: 'Pixel',
        cachedBindingDeviceId: 'NONE',
      }),
    ).resolves.toMatchObject({
      allowed: false,
      reason: 'DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT',
      databaseRead: true,
    });

    expect(registeredDevice.create).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('does not auto-bind a device while the account has a pending binding request', async () => {
    deviceBindingRequest.findUnique.mockResolvedValue({ id: 8 });

    await expect(
      service.ensureBinding({
        userId: 12,
        deviceId: 'device-12',
        platform: 'android',
        model: 'Pixel',
        cachedBindingDeviceId: 'NONE',
      }),
    ).resolves.toMatchObject({
      allowed: false,
      reason: 'ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN',
      databaseRead: true,
    });

    expect(registeredDevice.create).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('rejects a different device from the warmed account binding without a database read', async () => {
    await expect(
      service.ensureBinding({
        userId: 12,
        deviceId: 'new-device',
        platform: 'ios',
        model: 'iPhone',
        cachedBindingDeviceId: 'current-device',
        cachedTrustStatus: 'TRUSTED',
      }),
    ).resolves.toEqual({
      allowed: false,
      reason: 'ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN',
      databaseRead: false,
    });

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('uses the warmed binding and trust status for the current device', async () => {
    await expect(
      service.ensureBinding({
        userId: 12,
        deviceId: 'current-device',
        platform: 'android',
        model: 'Pixel',
        cachedBindingDeviceId: 'current-device',
        cachedTrustStatus: 'TRUSTED',
      }),
    ).resolves.toEqual({
      allowed: true,
      trustStatus: 'TRUSTED',
      databaseRead: false,
    });

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
