// sessions.service.spec.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import {
  AttendanceSessionErrorCode,
  isValidUserFilterCriteria,
} from '@gps-attendance/shared';

import { CheckInService } from '../../src/check-in/check-in.service';
import { SessionsService } from '../../src/sessions/sessions.service';
import { RecordsService } from '../../src/records/records.service';
import { InMemoryAttendanceRecordStore } from '../../src/records/infra/in-memory-attendance-record.repository';
import { CreateAttendanceSessionDto } from '../../src/sessions/dto/create-attendance-session.dto';
import { UpdateAttendanceSessionDto } from '../../src/sessions/dto/update-attendance-session.dto';
import { InMemoryAttendanceSessionRepository } from '../../src/sessions/infra/in-memory/in-memory-attendance-session.repository';
// chỉnh path đúng theo project

jest.mock('@gps-attendance/shared', () => ({
  ...jest.requireActual('@gps-attendance/shared'),
  isValidUserFilterCriteria: jest.fn(() => true),
}));

const NOW = new Date('2026-10-12T08:00:00.000Z');
const OWNER = 1;
const OTHER = 2;
const min = (n: number) => new Date(NOW.getTime() + n * 60_000);

describe('SessionsService', () => {
  let repo: InMemoryAttendanceSessionRepository;
  let service: SessionsService;
  let redis: {
    get: jest.Mock;
    set: jest.Mock;
    del: jest.Mock;
    eval: jest.Mock;
  };
  let scheduler: { schedule: jest.Mock; cancel: jest.Mock; onJob: jest.Mock };
  let jobs: Map<string, Date>;
  let userFilter: { assertTagsOwnedBy: jest.Mock; resolveUserIds: jest.Mock };
  let records: {
    initializeForSession: jest.Mock;
    clearSessionBuffer: jest.Mock;
    flushSessionToDb: jest.Mock;
  };
  let reviews: { clearSession: jest.Mock; updateSessionExpiry: jest.Mock };

  // seed session với trạng thái mong muốn
  const seed = (openAt: Date, closeAt: Date) =>
    repo.create({
      title: 'Buổi 1',
      latitude: 10,
      longitude: 106,
      radius: 100,
      openAt,
      closeAt,
      createdBy: OWNER,
    });

  const patch = (id: number, dto: object, userId = OWNER) =>
    service.update(id, dto as UpdateAttendanceSessionDto, userId);

  // lấy mã lỗi từ exception của Nest
  const codeOf = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (e) {
      return (e as { getResponse: () => { code: string } }).getResponse().code;
    }
    return undefined;
  };

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    jest.mocked(isValidUserFilterCriteria).mockReturnValue(true);

    repo = new InMemoryAttendanceSessionRepository();
    const values = new Map<string, string>();
    redis = {
      get: jest.fn(async (key: string) => values.get(key) ?? null),
      set: jest.fn(async (key: string, value: string) => {
        values.set(key, value);
      }),
      del: jest.fn(async (key: string) => {
        values.delete(key);
      }),
      eval: jest.fn(
        async (
          script: string,
          [criteria, flag]: string[],
          [raw, snapshot]: string[],
        ) => {
          if (!values.has(criteria)) return 0;
          if (script.includes("'initializing'")) {
            if (values.get(criteria) !== raw) return 0;
            const saved = values.get(flag);
            if (saved && saved !== 'initializing') return saved;
            values.set(flag, snapshot);
            return snapshot;
          } else if (script.includes("'DEL'")) {
            values.set(flag, '1');
            values.delete(criteria);
          } else {
            if (values.has(flag)) return 0;
            values.set(criteria, raw);
          }
          return 1;
        },
      ),
    };
    jobs = new Map();
    scheduler = {
      schedule: jest.fn(async (_type, at, _payload, id) => {
        jobs.set(id, at);
      }),
      cancel: jest.fn(async (id) => {
        jobs.delete(id);
      }),
      onJob: jest.fn(),
    };
    userFilter = { assertTagsOwnedBy: jest.fn(), resolveUserIds: jest.fn() };
    records = {
      initializeForSession: jest.fn(),
      flushSessionToDb: jest.fn().mockResolvedValue('persisted'),
      clearSessionBuffer: jest.fn((id) =>
        redis.del(`attendance:session:${id}:roster-initialized`),
      ),
    };
    reviews = {
      clearSession: jest.fn(),
      updateSessionExpiry: jest.fn(),
    };

    service = new SessionsService(
      repo,
      userFilter as never,
      records as never,
      reviews as never,
      redis as never,
      scheduler as never,
      { create: () => ({ warn: jest.fn() }) } as never,
    );
    service.onModuleInit();
  });

  afterEach(() => jest.useRealTimers());

  const runInit = (sessionId: number): Promise<void> =>
    scheduler.onJob.mock.calls[0][1]({ sessionId });

  const runFlush = async (sessionId: number): Promise<void> => {
    const key = `flush:${sessionId}`;
    const scheduled = jobs.get(key);
    await scheduler.onJob.mock.calls.find(
      ([type]) => type === 'attendance:flush',
    )![1]({ sessionId });
    if (jobs.get(key) === scheduled) jobs.delete(key);
  };

  it('chỉ chốt kết quả sau khi tác vụ flush chạy lại thành công', async () => {
    const { id } = await seed(min(-60), min(-30));
    await service.findById(id);
    records.flushSessionToDb.mockRejectedValueOnce(new Error('DB lỗi'));

    await expect(runFlush(id)).rejects.toThrow('DB lỗi');
    expect((await repo.findById(id))?.finalizedAt).toBeNull();

    await runFlush(id);
    expect(records.flushSessionToDb).toHaveBeenCalledWith(id);
    expect((await repo.findById(id))?.finalizedAt).toEqual(NOW);
    expect((await service.findById(id)).finalizedAt).toEqual(NOW);
  });

  it.each(['cancelled', 'review', 'cancelled-after-snapshot'] as const)(
    'F02: job đã claim không flush trong trạng thái %s',
    async (state) => {
      const buffer = new InMemoryAttendanceRecordStore();
      const bulkUpsert = jest.fn().mockResolvedValue('persisted');
      const logger = { create: () => ({ log: jest.fn(), warn: jest.fn() }) };
      const realRecords = new RecordsService(
        { bulkUpsert, saveRoster: jest.fn() } as never,
        buffer,
        logger as never,
      );
      scheduler.onJob.mockClear();
      const sessions = new SessionsService(
        repo,
        userFilter as never,
        realRecords,
        reviews as never,
        redis as never,
        scheduler as never,
        logger as never,
      );
      sessions.onModuleInit();
      const { id } = await seed(min(-60), min(-5));
      await realRecords.initializeForSession(id, [3]);
      await sessions.findById(id);
      if (state !== 'review') {
        if (state === 'cancelled') {
          await repo.update(id, { status: 'cancelled' });
        } else {
          bulkUpsert.mockResolvedValueOnce('cancelled');
        }
        jest.setSystemTime(min(6));
      }
      await runFlush(id);
      expect((await repo.findById(id))?.finalizedAt).toBeNull();
      expect(bulkUpsert).toHaveBeenCalledTimes(
        state === 'cancelled-after-snapshot' ? 1 : 0,
      );
      expect(await buffer.findBySession(id)).toHaveLength(
        state === 'review' ? 1 : 0,
      );
      if (state !== 'review')
        expect(reviews.clearSession).toHaveBeenCalledWith(id);
      if (state === 'review') {
        expect(jobs.get(`flush:${id}`)).toEqual(min(5));
        jest.setSystemTime(min(5));
        await runFlush(id);
        expect(bulkUpsert).toHaveBeenCalledTimes(1);
      }
    },
  );

  it('đóng ngay giữ kết quả, chặn người khác và đặt lại hạn duyệt', async () => {
    const { id } = await seed(min(-1), min(30));
    await expect(service.getQr(id, OTHER)).rejects.toThrow(ForbiddenException);
    await expect(service.closeNow(id, OTHER)).rejects.toThrow(
      ForbiddenException,
    );
    expect((await service.closeNow(id, OWNER)).status).toBe('closed');
    expect(await redis.get(`attendance:session:${id}:closed`)).toBe('1');
    expect(jobs.get(`flush:${id}`)).toEqual(min(10));
    expect(reviews.updateSessionExpiry).toHaveBeenCalledWith(id, min(10));
    expect(records.clearSessionBuffer).not.toHaveBeenCalled();
    await expect(service.getQr(id, OWNER)).rejects.toThrow(ConflictException);
  });

  describe('khởi tạo roster có thể chạy lại', () => {
    it('giữ criteria để retry khi ghi roster lỗi', async () => {
      const session = await seed(min(3), min(60));
      const criteria = { codeFilter: { include: ['S1'] } };
      await redis.set(
        `attendance:session:${session.id}:criteria`,
        JSON.stringify(criteria),
      );
      userFilter.resolveUserIds.mockResolvedValue([3]);
      records.initializeForSession.mockRejectedValueOnce(
        new Error('Redis tạm thời lỗi'),
      );

      await expect(runInit(session.id)).rejects.toThrow('Redis tạm thời lỗi');
      expect(
        await redis.get(`attendance:session:${session.id}:criteria`),
      ).not.toBeNull();
      expect(
        await redis.get(`attendance:session:${session.id}:roster-initialized`),
      ).not.toBe('1');
    });

    it('không khởi tạo lại roster đã hoàn tất và lên lịch flush nếu phiên đã đóng', async () => {
      const session = await seed(min(-30), min(-1));
      await redis.set(
        `attendance:session:${session.id}:criteria`,
        JSON.stringify({ codeFilter: { include: ['S1'] } }),
      );
      userFilter.resolveUserIds.mockResolvedValue([3]);

      await runInit(session.id);
      await runInit(session.id);

      expect(records.initializeForSession).toHaveBeenCalledTimes(1);
      expect(
        await redis.get(`attendance:session:${session.id}:roster-initialized`),
      ).toBe('1');
      expect(scheduler.schedule).toHaveBeenCalledWith(
        'attendance:flush',
        expect.any(Date),
        { sessionId: session.id },
        `flush:${session.id}`,
      );
    });
  });

  describe('create', () => {
    const create = (openAt: Date, closeAt: Date) =>
      service.create(
        {
          title: 'Buổi 1',
          latitude: 10,
          longitude: 106,
          radius: 100,
          openAt: openAt.toISOString(),
          closeAt: closeAt.toISOString(),
          participantCriteria: { codeFilter: { include: ['S1'] } },
        } as CreateAttendanceSessionDto,
        OWNER,
      );

    it('F01: init chốt giữa PATCH thì 409 không đổi DB, cache, lịch flush hoặc TTL review', async () => {
      const { id } = await create(min(6), min(60));
      userFilter.resolveUserIds.mockResolvedValue([3]);
      userFilter.assertTagsOwnedBy.mockImplementationOnce(async () => {
        jest.setSystemTime(min(1));
        await runInit(id);
      });
      const code = await codeOf(
        patch(id, {
          participantCriteria: { codeFilter: { include: ['S2'] } },
          radius: 200,
          closeAt: min(120).toISOString(),
        }),
      );
      expect(code).toBe(AttendanceSessionErrorCode.CRITERIA_LOCKED);
      const original = { radius: 100, closeAt: min(60) };
      expect(await repo.findById(id)).toMatchObject(original);
      expect(await service.findById(id)).toMatchObject(original);
      expect(jobs.get(`flush:${id}`)).toEqual(min(70));
      expect(reviews.updateSessionExpiry).not.toHaveBeenCalled();
    });

    it('F03: lỗi dọn buffer vẫn còn job tự dọn khi không gọi lại API hủy', async () => {
      userFilter.resolveUserIds.mockResolvedValue([3]);
      const { id } = await create(min(2), min(60));
      records.clearSessionBuffer.mockRejectedValueOnce(new Error('Redis lỗi'));
      await expect(service.cancel(id, OWNER)).rejects.toThrow('Redis lỗi');
      expect(jobs.get(`flush:${id}`)).toEqual(NOW);
      await runFlush(id);
      expect(records.clearSessionBuffer).toHaveBeenCalledTimes(2);
      expect(
        await redis.get(`attendance:session:${id}:roster-initialized`),
      ).toBeNull();
      expect(jobs.size).toBe(0);
    });

    it('F03: giữ lịch cũ khi Redis lỗi cả lúc dọn và lúc đặt lại job', async () => {
      userFilter.resolveUserIds.mockResolvedValue([3]);
      const { id } = await create(min(2), min(60));
      reviews.clearSession.mockRejectedValueOnce(new Error('Redis lỗi'));
      scheduler.schedule.mockRejectedValueOnce(new Error('Redis lỗi'));
      await expect(service.cancel(id, OWNER)).rejects.toThrow('Redis lỗi');
      expect(jobs.get(`flush:${id}`)).toEqual(min(70));
      jest.setSystemTime(min(70));
      await runFlush(id);
      expect(reviews.clearSession).toHaveBeenCalledTimes(2);
      expect(jobs.size).toBe(0);
    });

    it.each(['retry', 'song song'])(
      'F04: init %s chỉ ghi thành viên đã chốt lần đầu',
      async (mode) => {
        const inserted = new Set<number>();
        userFilter.resolveUserIds
          .mockResolvedValueOnce([3, 4])
          .mockResolvedValue([4, 5]);
        records.initializeForSession.mockImplementation(
          async (_id: number, ids: number[]) => {
            ids.forEach((id) => inserted.add(id));
          },
        );
        records.initializeForSession.mockImplementationOnce(
          async (id: number, ids: number[]) => {
            inserted.add(ids[0]);
            if (mode === 'retry') throw new Error('Lỗi giữa hai lô');
            await runInit(id);
            ids.forEach((userId) => inserted.add(userId));
          },
        );
        if (mode === 'retry') {
          await expect(create(min(2), min(60))).rejects.toThrow(
            'Lỗi giữa hai lô',
          );
          const [session] = await repo.findAll();
          await runInit(session.id);
        } else {
          await create(min(2), min(60));
        }
        expect([...inserted]).toEqual([3, 4]);
        expect(userFilter.resolveUserIds).toHaveBeenCalledTimes(1);
      },
    );

    it.each([0, 2])(
      'giữ criteria và hai job nếu init lỗi khi còn %i phút',
      async (minutes) => {
        userFilter.resolveUserIds.mockResolvedValue([3]);
        records.initializeForSession.mockRejectedValueOnce(
          new Error('Redis lỗi'),
        );
        await expect(create(min(minutes), min(60))).rejects.toThrow(
          'Redis lỗi',
        );

        const [session] = await repo.findAll();
        expect(await service.getPendingCriteria(session.id)).toEqual({
          codeFilter: { include: ['S1'] },
        });
        expect(jobs.has(`init-roster:${session.id}`)).toBe(true);
        expect(jobs.get(`flush:${session.id}`)).toEqual(min(70));
        await runInit(session.id);
        expect(records.initializeForSession).toHaveBeenCalledTimes(2);
        expect(await service.getPendingCriteria(session.id)).toBeNull();
      },
    );

    it.each(['criteria', 'init-roster'])(
      'không để phiên hoạt động nếu không lưu được %s',
      async (step) => {
        const failure = new Error(step);
        if (step === 'criteria') redis.set.mockRejectedValueOnce(failure);
        else {
          const schedule = scheduler.schedule.getMockImplementation()!;
          scheduler.schedule
            .mockImplementationOnce(schedule)
            .mockRejectedValueOnce(failure);
        }
        await expect(create(min(2), min(60))).rejects.toThrow(failure);
        expect(
          (await service.findAll()).filter((s) => s.status !== 'cancelled'),
        ).toEqual([]);
        expect(jobs.size).toBe(0);
      },
    );

    it('không báo tạo thành công nếu phiên bị hủy khi đang ghi roster', async () => {
      userFilter.resolveUserIds.mockResolvedValue([3]);
      records.initializeForSession.mockImplementationOnce((id: number) =>
        service.cancel(id, OWNER),
      );
      await expect(create(min(2), min(60))).rejects.toThrow();
      expect(jobs.size).toBe(0);
    });

    it('hủy lại dọn tiếp nếu cleanup lỗi, vẫn trả mã lỗi phiên đã hủy', async () => {
      const { id } = await create(min(30), min(60));
      records.clearSessionBuffer.mockRejectedValueOnce(new Error('Redis lỗi'));
      await expect(service.cancel(id, OWNER)).rejects.toThrow('Redis lỗi');
      expect(await codeOf(service.cancel(id, OWNER))).toBe(
        AttendanceSessionErrorCode.CANCEL_INVALID_STATUS,
      );
      expect(records.clearSessionBuffer).toHaveBeenCalledTimes(2);
      expect(jobs.size).toBe(0);
    });

    it('hủy trước giờ mở 2 phút dọn cả roster đã khởi tạo và review', async () => {
      userFilter.resolveUserIds.mockResolvedValue([3]);
      const { id } = await create(min(2), min(60));
      await service.cancel(id, OWNER);
      expect(records.clearSessionBuffer).toHaveBeenCalledWith(id);
      expect(reviews.clearSession).toHaveBeenCalledWith(id);
      expect(
        await redis.get(`attendance:session:${id}:roster-initialized`),
      ).toBeNull();
      expect(jobs.size).toBe(0);
      await runInit(id);
      expect(records.initializeForSession).toHaveBeenCalledTimes(1);
    });

    it('dời giờ mở khi đang lọc thì tác vụ cũ không chốt sớm', async () => {
      const { id } = await create(min(30), min(120));
      jest.setSystemTime(min(25));
      userFilter.resolveUserIds.mockImplementationOnce(async () => {
        await patch(id, { openAt: min(90).toISOString() });
        return [3];
      });
      await runInit(id);
      expect(records.initializeForSession).not.toHaveBeenCalled();
      expect(jobs.get(`init-roster:${id}`)).toEqual(min(85));
    });

    it('job đã đọc criteria không khởi tạo lại sau khi hủy', async () => {
      const { id } = await create(min(30), min(60));
      jest.setSystemTime(min(25));
      userFilter.resolveUserIds.mockImplementationOnce(async () => {
        await service.cancel(id, OWNER);
        return [3];
      });
      await runInit(id);
      expect(records.initializeForSession).not.toHaveBeenCalled();
      expect(
        await redis.get(`attendance:session:${id}:roster-initialized`),
      ).toBeNull();
      expect(jobs.size).toBe(0);
    });

    it('dời giờ mở từ 2 lên 20 phút vẫn khóa criteria, cho sửa trường khác', async () => {
      userFilter.resolveUserIds.mockResolvedValue([3]);
      const { id } = await create(min(2), min(60));
      await patch(id, { openAt: min(20).toISOString() });
      const code = await codeOf(
        patch(id, { participantCriteria: { tags: [2] }, radius: 150 }),
      );
      expect(code).toBe(AttendanceSessionErrorCode.CRITERIA_LOCKED);
      expect((await repo.findById(id))!.radius).toBe(100);
      expect(await redis.get(`attendance:session:${id}:criteria`)).toBeNull();
      await expect(patch(id, { title: 'Mới' })).resolves.toMatchObject({
        title: 'Mới',
      });
    });

    it('khởi tạo roster ngay khi giờ mở đã qua, chỉ còn job flush', async () => {
      userFilter.resolveUserIds.mockResolvedValue([3, 4]);

      const session = await create(min(-2), min(60));

      expect(session.status).toBe('open');
      expect(records.initializeForSession).toHaveBeenCalledWith(
        session.id,
        [3, 4],
      );
      expect(
        await redis.get(`attendance:session:${session.id}:criteria`),
      ).toBeNull();
      expect(jobs.size).toBe(1);
      expect(jobs.has(`init-roster:${session.id}`)).toBe(false);
      expect(scheduler.schedule).toHaveBeenCalledWith(
        'attendance:flush',
        min(70),
        { sessionId: session.id },
        `flush:${session.id}`,
      );
    });

    it('khởi tạo roster ngay khi giờ mở còn dưới 5 phút', async () => {
      userFilter.resolveUserIds.mockResolvedValue([3]);

      const session = await create(min(2), min(60));

      expect(session.status).toBe('pending');
      expect(records.initializeForSession).toHaveBeenCalledWith(
        session.id,
        [3],
      );
      expect(jobs.has(`init-roster:${session.id}`)).toBe(false);
    });

    it('vẫn lên lịch init-roster cho giờ mở đủ xa', async () => {
      const session = await create(min(60), min(120));

      expect(records.initializeForSession).not.toHaveBeenCalled();
      expect(scheduler.schedule).toHaveBeenCalledWith(
        'attendance:init-roster',
        min(55),
        { sessionId: session.id },
        `init-roster:${session.id}`,
      );
    });

    it('từ chối khi giờ đóng đã qua', async () => {
      await expect(create(min(-60), min(-1))).rejects.toThrow(
        BadRequestException,
      );
      expect(scheduler.schedule).not.toHaveBeenCalled();
    });
  });

  describe('quyền và trạng thái', () => {
    it('từ chối người không phải owner', async () => {
      const s = await seed(min(60), min(180));

      await expect(patch(s.id, { radius: 200 }, OTHER)).rejects.toThrow(
        ForbiddenException,
      );
      expect((await repo.findById(s.id))!.radius).toBe(100);
    });

    it('từ chối session đã đóng', async () => {
      const s = await seed(min(-120), min(-60));

      const code = await codeOf(patch(s.id, { radius: 200 }));
      expect(code).toBe(AttendanceSessionErrorCode.UPDATE_INVALID_STATUS);
    });

    it('từ chối session đã huỷ', async () => {
      const s = await seed(min(60), min(180));
      await repo.update(s.id, { status: 'cancelled' });

      const code = await codeOf(patch(s.id, { radius: 200 }));
      expect(code).toBe(AttendanceSessionErrorCode.UPDATE_INVALID_STATUS);
    });
  });

  describe('session đang open', () => {
    it('cho sửa closeAt và đặt lại job flush', async () => {
      const s = await seed(min(-60), min(60));
      const newClose = min(120);

      await patch(s.id, { closeAt: newClose.toISOString() });

      expect((await repo.findById(s.id))!.closeAt).toEqual(newClose);
      expect(scheduler.cancel).not.toHaveBeenCalledWith(`flush:${s.id}`);
      expect(scheduler.schedule).toHaveBeenCalledWith(
        'attendance:flush',
        new Date(newClose.getTime() + 10 * 60 * 1000),
        { sessionId: s.id },
        `flush:${s.id}`,
      );
      expect(reviews.updateSessionExpiry).toHaveBeenCalledWith(
        s.id,
        new Date(newClose.getTime() + 10 * 60 * 1000),
      );
      expect(scheduler.cancel).not.toHaveBeenCalledWith(`init-roster:${s.id}`);
    });

    it('chặn sửa trường khác closeAt', async () => {
      const s = await seed(min(-60), min(60));

      const code = await codeOf(patch(s.id, { radius: 200 }));
      expect(code).toBe(AttendanceSessionErrorCode.UPDATE_FIELD_LOCKED);
      expect((await repo.findById(s.id))!.radius).toBe(100);
    });
  });

  describe('pending, trước initAt', () => {
    it('sửa trường thường, không đụng job', async () => {
      const s = await seed(min(60), min(180));

      const result = await patch(s.id, { radius: 200, title: 'Mới' });

      expect(result.radius).toBe(200);
      expect(result.title).toBe('Mới');
      expect(result.latitude).toBe(10); // trường không gửi giữ nguyên
      expect(scheduler.cancel).not.toHaveBeenCalled();
      expect(scheduler.schedule).not.toHaveBeenCalled();
    });

    it('đổi openAt thì đặt lại init-roster lúc openAt - 5 phút', async () => {
      const s = await seed(min(60), min(180));
      const newOpen = min(90);

      await patch(s.id, { openAt: newOpen.toISOString() });

      expect(scheduler.schedule).toHaveBeenCalledWith(
        'attendance:init-roster',
        min(85),
        { sessionId: s.id },
        `init-roster:${s.id}`,
      );
    });

    it('sửa criteria: ghi Redis và kiểm tag thuộc owner', async () => {
      const s = await seed(min(60), min(180));
      await redis.set(
        `attendance:session:${s.id}:criteria`,
        JSON.stringify({ tags: [2] }),
      );
      const criteria = { tags: [1] };

      await patch(s.id, { participantCriteria: criteria });

      expect(userFilter.assertTagsOwnedBy).toHaveBeenCalledWith(
        criteria,
        OWNER,
      );
      expect(await service.getPendingCriteria(s.id)).toEqual(criteria);
    });

    it('criteria không hợp lệ thì không ghi gì', async () => {
      const s = await seed(min(60), min(180));
      jest.mocked(isValidUserFilterCriteria).mockReturnValue(false);

      const code = await codeOf(
        patch(s.id, { participantCriteria: {}, radius: 200 }),
      );

      expect(code).toBe(AttendanceSessionErrorCode.INVALID_CRITERIA);
      expect(redis.eval).not.toHaveBeenCalled();
      expect((await repo.findById(s.id))!.radius).toBe(100);
    });
  });

  describe('pending, sau initAt (roster đã khoá)', () => {
    // openAt cách 3 phút < 5 phút buffer
    it('chặn sửa criteria', async () => {
      const s = await seed(min(3), min(120));

      const code = await codeOf(patch(s.id, { participantCriteria: {} }));
      expect(code).toBe(AttendanceSessionErrorCode.CRITERIA_LOCKED);
      expect(redis.eval).not.toHaveBeenCalled();
    });

    it('vẫn sửa được trường thường', async () => {
      const s = await seed(min(3), min(120));

      const result = await patch(s.id, { radius: 300 });
      expect(result.radius).toBe(300);
    });

    it('đổi openAt không đặt lại init-roster', async () => {
      const s = await seed(min(3), min(120));

      await patch(s.id, { openAt: min(4).toISOString() });

      expect(scheduler.schedule).not.toHaveBeenCalledWith(
        'attendance:init-roster',
        expect.anything(),
        expect.anything(),
        expect.anything(),
      );
    });
  });

  describe('khoảng thời gian', () => {
    it('openAt >= closeAt', async () => {
      const s = await seed(min(60), min(180));

      const code = await codeOf(
        patch(s.id, { openAt: min(200).toISOString() }),
      );
      expect(code).toBe(AttendanceSessionErrorCode.INVALID_TIME_RANGE);
    });

    it('đổi openAt đến gần hiện tại thì huỷ job cũ và khởi tạo roster ngay', async () => {
      const s = await seed(min(60), min(180));
      const criteria = { codeFilter: { include: ['S1'] } };
      await redis.set(
        `attendance:session:${s.id}:criteria`,
        JSON.stringify(criteria),
      );
      userFilter.resolveUserIds.mockResolvedValue([3]);

      await patch(s.id, { openAt: min(2).toISOString() });

      expect(scheduler.cancel).toHaveBeenCalledWith(`init-roster:${s.id}`);
      expect(records.initializeForSession).toHaveBeenCalledWith(s.id, [3]);
      expect(jobs.has(`init-roster:${s.id}`)).toBe(false);
    });

    it('closeAt mới nằm trong quá khứ', async () => {
      const s = await seed(min(-60), min(60));

      const code = await codeOf(
        patch(s.id, { closeAt: min(-1).toISOString() }),
      );
      expect(code).toBe(AttendanceSessionErrorCode.INVALID_TIME_RANGE);
    });
  });

  it('không ghi gì khi guard thất bại (ví dụ: không ghi Redis nếu validate lỗi)', async () => {
    const s = await seed(min(60), min(180));

    await expect(
      patch(s.id, { participantCriteria: {}, openAt: min(200).toISOString() }),
    ).rejects.toThrow(ConflictException.name ? Error : Error);

    expect(redis.eval).not.toHaveBeenCalled();
    expect(scheduler.schedule).not.toHaveBeenCalled();
  });

  it.each([10, 90])(
    'phục hồi sau commit dời giờ mở đến phút %i',
    async (minute) => {
      const session = await seed(min(30), min(120));
      const { id } = session;
      await redis.set(`attendance:session:${id}:criteria`, '{}');
      scheduler.schedule.mockRejectedValueOnce(new Error('Redis down'));
      await expect(
        patch(id, {
          openAt: min(minute).toISOString(),
          closeAt: min(minute + 60).toISOString(),
        }),
      ).rejects.toThrow('Redis down');
      expect(await repo.pendingSchedules()).toHaveLength(1);
      await service.recoverSchedules();
      await service.recoverSchedules();
      expect(jobs.get(`init-roster:${id}`)).toEqual(min(minute - 5));
      expect(jobs.get(`flush:${id}`)).toEqual(min(minute + 70));
      expect(reviews.updateSessionExpiry).toHaveBeenLastCalledWith(
        id,
        min(minute + 70),
      );
      expect(await repo.pendingSchedules()).toHaveLength(0);
      await runInit(id);
      expect(userFilter.resolveUserIds).not.toHaveBeenCalled();
    },
  );

  it('job trễ sau flush không tạo lại roster', async () => {
    const { id } = await seed(min(-60), min(-30));
    jest.spyOn(repo, 'isFlushed').mockResolvedValue(true);
    await runInit(id);
    expect(records.initializeForSession).not.toHaveBeenCalled();
  });

  it.each(['cancel', 'move'])('không đọc context cũ sau %s', async (action) => {
    const session = await seed(min(30), min(120));
    const { id } = session;
    await redis.set(
      `attendance:session:${id}:context`,
      JSON.stringify(session),
    );
    redis.set.mockRejectedValue(new Error('Redis down'));
    redis.del.mockRejectedValue(new Error('Redis down'));
    if (action === 'cancel') {
      await expect(service.cancel(id, OWNER)).rejects.toThrow('Redis down');
    } else {
      await patch(id, { openAt: min(90).toISOString() });
    }
    redis.del.mockResolvedValue(1);
    jest.setSystemTime(min(40));
    expect((await service.findById(id)).status).toBe(
      action === 'cancel' ? 'cancelled' : 'pending',
    );
    const checkIn = new CheckInService(
      service,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { create: () => ({}) } as never,
      {} as never,
      {} as never,
      {} as never,
      { record: jest.fn() } as never,
    );
    expect(
      await codeOf(checkIn.checkIn({ sessionId: id } as never, OTHER)),
    ).toBe(AttendanceSessionErrorCode.INVALID_TIME_RANGE);
    await service.recoverSchedules();
    expect(await repo.pendingSchedules()).toHaveLength(0);
  });

  describe('đọc phiên', () => {
    it('tính lại status theo giờ hiện tại khi đọc từ DB', async () => {
      const s = await seed(min(10), min(60));
      expect((await service.findById(s.id)).status).toBe('pending');

      jest.setSystemTime(min(20));

      const cached = await service.findById(s.id);
      expect(cached.status).toBe('open');
      expect(cached.openAt).toEqual(min(10));
    });

    it('Redis lỗi khi đọc thì rơi về repository', async () => {
      const s = await seed(min(-10), min(60));
      redis.get.mockRejectedValueOnce(new Error('Redis down'));

      await expect(service.findById(s.id)).resolves.toMatchObject({
        id: s.id,
        status: 'open',
      });
    });
  });
});
