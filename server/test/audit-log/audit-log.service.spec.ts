import { PrismaAuditLogRepository } from '../../src/audit-log/infra/prisma-audit-log.repository';
import { AuditLogService } from '../../src/audit-log/audit-log.service';

describe('AuditLogService', () => {
  it('cắt reason về tối đa 500 ký tự trước khi append', async () => {
    const repository = {
      list: jest.fn(),
      create: jest.fn().mockResolvedValue(undefined),
      find: jest.fn().mockResolvedValue([]),
    };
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

it('ghi cả kết quả và quyền trong một lệnh, giữ liên kết cờ rủi ro khi có', async () => {
  const auditLog = { create: jest.fn(), createMany: jest.fn() };
  const service = new AuditLogService(
    new PrismaAuditLogRepository({ auditLog } as never),
  );
  const result = {
    actorId: 1,
    entityType: 'AttendanceSession',
    entityId: '2',
    action: 'CHECK_IN_VALID',
    flags: [],
  };
  const access = {
    actorId: 1,
    entityType: 'PERMISSION',
    entityId: '2',
    action: 'attendance.checkin',
    metadata: { sourceId: 1, status: 201 },
  };
  await service.record(result, access);
  expect(auditLog.createMany).toHaveBeenCalledWith({
    data: [
      expect.objectContaining({ action: 'CHECK_IN_VALID' }),
      expect.objectContaining(access),
    ],
  });
  expect(auditLog.create).not.toHaveBeenCalled();
  await service.record(
    { ...result, flags: [{ kind: 'DEVICE_SHARED', userId: 1, sessionId: 2 }] },
    access,
  );
  expect(
    auditLog.create.mock.calls[0][0].data.riskFlags.createMany.data[0],
  ).toMatchObject({ kind: 'DEVICE_SHARED', points: expect.any(Number) });
  expect(auditLog.create.mock.calls[1][0].data).toMatchObject(access);
});
