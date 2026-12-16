import { PrismaAttendanceRecordRepository } from '../../../src/records/infra/redis/prisma-attendance-record.repository';

jest.mock('../../../src/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

it('flush 10.000 người bằng một lệnh ghi và không ghi khi phiên đã hủy', async () => {
  const roster = Array.from({ length: 10_000 }, (_, i) => i + 1);
  const tx = {
    attendanceRecord: {
      count: jest.fn().mockResolvedValue(roster.length),
      findMany: jest
        .fn()
        .mockResolvedValue(roster.map((userId) => ({ userId }))),
    },
    attendanceSession: { update: jest.fn() },
    $queryRaw: jest.fn().mockResolvedValue([{ status: 'closed', roster }]),
    $executeRaw: jest.fn().mockResolvedValue(10_000),
  };
  const repo = new PrismaAttendanceRecordRepository({
    $transaction: (work: (client: typeof tx) => Promise<string>) => work(tx),
  } as never);
  const records = Array.from({ length: 10_000 }, (_, index) => ({
    sessionId: 1,
    userId: index + 1,
    status: 'absent' as const,
    checkedInAt: null,
    latitude: null,
    longitude: null,
    accuracy: null,
    updateBy: null,
    updatedAt: new Date(),
  }));

  await expect(repo.bulkUpsert(records, 1)).resolves.toBe('persisted');
  expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  const [, sessionId, payload] = tx.$executeRaw.mock.calls[0];
  expect(sessionId).toBe(1);
  expect(JSON.parse(payload)).toHaveLength(records.length);

  await expect(repo.bulkUpsert([], 1)).rejects.toThrow('buffer');
  await expect(repo.bulkUpsert(records.slice(1), 1)).rejects.toThrow('buffer');
  tx.$queryRaw.mockResolvedValueOnce([{ roster: null }]);
  await expect(repo.bulkUpsert([], 1)).rejects.toThrow('thiếu roster');
  tx.$queryRaw.mockResolvedValueOnce([{ roster: [] }]);
  tx.attendanceRecord.count.mockResolvedValueOnce(0);
  await expect(repo.bulkUpsert([], 1)).resolves.toBe('persisted');
  tx.$queryRaw.mockResolvedValueOnce([{ roster, flushed: true }]);
  await expect(repo.bulkUpsert([], 1)).resolves.toBe('persisted');
  tx.$queryRaw.mockResolvedValueOnce([{ roster, flushed: true }]);
  tx.attendanceRecord.findMany.mockResolvedValueOnce(
    roster.map((userId) => ({ userId: userId + 1 })),
  );
  await expect(repo.bulkUpsert([], 1)).rejects.toThrow('DB');
  tx.$queryRaw.mockResolvedValueOnce([{ status: 'cancelled' }]);
  await expect(repo.bulkUpsert(records, 1)).resolves.toBe('cancelled');
  expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
});
