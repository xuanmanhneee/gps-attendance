import { authenticated } from '../security/actor';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  AttendanceReviewErrorCode,
  AttendanceSessionErrorCode,
} from '@gps-attendance/shared';

import { CheckInService } from '../../src/check-in/check-in.service';
import { CheckInRequestDto } from '../../src/check-in/check-in.dto';
import { InMemoryRecordStore } from '../../src/records/infra/in-memory-record.repository';
import { ReviewsService } from '../../src/reviews/reviews.service';
import { InMemoryReviewRepository } from '../../src/reviews/infra/in-memory/in-memory-review.repository';
import { InMemoryReviewHistoryRepository } from '../../src/reviews/infra/in-memory/in-memory-review-history.repository';

const session = {
  id: 1,
  status: 'open',
  closeAt: new Date(Date.now() + 60_000),
};

const requestFor = (deviceId: string): CheckInRequestDto => ({
  sessionId: 1,
  location: {
    latitude: 10,
    longitude: 106,
    accuracy: 10,
    timestamp: Date.now(),
    isMockLocation: false,
  },
  device: { deviceId, platform: 'android', model: 'Test device' },
  integrity: {
    integrityToken: null,
    publicKey: 'key',
    signature: 'test',
    nonce: 'nonce',
  },
});

describe('CheckInService concurrent requests', () => {
  let service: CheckInService;
  const validate = jest.fn();
  const log = jest.fn();
  const risk = { score: jest.fn() };
  let records: InMemoryRecordStore;
  let reviews: ReviewsService;
  const signals = {
    requiresChallenge: false,
    collect: jest.fn(),
    suspend: jest.fn(),

    issueChallenge: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    risk.score.mockResolvedValue(0);
    signals.collect.mockImplementation(async ({ device }) => ({
      registeredDeviceId: 1,
      fingerprint: device.deviceId,
      ok: true,
      signals: {
        integrity: 'skipped',
        deviceShared: false,
        trustStatus: 'TRUSTED',
      },
    }));

    records = new InMemoryRecordStore();
    for (const userId of [1, 2]) {
      await records.upsertRecord({
        sessionId: 1,
        userId,
        status: 'absent',
        checkedInAt: null,
        latitude: null,
        longitude: null,
        accuracy: null,
        updateBy: null,
      });
    }
    const recordsService = {
      getBySessionAndUser: (sessionId: number, userId: number) =>
        records.getRecord(sessionId, userId),
      markPresent: (
        input: Parameters<
          InMemoryRecordStore['tryMarkPresentAndClaimDevice']
        >[0],
        deviceId: string,
        ttl: number,
      ) => records.tryMarkPresentAndClaimDevice(input, deviceId, ttl),
      resolveReviewRecord: (
        sessionId: number,
        userId: number,
        decision: 'approve' | 'reject',
        resolverId: number,
        candidateCreatedAt: Date,
      ) =>
        records.resolveReviewRecord(
          sessionId,
          userId,
          decision,
          resolverId,
          candidateCreatedAt,
        ),
    };
    reviews = new ReviewsService(
      new InMemoryReviewRepository(),
      new InMemoryReviewHistoryRepository(),
      recordsService as never,
    );
    service = authenticated(
      new CheckInService(
        {
          findById: jest.fn().mockResolvedValue(session),
          findByIds: jest.fn().mockResolvedValue([]),
        } as never,
        { validate: validate.mockReturnValue({ status: 'VALID' }) } as never,
        recordsService as never,
        reviews,
        {
          evaluate: jest.fn().mockResolvedValue({ isTooMany: false }),
        } as never,
        { findByIds: jest.fn().mockResolvedValue([]) } as never,
        {
          create: jest.fn().mockReturnValue({
            log,
            warn: jest.fn(),
            error: jest.fn(),
            debug: jest.fn(),
            verbose: jest.fn(),
          }),
        } as never,
        signals as never,
        { recordSuccess: jest.fn() } as never,
        risk as never,
      ),
    );
  });

  it('chỉ đếm lượt GPS khi bật shadow, luôn giữ kết quả REVIEW', async () => {
    const previous = process.env.ATTENDANCE_GPS_EXPERIMENT;
    try {
      const result = { status: 'REVIEW', reasons: ['LOW_ACCURACY'] };
      validate.mockReturnValue({ ...result, gpsCandidate: true });
      delete process.env.ATTENDANCE_GPS_EXPERIMENT;
      await service.checkIn(requestFor('a'), 1);
      await service.checkIn(requestFor('b'), 2);
      expect(
        await service.checkIn({ ...requestFor('a'), requestReview: true }, 1),
      ).toEqual(result);
      expect(log).not.toHaveBeenCalled();
      process.env.ATTENDANCE_GPS_EXPERIMENT = 'shadow';
      expect(
        await service.checkIn({ ...requestFor('b'), requestReview: true }, 2),
      ).toEqual(result);
      expect(log).toHaveBeenCalledWith('attendance.gps.low_accuracy_candidate');
      expect((await records.getRecord(1, 2))?.status).toBe('absent');
    } finally {
      if (previous === undefined) delete process.env.ATTENDANCE_GPS_EXPERIMENT;
      else process.env.ATTENDANCE_GPS_EXPERIMENT = previous;
    }
  });

  it.each([
    ['LOW_ACCURACY', 'SCAN_QR'],
    ['UNCERTAIN_BOUNDARY', 'SCAN_QR'],
    ['INTEGRITY_UNAVAILABLE', 'MEET_ORGANIZER'],
  ])('không tạo hàng chờ tự động khi %s', async (reason, nextStep) => {
    validate.mockReturnValue({ status: 'REVIEW', reasons: [reason] });
    expect(await service.checkIn(requestFor('test'), 1)).toEqual({
      status: 'ACTION_REQUIRED',
      nextStep,
      reasons: [reason],
    });
    expect(await authenticated(reviews).findBySession(1)).toEqual([]);
    expect((await records.getRecord(1, 1))?.status).toBe('absent');
  });

  it.each([
    [75, 'SCAN_QR'],
    [76, 'MEET_ORGANIZER'],
    [0, 'MEET_ORGANIZER'],
  ] as const)(
    'chỉ gợi ý QR khi có thể bù sai số %i m',
    async (accuracy, nextStep) => {
      validate.mockReturnValue({ status: 'REVIEW', reasons: ['LOW_ACCURACY'] });
      const request = requestFor('weak-gps');
      request.location.accuracy = accuracy;
      expect(await service.checkIn(request, 1)).toMatchObject({
        status: 'ACTION_REQUIRED',
        nextStep,
      });
    },
  );

  it('chuyển sang duyệt từ 40 điểm, không tự đánh dấu có mặt', async () => {
    risk.score.mockResolvedValueOnce(40);
    expect(await service.checkIn(requestFor('risk'), 1)).toEqual({
      status: 'ACTION_REQUIRED',
      nextStep: 'MEET_ORGANIZER',
      reasons: ['RISK_REVIEW'],
    });
    expect(await authenticated(reviews).findBySession(1)).toEqual([]);
    expect((await records.getRecord(1, 1))?.status).toBe('absent');
    risk.score.mockResolvedValueOnce(39);
    expect(await service.checkIn(requestFor('clean'), 2)).toEqual({
      status: 'VALID',
    });
  });

  it('accepts only one student when two students use the same device', async () => {
    const results = await Promise.all([
      service.checkIn(requestFor('shared-device'), 1),
      service.checkIn(requestFor('shared-device'), 2),
    ]);

    expect(results.filter((result) => result.status === 'VALID')).toHaveLength(
      1,
    );
    expect(results.filter((result) => result.status === 'REJECTED')).toEqual([
      { status: 'REJECTED', reasons: ['DUPLICATE_DEVICE'] },
    ]);
    expect(signals.suspend).toHaveBeenCalledWith('shared-device');
    const stored = await records.findBySession(1);
    expect(stored.filter((record) => record.status === 'present')).toHaveLength(
      1,
    );
  });

  it('does not accept two concurrent check-ins from one student', async () => {
    const results = await Promise.allSettled([
      service.checkIn(requestFor('device-1'), 1),
      service.checkIn(requestFor('device-1'), 1),
    ]);

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const failed = results.find((result) => result.status === 'rejected');
    expect(failed).toMatchObject({ reason: expect.any(ConflictException) });
    expect((await records.getRecord(1, 1))?.status).toBe('present');
  });

  it('rejects a check-in that reaches the commit step after flush starts', async () => {
    await records.beginSessionFlush(1);

    await expect(
      service.checkIn(requestFor('device-1'), 1),
    ).rejects.toMatchObject({
      response: {
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
      },
      constructor: BadRequestException,
    });

    expect((await records.getRecord(1, 1))?.status).toBe('absent');
  });

  it('không gửi thẳng vào hàng chờ hoặc dùng bước xác minh của máy khác', async () => {
    validate.mockReturnValue({ status: 'REVIEW', reasons: ['LOW_ACCURACY'] });
    for (const machine of ['a', 'b']) {
      expect(
        await service.checkIn(
          { ...requestFor(machine), requestReview: true },
          1,
        ),
      ).toMatchObject({ status: 'ACTION_REQUIRED', nextStep: 'SCAN_QR' });
    }
    expect(await authenticated(reviews).findBySession(1)).toHaveLength(0);
  });

  it('lưu REVIEW candidate riêng, giữ record absent và không giữ thiết bị', async () => {
    (service as any).checkInValidationService.validate.mockReturnValue({
      status: 'REVIEW',
      reasons: ['LOW_CONFIDENCE_SCORE'],
    });

    await service.checkIn(requestFor('shared-device'), 1);
    await expect(
      service.checkIn(
        { ...requestFor('shared-device'), requestReview: true },
        1,
      ),
    ).resolves.toEqual({
      status: 'REVIEW',
      reasons: ['LOW_CONFIDENCE_SCORE'],
    });
    expect(await records.getRecord(1, 1)).toMatchObject({
      status: 'absent',
      updateBy: null,
    });
    expect(await authenticated(reviews).findBySession(1)).toEqual([
      expect.objectContaining({
        userId: 1,
        reasons: ['LOW_CONFIDENCE_SCORE'],
      }),
    ]);

    (service as any).checkInValidationService.validate.mockReturnValue({
      status: 'VALID',
    });
    await expect(
      service.checkIn(requestFor('shared-device'), 2),
    ).resolves.toEqual({
      status: 'VALID',
    });

    await expect(service.checkIn(requestFor('device-1'), 1)).resolves.toEqual({
      status: 'VALID',
    });
    expect(await authenticated(reviews).findBySession(1)).toHaveLength(0);
  });

  it('không ghi buffer khi validation trả REJECTED', async () => {
    (service as any).checkInValidationService.validate.mockReturnValue({
      status: 'REJECTED',
      reasons: ['MOCK_LOCATION'],
    });

    await expect(service.checkIn(requestFor('device-1'), 1)).resolves.toEqual({
      status: 'REJECTED',
      reasons: ['MOCK_LOCATION'],
    });
    expect(await records.getRecord(1, 1)).toMatchObject({ status: 'absent' });
  });

  it('chỉ trả lịch sử review thuộc organizer hiện tại', async () => {
    jest.spyOn(reviews, 'findHistoryByResolver').mockResolvedValue([
      {
        id: '9',
        sessionId: 7,
        userId: 2,
        resolverId: 10,
        decision: 'approve',
        reasons: ['OUT_OF_RANGE'],
        reason: 'Đã xác minh trực tiếp',
        previousStatus: 'absent',
        resolvedStatus: 'present',
        resolvedAt: new Date('2026-11-07T10:00:00.000Z'),
      },
      {
        id: '10',
        sessionId: 8,
        userId: 2,
        resolverId: 10,
        decision: 'reject',
        reasons: ['MOCK_LOCATION'],
        previousStatus: 'absent',
        resolvedStatus: 'absent',
        resolvedAt: new Date('2026-11-07T11:00:00.000Z'),
      },
    ]);
    (service as any).sessionsService.findByIds.mockResolvedValue([
      { id: 7, title: 'Phiên của tôi', createdBy: 10 },
      { id: 8, title: 'Phiên người khác', createdBy: 11 },
    ]);
    (service as any).usersService.findByIds.mockResolvedValue([
      {
        id: 2,
        code: 'PAR0002',
        fullname: 'Trần Minh Anh',
      },
    ]);

    await expect(service.listReviewHistory(10)).resolves.toEqual([
      {
        id: '9',
        session: { id: 7, title: 'Phiên của tôi' },
        student: {
          code: 'PAR0002',
          fullname: 'Trần Minh Anh',
        },
        decision: 'approve',
        reasons: ['OUT_OF_RANGE'],
        reason: 'Đã xác minh trực tiếp',
        resolvedAt: '2026-11-07T10:00:00.000Z',
      },
    ]);
  });
});
