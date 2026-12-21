import { ForbiddenException } from '@nestjs/common';
import { ScopeService } from './scope.service';

describe('ScopeService device trust scope', () => {
  const organizer = {
    userId: 7,
    username: 'lecturer',
    role: 'organizer' as const,
  };

  it('recognizes co-lecturer assignment when checking section scope', async () => {
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({
          lecturerId: 8,
          lecturers: [{ userId: organizer.userId }],
        }),
      },
    };
    const service = new ScopeService(prisma as never);

    await expect(
      service.assertCanManageSection(organizer, 21),
    ).resolves.toBeUndefined();
  });

  it('rejects an organizer who is not assigned to the section', async () => {
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({
          id: 21,
          termId: 4,
          lecturerId: 8,
          lecturers: [],
          allowOrganizerDeviceTrust: true,
        }),
      },
    };
    const service = new ScopeService(prisma as never);

    await expect(
      service.assertCanManageSectionDeviceTrust(organizer, 21),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows an assigned co-lecturer to manage delegated device trust', async () => {
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({
          id: 21,
          termId: 4,
          lecturerId: 8,
          lecturers: [{ userId: organizer.userId }],
          allowOrganizerDeviceTrust: true,
        }),
      },
    };
    const service = new ScopeService(prisma as never);

    await expect(
      service.assertCanManageSectionDeviceTrust(organizer, 21),
    ).resolves.toEqual({ id: 21, termId: 4 });
  });

  it('rejects organizer device actions until the section is delegated', async () => {
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({
          id: 21,
          termId: 4,
          lecturerId: organizer.userId,
          lecturers: [],
          allowOrganizerDeviceTrust: false,
        }),
      },
    };
    const service = new ScopeService(prisma as never);

    await expect(
      service.assertCanManageSectionDeviceTrust(organizer, 21),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'DEVICE_TRUST_ORGANIZER_DELEGATION_DISABLED',
      }),
    });
  });
});
