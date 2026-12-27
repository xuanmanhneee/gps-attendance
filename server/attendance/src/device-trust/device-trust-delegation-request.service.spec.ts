import { DeviceTrustDelegationRequestService } from './device-trust-delegation-request.service';

describe('DeviceTrustDelegationRequestService', () => {
  const request = {
    id: 21,
    sectionId: 14,
    pendingSectionId: 14,
    requesterUserId: 8,
    status: 'PENDING',
    requestNote: 'Cần hỗ trợ duyệt thiết bị',
    reviewerUserId: null,
    reviewerNote: null,
    reviewedAt: null,
    createdAt: new Date('2026-12-25T10:00:00.000Z'),
    updatedAt: new Date('2026-12-25T10:00:00.000Z'),
  };

  it('creates an audited request for an assigned lecturer', async () => {
    const create = jest.fn().mockResolvedValue(request);
    const auditCreate = jest.fn().mockResolvedValue({});
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({
          id: 14,
          code: 'CT1101-A1',
          allowOrganizerDeviceTrust: false,
        }),
      },
      deviceTrustDelegationRequest: {
        findFirst: jest.fn().mockResolvedValue(null),
        create,
      },
      auditLog: { create: auditCreate },
      $transaction: jest.fn((callback) =>
        callback({
          deviceTrustDelegationRequest: { create },
          auditLog: { create: auditCreate },
        }),
      ),
    };
    const scopeService = {
      assertCanManageSection: jest.fn().mockResolvedValue(undefined),
    };
    const service = new DeviceTrustDelegationRequestService(
      prisma as never,
      scopeService as never,
    );

    await expect(
      service.submit(
        14,
        { userId: 8, role: 'organizer' } as never,
        'Cần hỗ trợ duyệt thiết bị',
      ),
    ).resolves.toMatchObject({
      id: request.id,
      status: request.status,
      requestNote: request.requestNote,
      createdAt: request.createdAt.toISOString(),
    });

    expect(scopeService.assertCanManageSection).toHaveBeenCalledWith(
      { userId: 8, role: 'organizer' },
      14,
    );
    expect(create).toHaveBeenCalledWith({
      data: {
        sectionId: 14,
        pendingSectionId: 14,
        requesterUserId: 8,
        requestNote: 'Cần hỗ trợ duyệt thiết bị',
      },
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'DEVICE_TRUST_DELEGATION_REQUEST_SUBMITTED',
        entityId: '14',
      }),
    });
  });

  it('enables delegation and audits Admin approval atomically', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const updateSection = jest.fn().mockResolvedValue({});
    const auditCreate = jest.fn().mockResolvedValue({});
    const prisma = {
      deviceTrustDelegationRequest: {
        findUnique: jest.fn().mockResolvedValue({
          ...request,
          section: { id: 14, code: 'CT1101-A1' },
        }),
      },
      $transaction: jest.fn((callback) =>
        callback({
          deviceTrustDelegationRequest: { updateMany },
          courseSection: { update: updateSection },
          auditLog: { create: auditCreate },
        }),
      ),
    };
    const service = new DeviceTrustDelegationRequestService(
      prisma as never,
      {} as never,
    );

    await expect(
      service.review(21, 99, 'approve', 'Đã xác minh phân công'),
    ).resolves.toMatchObject({
      id: 21,
      sectionId: 14,
      status: 'APPROVED',
      allowOrganizerDeviceTrust: true,
    });

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 21, status: 'PENDING' },
      data: expect.objectContaining({
        status: 'APPROVED',
        pendingSectionId: null,
        reviewerUserId: 99,
      }),
    });
    expect(updateSection).toHaveBeenCalledWith({
      where: { id: 14 },
      data: { allowOrganizerDeviceTrust: true },
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'DEVICE_TRUST_DELEGATION_REQUEST_APPROVED',
        actorUserId: 99,
      }),
    });
  });
});
