import { authenticated } from '../security/actor';
import { ILoggerFactory } from '../../src/common/logging/logger.factory';
import { IRecordBuffer } from '../../src/records/record.buffer';
import { AttendanceRecord } from '../../src/records/record.model';
import { IRecordRepository } from '../../src/records/record.repository';
import { RecordsService } from '../../src/records/records.service';
import { InMemoryRecordStore } from '../../src/records/infra/in-memory-record.repository';

describe('RecordsService', () => {
  it('retry init và flush giữ VALID, duyệt và từ chối kể cả khi lỗi sau commit', async () => {
    const buffer = new InMemoryRecordStore();
    const bulkUpsert = jest
      .fn()
      .mockRejectedValueOnce(new Error('DB lỗi'))
      .mockResolvedValue('persisted');
    const service = authenticated(
      new RecordsService(
        {
          bulkUpsert,
          saveRoster: jest.fn(),
        } as unknown as IRecordRepository,
        buffer,
        {
          create: () => ({
            log: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
            debug: jest.fn(),
            verbose: jest.fn(),
          }),
        },
      ),
    );
    const checkedInAt = new Date();
    await service.initializeForSession(1, [10, 11, 12]);
    await service.markPresent(
      {
        sessionId: 1,
        userId: 10,
        checkedInAt,
        latitude: 10,
        longitude: 106,
        accuracy: 5,
        updateBy: 10,
      },
      'device',
      3600,
    );
    await service.resolveReviewRecord(1, 11, 'approve', 99, checkedInAt);
    await service.resolveReviewRecord(1, 12, 'reject', 99, checkedInAt);
    await service.initializeForSession(1, [10, 11, 12]);
    const snapshot = await buffer.findBySession(1);
    expect(snapshot).toMatchObject([
      { userId: 10, status: 'present', checkedInAt, updateBy: 10 },
      { userId: 11, status: 'present', checkedInAt, updateBy: 99 },
      { userId: 12, status: 'absent', checkedInAt: null, updateBy: 99 },
    ]);

    await expect(service.flushSessionToDb(1)).rejects.toThrow('DB lỗi');
    expect(await buffer.findBySession(1)).toEqual(snapshot);
    jest
      .spyOn(buffer, 'completeSessionFlush')
      .mockRejectedValueOnce(new Error('Redis lỗi'));
    await expect(service.flushSessionToDb(1)).rejects.toThrow('Redis lỗi');
    await service.flushSessionToDb(1);
    await service.flushSessionToDb(1);
    expect(bulkUpsert.mock.calls).toEqual([
      [snapshot, 1],
      [snapshot, 1],
      [snapshot, 1],
      [[], 1],
    ]);
    expect(await buffer.findBySession(1)).toEqual([]);
  });

  it('không nhận check-in mới sau khi session bắt đầu flush', async () => {
    let bufferedRecord: AttendanceRecord | null = {
      sessionId: 1,
      userId: 10,
      status: 'absent',
      checkedInAt: null,
      latitude: null,
      longitude: null,
      accuracy: null,
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      updateBy: null,
    };
    let persistedRecord: AttendanceRecord | null = null;
    let sessionIsFlushing = false;

    let signalBulkUpsertStarted!: () => void;
    const bulkUpsertStarted = new Promise<void>((resolve) => {
      signalBulkUpsertStarted = resolve;
    });
    let allowBulkUpsert!: () => void;
    const bulkUpsertAllowed = new Promise<void>((resolve) => {
      allowBulkUpsert = resolve;
    });

    const buffer: IRecordBuffer = {
      correct: jest.fn(),
      getRecord: jest.fn(async () => bufferedRecord),
      findByUser: jest.fn(async () =>
        bufferedRecord ? [{ ...bufferedRecord }] : [],
      ),
      findBySession: jest.fn(async () =>
        bufferedRecord ? [{ ...bufferedRecord }] : [],
      ),
      upsertRecord: jest.fn(),
      insertRecordsIfAbsent: jest.fn(),
      resolveReviewRecord: jest.fn(),
      tryMarkPresentAndClaimDevice: jest.fn(async (input) => {
        if (sessionIsFlushing) return 'session-flushing';
        if (!bufferedRecord) return 'record-missing';

        bufferedRecord = {
          ...bufferedRecord,
          ...input,
          status: 'present',
          updatedAt: input.checkedInAt,
        };
        return 'present';
      }),
      beginSessionFlush: jest.fn(async () => {
        sessionIsFlushing = true;
        return bufferedRecord ? [{ ...bufferedRecord }] : [];
      }),
      completeSessionFlush: jest.fn(async () => {
        bufferedRecord = null;
        sessionIsFlushing = false;
      }),
      clearSession: jest.fn(async () => {
        bufferedRecord = null;
      }),
    };
    const repository: IRecordRepository = {
      correct: jest.fn(),
      getRecord: jest.fn(async () => persistedRecord),
      findByUser: jest.fn(async () =>
        persistedRecord ? [{ ...persistedRecord }] : [],
      ),
      findBySession: jest.fn(async () =>
        persistedRecord ? [{ ...persistedRecord }] : [],
      ),
      saveReviews: jest.fn(),
      saveRoster: jest.fn(),
      bulkUpsert: jest.fn(async (records) => {
        signalBulkUpsertStarted();
        await bulkUpsertAllowed;
        persistedRecord = { ...records[0] };
        return 'persisted' as const;
      }),
    };
    const loggerFactory: ILoggerFactory = {
      create: jest.fn(() => ({
        log: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
        debug: jest.fn(),
        verbose: jest.fn(),
      })),
    };
    const service = authenticated(
      new RecordsService(repository, buffer, loggerFactory),
    );

    const flush = service.flushSessionToDb(1);
    await bulkUpsertStarted;

    expect(buffer.completeSessionFlush).not.toHaveBeenCalled();

    const markResult = await service.markPresent(
      {
        sessionId: 1,
        userId: 10,
        checkedInAt: new Date('2026-01-01T00:00:01.000Z'),
        latitude: 10,
        longitude: 106,
        accuracy: 5,
        updateBy: 10,
      },
      'device-10',
      3600,
    );

    allowBulkUpsert();
    await flush;

    expect(markResult).toBe('session-flushing');
    expect(bufferedRecord).toBeNull();
    expect(persistedRecord).toMatchObject({
      sessionId: 1,
      userId: 10,
      status: 'absent',
    });
  });

  it('giữ nguyên buffer và khoá flush khi lưu DB thất bại để job có thể retry', async () => {
    const record: AttendanceRecord = {
      sessionId: 1,
      userId: 10,
      status: 'absent',
      checkedInAt: null,
      latitude: null,
      longitude: null,
      accuracy: null,
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      updateBy: null,
    };
    const repository = {
      saveReviews: jest.fn(),
      saveRoster: jest.fn(),
      bulkUpsert: jest
        .fn()
        .mockRejectedValue(new Error('database unavailable')),
    } as unknown as IRecordRepository;
    const buffer = {
      beginSessionFlush: jest.fn().mockResolvedValue([record]),
      completeSessionFlush: jest.fn(),
    } as unknown as IRecordBuffer;
    const loggerFactory: ILoggerFactory = {
      create: jest.fn(() => ({
        log: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
        debug: jest.fn(),
        verbose: jest.fn(),
      })),
    };
    const service = authenticated(
      new RecordsService(repository, buffer, loggerFactory),
    );

    await expect(service.flushSessionToDb(1)).rejects.toThrow(
      'database unavailable',
    );
    expect(buffer.completeSessionFlush).not.toHaveBeenCalled();
  });

  it('flush chỉ ghi attendance record xuống Postgres', async () => {
    const record: AttendanceRecord = {
      sessionId: 1,
      userId: 10,
      status: 'absent',
      checkedInAt: null,
      latitude: null,
      longitude: null,
      accuracy: null,
      updatedAt: new Date(),
      updateBy: null,
    };
    const repository = {
      saveReviews: jest.fn(),
      saveRoster: jest.fn(),
      bulkUpsert: jest.fn().mockResolvedValue('persisted'),
    } as unknown as IRecordRepository;
    const buffer = {
      beginSessionFlush: jest.fn().mockResolvedValue([record]),
      completeSessionFlush: jest.fn().mockResolvedValue(undefined),
    } as unknown as IRecordBuffer;
    const service = authenticated(
      new RecordsService(repository, buffer, {
        create: () => ({
          log: jest.fn(),
          warn: jest.fn(),
          error: jest.fn(),
          debug: jest.fn(),
          verbose: jest.fn(),
        }),
      }),
    );

    await service.flushSessionToDb(1);

    const persisted = (repository.bulkUpsert as jest.Mock).mock.calls[0][0][0];
    expect(persisted).toMatchObject({ status: 'absent', updateBy: null });
  });
});
