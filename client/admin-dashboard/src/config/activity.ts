import type { ActivityItem } from '@gps-attendance/shared';
import type { TranslationKey, Translator } from '../i18n/translation-keys';
import { ATTENDANCE_REVIEW_REASON_LABEL_KEYS } from './attendance-review.ts';

const statuses = new Map<string, TranslationKey>([
  ['present', 'sessionDetail.present'],
  ['absent', 'sessionDetail.absent'],
  ['late', 'sessionDetail.late'],
  ['excused', 'sessionDetail.excused'],
  ['TRUSTED', 'devices.TRUSTED'],
  ['UNVERIFIED', 'devices.UNVERIFIED'],
  ['BLOCKED', 'devices.BLOCKED'],
  ['EXPLAIN', 'activity.EXPLAIN'],
  ['REFER', 'risk.REFER'],
  ['CONFIRM', 'risk.CONFIRM'],
  ['DISMISS', 'risk.DISMISS'],
  ['CLEAR', 'risk.CLEAR'],
  ['LOCK', 'risk.LOCK'],
  ['UNLOCK', 'risk.UNLOCK'],
]);
const reasons = new Map(Object.entries(ATTENDANCE_REVIEW_REASON_LABEL_KEYS));
const integrity = new Map<string, TranslationKey>([
  ['valid', 'activity.valid'],
  ['invalid', 'activity.invalidIntegrity'],
  ['skipped', 'activity.skipped'],
  ['unavailable', 'activity.unavailable'],
  ['NOT_EVALUATED', 'activity.NOT_EVALUATED'],
]);

export function activityReason(
  { action, reason }: Pick<ActivityItem, 'action' | 'reason'>,
  t: Translator,
) {
  if (!reason) return '';
  if (action.startsWith('CHECK_IN_'))
    return reason
      .split(', ')
      .map((code) => {
        const key = reasons.get(code);
        return key ? t(key) : code;
      })
      .join(', ');
  // Chỉ dịch trạng thái do máy chủ ghép vào đầu ghi chú.
  if (
    ![
      'REVIEW_RESOLVED',
      'RECORD_CORRECTED',
      'DEVICE_TRUST_UPDATED',
      'DEVICE_REPLACED',
      'RISK_UPDATED',
    ].includes(action)
  )
    return reason;
  const [status] = reason.split(' · ', 1);
  const key = statuses.get(status);
  return key ? t(key) + reason.slice(status.length) : reason;
}

export function integrityLabel(value: string, t: Translator) {
  const key = integrity.get(value);
  return key ? t(key) : value;
}
