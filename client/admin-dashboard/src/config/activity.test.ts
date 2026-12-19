import assert from 'node:assert/strict';
import { it } from 'node:test';
import { PermissionScopes } from '@gps-attendance/shared';
import { vi } from '../i18n/translations/vi.ts';
import { en } from '../i18n/translations/en.ts';
import { activityReason, integrityLabel } from './activity.ts';

it('có nhãn nhật ký cho từng quyền trong cả hai ngôn ngữ', () => {
  for (const permission of Object.keys(PermissionScopes)) {
    const key = 'activity.permission.' + permission;
    assert.ok(Object.hasOwn(vi, key) && Object.hasOwn(en, key), permission);
  }
});

it('dịch trạng thái, giữ nguyên ghi chú và mã tín hiệu chưa biết', () => {
  const t = (key: keyof typeof vi) => vi[key];
  assert.equal(
    activityReason(
      { action: 'REVIEW_RESOLVED', reason: 'absent · present · A' },
      t,
    ),
    'Vắng · present · A',
  );
  assert.equal(
    activityReason(
      { action: 'CHECK_IN_REVIEW', reason: 'LOW_ACCURACY, OTHER' },
      t,
    ),
    vi['attendanceReview.reason.lowAccuracy'] + ', OTHER',
  );
  assert.equal(integrityLabel('valid', t), 'Hợp lệ');
});
