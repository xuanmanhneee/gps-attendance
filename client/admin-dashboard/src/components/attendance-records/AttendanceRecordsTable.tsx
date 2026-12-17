import { useState } from 'react';
import { attendanceSessionsApi } from '../../api/attendance-sessions.api';
import type { AttendanceStatus } from '@gps-attendance/shared';
import type { AttendanceParticipantResponse } from '@gps-attendance/shared';

import {
  ATTENDANCE_STATUS_LABEL_KEYS,
  ATTENDANCE_STATUS_TONE_CLASS,
} from '../../config/attendance-status';
import { useTranslation } from '../../hooks/useTranslation';

interface AttendanceRecordsTableProps {
  correctionSession?: number;
  refresh?: () => Promise<void>;
  participants: AttendanceParticipantResponse[];
  localeTag: string;
}

const cellHeadClass =
  'bg-surface-subtle px-5 py-3 text-left text-[10px] font-extrabold tracking-[0.08em] text-muted-soft uppercase';

const formatDateTime = (iso: string, localeTag: string) =>
  new Date(iso).toLocaleString(localeTag, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export const AttendanceRecordsTable = ({
  participants,
  correctionSession,
  refresh,
  localeTag,
}: AttendanceRecordsTableProps) => {
  const { t } = useTranslation();
  const vi = localeTag.startsWith('vi');
  const [saving, setSaving] = useState(false);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse">
        <thead>
          <tr>
            <th scope="col" className={cellHeadClass}>
              {t('attendanceRecords.code')}
            </th>
            <th scope="col" className={cellHeadClass}>
              {t('attendanceRecords.participant')}
            </th>
            <th scope="col" className={cellHeadClass}>
              {t('attendanceRecords.status')}
            </th>
            <th scope="col" className={cellHeadClass}>
              {t('attendanceRecords.checkedInAt')}
            </th>
            <th scope="col" className={cellHeadClass}>
              {t('attendanceRecords.updatedAt')}
            </th>
          </tr>
        </thead>

        <tbody>
          {participants.map((participant) => (
            <tr key={participant.user.code} className="border-t border-line">
              <td className="px-5 py-3 text-[12px] font-bold text-ink">
                {participant.user.code}
              </td>
              <th
                scope="row"
                className="px-5 py-3 text-left text-[12px] font-bold text-ink"
              >
                {participant.user.fullname}
              </th>
              <td className="px-5 py-3">
                <span
                  className={`rounded-[5px] px-2 py-1 text-[10px] font-extrabold ${ATTENDANCE_STATUS_TONE_CLASS[participant.status]}`}
                >
                  {participant.reviewState === 'pending'
                    ? vi
                      ? 'Chờ duyệt'
                      : 'Pending review'
                    : participant.reviewState === 'unmarked'
                      ? vi
                        ? 'Chưa điểm danh'
                        : 'Not checked in'
                      : t(ATTENDANCE_STATUS_LABEL_KEYS[participant.status])}
                </span>
              </td>
              <td className="px-5 py-3 text-[12px] text-muted">
                {participant.checkedInAt
                  ? formatDateTime(participant.checkedInAt, localeTag)
                  : '—'}
              </td>
              <td className="px-5 py-3 text-[12px] text-muted">
                {formatDateTime(participant.updatedAt, localeTag)}
                {correctionSession &&
                  participant.user.id &&
                  participant.reviewState !== 'pending' && (
                    <select
                      className="ml-2 rounded border border-line bg-surface p-1"
                      aria-label={
                        (vi ? 'Hiệu chỉnh ' : 'Correct ') +
                        participant.user.fullname
                      }
                      value=""
                      disabled={saving}
                      onChange={async (e) => {
                        const status = e.target.value as AttendanceStatus;
                        const reason = window
                          .prompt(
                            (vi
                              ? 'Lý do hiệu chỉnh'
                              : 'Reason for correction') +
                              ' · ' +
                              participant.user.fullname +
                              ' → ' +
                              t(ATTENDANCE_STATUS_LABEL_KEYS[status]),
                          )
                          ?.trim();
                        if (!reason) return;
                        setSaving(true);
                        try {
                          await attendanceSessionsApi.correct(
                            correctionSession,
                            participant.user.id!,
                            { status, reason },
                          );
                          await refresh?.();
                        } catch {
                          window.alert(
                            vi
                              ? 'Không thể sửa. Kiểm tra lý do (tối đa 500 ký tự), tải lại rồi thử lại.'
                              : 'Unable to correct. Check reason (500 characters max) and refresh.',
                          );
                        } finally {
                          setSaving(false);
                        }
                      }}
                    >
                      <option value="" disabled>
                        {vi ? 'Hiệu chỉnh' : 'Correct'}
                      </option>
                      {(
                        Object.keys(
                          ATTENDANCE_STATUS_LABEL_KEYS,
                        ) as AttendanceStatus[]
                      )
                        .filter((s) => s !== participant.status)
                        .map((s) => (
                          <option key={s} value={s}>
                            {t(ATTENDANCE_STATUS_LABEL_KEYS[s])}
                          </option>
                        ))}
                    </select>
                  )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
