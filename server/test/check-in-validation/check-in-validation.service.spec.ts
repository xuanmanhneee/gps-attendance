import { CheckInValidationService } from '../../src/check-in-validation/check-in-validation.service';
import { AccuracyCheck } from '../../src/check-in-validation/checks/accuracy.check';
import { LocationCheck } from '../../src/check-in-validation/checks/location.check';
import { LocationTimestampCheck } from '../../src/check-in-validation/checks/location-timestamp.check';
import { MockLocationCheck } from '../../src/check-in-validation/checks/mock-location.check';
import { GeoService } from '../../src/geo/geo.service';
import type { AttendanceValidationSignals } from '../../src/check-in-validation/attendance-validation.types';

const session = {
  id: 1,
  title: 'Session',
  latitude: 10,
  longitude: 106,
  radius: 100,
  openAt: new Date('2026-10-25T00:00:00.000Z'),
  closeAt: new Date('2026-10-25T01:00:00.000Z'),
  status: 'open' as const,
  createdBy: 1,
  createdAt: new Date('2026-10-24T00:00:00.000Z'),
  updatedAt: new Date('2026-10-24T00:00:00.000Z'),
};
const checkedInAt = new Date('2026-10-25T00:10:00.000Z');

const baseInput = () => ({
  session,
  userId: 2,
  checkedInAt,
  location: {
    latitude: 10,
    longitude: 106,
    accuracy: 5,
    timestamp: checkedInAt.getTime() - 60_000,
    isMockLocation: false,
  },
  device: { deviceId: 'device-1', platform: 'android' as const, model: 'x' },
  signals: {
    integrity: 'skipped',
    trustStatus: 'TRUSTED',
    deviceShared: false,
  } as AttendanceValidationSignals,
});

