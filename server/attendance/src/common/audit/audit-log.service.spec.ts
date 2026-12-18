import { AuditLogService } from './audit-log.service';
import { PrismaTransactionContext } from '../unit-of-work/prisma-transaction-context';

describe('AuditLogService', () => {
  it('propagates database failures so a security operation can fail closed', async () => {
    const failure = new Error('audit database unavailable');
    const prisma = {
      auditLog: { create: jest.fn().mockRejectedValue(failure) },
    };
    const service = new AuditLogService(prisma as never);

    await expect(
      service.record({
        entityType: 'auth',
        entityId: '1',
        action: 'USER_LOGIN',
      }),
    ).rejects.toBe(failure);
  });

  it('writes through the active transaction when one is provided', async () => {
    const create = jest.fn().mockResolvedValue({});
    const transaction = { auditLog: { create } };
    const service = new AuditLogService({} as never);

    await service.record(
      {
        entityType: 'auth',
        entityId: '1',
        action: 'USER_LOGOUT',
      },
      new PrismaTransactionContext(transaction as never),
    );

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: 'auth',
        entityId: '1',
        action: 'USER_LOGOUT',
      }),
    });
  });
});
