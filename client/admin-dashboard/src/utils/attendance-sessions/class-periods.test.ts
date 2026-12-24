import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  CLASS_PERIOD_BREAKS,
  CLASS_PERIODS,
  CLASS_SHIFT_PRESETS,
  findMatchingClassPeriodRange,
  getClassPeriodRange,
} from './class-periods.ts';

describe('CLASS_PERIODS', () => {
  it('khớp chính xác khung giờ sáng, chiều, tối chuẩn', () => {
    assert.deepEqual(
      CLASS_PERIODS.map(({ period, startTime, endTime }) => [
        period,
        startTime,
        endTime,
      ]),
      [
        [1, '07:30', '08:20'],
        [2, '08:20', '09:10'],
        [3, '09:30', '10:20'],
        [4, '10:20', '11:10'],
        [7, '13:00', '13:50'],
        [8, '13:50', '14:40'],
        [9, '14:50', '15:40'],
        [10, '15:40', '16:30'],
        [11, '16:40', '17:30'],
        [12, '17:30', '18:20'],
        [13, '18:20', '19:10'],
        [14, '19:10', '20:00'],
      ],
    );
  });

  it('khớp mốc giải lao sáng và chiều', () => {
    assert.deepEqual(
      CLASS_PERIOD_BREAKS.map(({ session, startTime, endTime }) => [
        session,
        startTime,
        endTime,
      ]),
      [
        ['morning', '09:10', '09:30'],
        ['afternoon', '14:40', '14:50'],
      ],
    );
  });
});

describe('getClassPeriodRange', () => {
  it('hỗ trợ tiết đơn và khoảng nhiều tiết', () => {
    assert.deepEqual(getClassPeriodRange(3, 3), {
      startPeriod: 3,
      endPeriod: 3,
      startTime: '09:30',
      endTime: '10:20',
      label: 'Tiết 3',
    });
    assert.deepEqual(getClassPeriodRange(1, 4), {
      startPeriod: 1,
      endPeriod: 4,
      startTime: '07:30',
      endTime: '11:10',
      label: 'Tiết 1–4',
    });
    assert.deepEqual(getClassPeriodRange(11, 14), {
      startPeriod: 11,
      endPeriod: 14,
      startTime: '16:40',
      endTime: '20:00',
      label: 'Tiết 11–14',
    });
  });

  it('trả null khi tiết không tồn tại hoặc kết thúc trước bắt đầu', () => {
    assert.equal(getClassPeriodRange(5, 6), null);
    assert.equal(getClassPeriodRange(4, 2), null);
  });
});

describe('findMatchingClassPeriodRange', () => {
  it('nhận diện lại ca học khi trùng mốc giờ chuẩn', () => {
    assert.equal(findMatchingClassPeriodRange('13:00', '14:40')?.label, 'Tiết 7–8');
    assert.equal(findMatchingClassPeriodRange('18:20', '20:00')?.label, 'Tiết 13–14');
    assert.equal(findMatchingClassPeriodRange('08:00', '09:00'), null);
  });

  it('mọi preset nhanh đều khớp khoảng tiết tương ứng', () => {
    for (const preset of CLASS_SHIFT_PRESETS) {
      const range = getClassPeriodRange(preset.startPeriod, preset.endPeriod);
      assert.ok(range);
      assert.equal(range.startTime, preset.startTime);
      assert.equal(range.endTime, preset.endTime);
    }
  });
});
