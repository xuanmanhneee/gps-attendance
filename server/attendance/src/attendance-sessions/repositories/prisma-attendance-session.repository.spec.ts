import { PrismaService } from '../../common/database/prisma.service';
import { PrismaAttendanceSessionRepository } from './prisma-attendance-session.repository';

describe('PrismaAttendanceSessionRepository.delete', () => {
  it('deletes webhook deliveries and the session in one transaction', async () => {
    const transaction = {
      webhookDelivery: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      attendanceSession: { delete: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const repository = new PrismaAttendanceSessionRepository(
      prisma as unknown as PrismaService,
    );

    await repository.delete(12);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(transaction.webhookDelivery.deleteMany).toHaveBeenCalledWith({
      where: { sessionId: 12 },
    });
    expect(transaction.attendanceSession.delete).toHaveBeenCalledWith({
      where: { id: 12 },
    });
    expect(
      transaction.webhookDelivery.deleteMany.mock.invocationCallOrder[0],
    ).toBeLessThan(
      transaction.attendanceSession.delete.mock.invocationCallOrder[0],
    );
  });
});
