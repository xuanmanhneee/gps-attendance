import { AuditLogService } from './audit-log.service';

describe('AuditLogService', () => {
  it('cuts the reason to a maximum of 500 characters before appending', async () => {
    const repository = { create: jest.fn().mockResolvedValue(undefined) };
    const service = new AuditLogService(repository);

    await service.record({
      entityType: 'AttendanceRecord',
      entityId: '1:2',
      action: 'REVIEW_RESOLVED',
      reason: 'x'.repeat(700),
    });

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'x'.repeat(500) }),
    );
  });
});
