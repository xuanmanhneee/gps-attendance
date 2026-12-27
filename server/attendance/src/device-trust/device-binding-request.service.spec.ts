import { ConflictException } from '@nestjs/common';
import { DeviceBindingRequestService } from './device-binding-request.service';

describe('DeviceBindingRequestService', () => {
  type PrismaCall = Record<string, unknown>;

  const requestedAt = new Date('2026-12-18T10:00:00.000Z');
  const request = {
    id: 7,
    userId: 12,
    deviceId: 'new-device',
    platform: 'android',
    model: 'Pixel',
    reason: 'Đổi điện thoại',
    status: 'PENDING',
    requestedAt,
    reviewedAt: null,
    reviewerUserId: null,
    reviewerNote: null,
    pendingUserId: 12,
    pendingDeviceId: 'new-device',
    requester: { id: 12, code: 'SV12', fullname: 'Student' },
  };
  const deviceBindingRequest = {
    findUnique: jest.fn<Promise<unknown>, [PrismaCall]>(),
    updateMany: jest.fn<Promise<{ count: number }>, [PrismaCall]>(),
  };
  const registeredDevice = {
    findFirst: jest.fn<Promise<unknown>, [PrismaCall]>(),
    findUnique: jest.fn<Promise<unknown>, [PrismaCall]>(),
    create: jest.fn<Promise<PrismaCall>, [PrismaCall]>(),
    update: jest.fn<Promise<PrismaCall>, [PrismaCall]>(),
  };
  const auditLog = {
    create: jest.fn<Promise<unknown>, [PrismaCall]>(),
  };
  const transaction = {
    deviceBindingRequest,
    registeredDevice,
    auditLog,
  };
  const prisma = {
    $transaction: jest.fn(),
    deviceBindingRequest,
    registeredDevice,
  };
  const redis = { del: jest.fn(), set: jest.fn() };
  const service = new DeviceBindingRequestService(
    prisma as never,
    redis as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(
      (callback: (tx: typeof transaction) => unknown) => callback(transaction),
    );
    deviceBindingRequest.findUnique.mockResolvedValue(request);
    deviceBindingRequest.updateMany.mockResolvedValue({ count: 1 });
    registeredDevice.findFirst.mockResolvedValue(null);
    registeredDevice.findUnique.mockResolvedValue(null);
    registeredDevice.create.mockResolvedValue({
      id: 34,
      trustStatus: 'TRUSTED',
    });
    registeredDevice.update.mockResolvedValue({
      id: 34,
      trustStatus: 'TRUSTED',
    });
    auditLog.create.mockResolvedValue({});
    redis.del.mockResolvedValue(1);
    redis.set.mockResolvedValue('OK');
  });

  it('approves by permanently trusting the new device and auditing the decision', async () => {
    await expect(service.approve(7, 99)).resolves.toMatchObject({
      id: 7,
      status: 'APPROVED',
      deviceId: 'new-device',
    });

    expect(registeredDevice.create.mock.calls[0]?.[0]).toMatchObject({
      data: {
        userId: 12,
        deviceId: 'new-device',
        isActive: true,
        trustStatus: 'TRUSTED',
      },
    });
    expect(registeredDevice.create.mock.calls[0]?.[0].data).toHaveProperty(
      'trustedPermanentlyAt',
    );
    expect(deviceBindingRequest.updateMany.mock.calls[0]?.[0]).toMatchObject({
      where: { id: 7, status: 'PENDING' },
      data: {
        status: 'APPROVED',
        reviewerUserId: 99,
        pendingUserId: null,
        pendingDeviceId: null,
      },
    });
    expect(auditLog.create.mock.calls[0]?.[0]).toMatchObject({
      data: {
        action: 'DEVICE_BINDING_REQUEST_APPROVED',
        actorUserId: 99,
      },
    });
    expect(redis.set).toHaveBeenCalledWith(
      'attendance:device-binding:12',
      'new-device',
      { ttlSec: 7200 },
    );
  });

  it('returns an individual failure while preserving successful batch outcomes', async () => {
    const approveSpy = jest
      .spyOn(service, 'approve')
      .mockResolvedValueOnce({
        id: 7,
        deviceId: 'new-device',
        platform: 'android',
        model: 'Pixel',
        reason: 'Đổi điện thoại',
        status: 'APPROVED',
        requestedAt: requestedAt.toISOString(),
        reviewedAt: new Date().toISOString(),
        reviewerNote: null,
      })
      .mockRejectedValueOnce(
        new ConflictException({
          code: 'DEVICE_BINDING_REQUEST_ALREADY_RESOLVED',
          message: 'Yêu cầu này đã được xử lý',
        }),
      );

    await expect(
      service.batchReview(
        14,
        { userId: 99, role: 'admin' } as never,
        [7, 8],
        'approve',
      ),
    ).resolves.toEqual({
      results: [
        { requestId: 7, success: true, status: 'APPROVED' },
        {
          requestId: 8,
          success: false,
          message: 'Yêu cầu này đã được xử lý',
        },
      ],
      succeededCount: 1,
      failedCount: 1,
    });

    expect(approveSpy).toHaveBeenCalledTimes(2);
  });

  it('permanently trusts a device that became active during review', async () => {
    registeredDevice.findFirst
      .mockResolvedValueOnce({ id: 34, userId: 12 })
      .mockResolvedValueOnce({
        id: 34,
        userId: 12,
        deviceId: 'new-device',
        trustStatus: 'TRUSTED',
      });

    await service.approve(7, 99);

    expect(registeredDevice.update.mock.calls[0]?.[0]).toMatchObject({
      where: { id: 34 },
      data: {
        trustStatus: 'TRUSTED',
        trustedExceptionSessionId: null,
      },
    });
    expect(registeredDevice.update.mock.calls[0]?.[0].data).toHaveProperty(
      'trustedPermanentlyAt',
    );
  });

  it('does not approve a device that is still active on another account', async () => {
    registeredDevice.findFirst.mockResolvedValueOnce({
      id: 44,
      userId: 88,
    });

    await expect(service.approve(7, 99)).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(registeredDevice.create).not.toHaveBeenCalled();
    expect(deviceBindingRequest.updateMany).not.toHaveBeenCalled();
    expect(auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects a pending request, clears its pending claims, and audits the note', async () => {
    await expect(
      service.reject(7, 99, 'Thông tin chưa hợp lệ'),
    ).resolves.toMatchObject({
      id: 7,
      status: 'REJECTED',
      reviewerNote: 'Thông tin chưa hợp lệ',
    });

    expect(deviceBindingRequest.updateMany.mock.calls[0]?.[0]).toMatchObject({
      where: { id: 7, status: 'PENDING' },
      data: {
        status: 'REJECTED',
        reviewerUserId: 99,
        pendingUserId: null,
        pendingDeviceId: null,
      },
    });
    expect(auditLog.create.mock.calls[0]?.[0]).toMatchObject({
      data: {
        action: 'DEVICE_BINDING_REQUEST_REJECTED',
        actorUserId: 99,
        metadata: { reviewerNote: 'Thông tin chưa hợp lệ' },
      },
    });
  });
});