describe('CheckInValidationService (luật, không chấm điểm)', () => {
  const service = new CheckInValidationService(
    new MockLocationCheck(),
    new LocationCheck(new GeoService()),
    new LocationTimestampCheck(),
    new AccuracyCheck(),
  );
  const run = (patch: {
    location?: Partial<ReturnType<typeof baseInput>['location']>;
    signals?: Partial<ReturnType<typeof baseInput>['signals']>;
  }) => {
    const input = baseInput();
    return service.validate({
      ...input,
      location: { ...input.location, ...patch.location },
      signals: { ...input.signals, ...patch.signals },
    });
  };

  it.each([
    [0, 0, 'REVIEW', false],
    [20, 50, 'VALID', false],
    [20, 51, 'REVIEW', true],
    [25, 75, 'REVIEW', true],
    [26, 75, 'REJECTED', false],
    [10, 76, 'REVIEW', false],
    [95, 10, 'REVIEW', false],
  ] as const)(
    'chỉ đo GPS ở khoảng cách %i và sai số %i',
    (distance, accuracy, status, candidate) => {
      const geo = new GeoService();
      jest.spyOn(geo, 'getDistanceInMeters').mockReturnValue(distance);
      const validator = new CheckInValidationService(
        new MockLocationCheck(),
        new LocationCheck(geo),
        new LocationTimestampCheck(),
        new AccuracyCheck(),
      );
      const input = baseInput();
      input.location.accuracy = accuracy;
      input.signals.cleanDevice = true;
      const result = validator.validate(input);
      expect(result.status).toBe(status);
      expect('gpsCandidate' in result).toBe(candidate);
      expect(validator.validate({ ...input, qrVerified: true }).status).toBe(
        candidate || distance === 95 ? 'VALID' : status,
      );
      input.signals.cleanDevice = false;
      if (candidate) {
        expect(validator.validate(input)).toEqual({
          status: 'REVIEW',
          reasons: ['LOW_ACCURACY'],
        });
        expect(validator.validate({ ...input, qrVerified: true })).toEqual({
          status: 'VALID',
        });
      }
      input.signals.integrity = 'unavailable';
      expect(validator.validate(input)).not.toHaveProperty('gpsCandidate');
      expect(
        validator.validate({ ...input, qrVerified: true }).status,
      ).not.toBe('VALID');
    },
  );

  it('chấp nhận máy mới và giữ các lý do khác', () => {
    expect(
      run({ signals: { trustStatus: 'UNVERIFIED', deviceShared: true } }),
    ).toEqual({
      status: 'VALID',
    });
    expect(
      run({ signals: { trustStatus: 'UNVERIFIED', integrity: 'invalid' } }),
    ).toEqual({
      status: 'REJECTED',
      reasons: ['INTEGRITY_FAILED'],
    });
  });

  it.each([
    [95, false, 'VALID'],
    [105, false, 'REVIEW'],
    [105, true, 'VALID'],
    [106, true, 'REJECTED'],
  ] as const)('d=%i, QR=%s → %s', (distance, qrVerified, status) => {
    const geo = new GeoService();
    jest.spyOn(geo, 'getDistanceInMeters').mockReturnValue(distance);
    const validation = new CheckInValidationService(
      new MockLocationCheck(),
      new LocationCheck(geo),
      new LocationTimestampCheck(),
      new AccuracyCheck(),
    );
    expect(validation.validate({ ...baseInput(), qrVerified }).status).toBe(
      status,
    );
    const result = validation.validate({
      ...baseInput(),
      qrVerified,
      signals: { ...baseInput().signals, trustStatus: 'UNVERIFIED' },
    });
    expect(result.status).toBe(status);
  });

  it('VALID khi không có tín hiệu nào', () => {
    expect(run({})).toEqual({ status: 'VALID' });
  });

  it('REJECTED vì vị trí giả', () => {
    expect(run({ location: { isMockLocation: true } })).toEqual({
      status: 'REJECTED',
      reasons: ['MOCK_LOCATION'],
    });
  });

  it('REJECTED vì dữ liệu vị trí cũ, và không tính khoảng cách', () => {
    expect(
      run({
        location: {
          timestamp: checkedInAt.getTime() - 10 * 60_000,
          latitude: 50,
        },
      }),
    ).toEqual({
      status: 'REJECTED',
      reasons: ['INVALID_LOCATION_TIMESTAMP'],
    });
  });

  it('REJECTED vì ngoài bán kính', () => {
    expect(run({ location: { latitude: 10.01 } })).toEqual({
      status: 'REJECTED',
      reasons: ['OUT_OF_RANGE'],
    });
  });

  it('REJECTED khi integrity sai, kèm đủ mọi lý do từ chối', () => {
    expect(
      run({
        location: { isMockLocation: true },
        signals: { integrity: 'invalid' },
      }),
    ).toEqual({
      status: 'REJECTED',
      reasons: ['MOCK_LOCATION', 'INTEGRITY_FAILED'],
    });
  });

  it.each([
    ['accuracy 60 m trong phiên bán kính 100 m', { accuracy: 60 }],
    ['accuracy bằng 0 (bịa để lọt bán kính)', { accuracy: 0 }],
    ['accuracy âm', { accuracy: -1 }],
  ])('REVIEW vì %s', (_name, location) => {
    expect(run({ location })).toEqual({
      status: 'REVIEW',

      reasons: ['LOW_ACCURACY'],
    });
  });

  it('accuracy 50 m vẫn VALID, accuracy vượt bán kính bị từ chối ngoài phạm vi', () => {
    expect(run({ location: { accuracy: 50 } })).toEqual({ status: 'VALID' });
    expect(run({ location: { accuracy: 101 } })).toEqual({
      status: 'REJECTED',
      reasons: ['OUT_OF_RANGE'],
    });
    expect(run({ location: { accuracy: Number.NaN } })).toEqual({
      status: 'REJECTED',
      reasons: ['OUT_OF_RANGE'],
    });
  });

  it('VALID khi thiết bị từng dùng cho tài khoản khác', () => {
    expect(run({ signals: { deviceShared: true } })).toEqual({
      status: 'VALID',
    });
  });

  it('REVIEW khi thiết bị không có integrity, không tự coi là hợp lệ', () => {
    expect(run({ signals: { integrity: 'unavailable' } })).toEqual({
      status: 'REVIEW',
      reasons: ['INTEGRITY_UNAVAILABLE'],
    });
  });

  it('REVIEW gom đủ các lý do cùng lúc', () => {
    expect(
      run({
        location: { accuracy: 60 },
        signals: { deviceShared: true, integrity: 'unavailable' },
      }),
    ).toEqual({
      status: 'REVIEW',
      reasons: ['LOW_ACCURACY', 'INTEGRITY_UNAVAILABLE'],
    });
  });

  it('từ chối cứng thắng review', () => {
    expect(
      run({
        location: { latitude: 10.01, accuracy: 500 },
        signals: { deviceShared: true },
      }),
    ).toEqual({ status: 'REJECTED', reasons: ['OUT_OF_RANGE'] });
  });

  it('integrity valid hoặc skipped không tạo review', () => {
    expect(run({ signals: { integrity: 'valid' } })).toEqual({
      status: 'VALID',
    });
  });
});
