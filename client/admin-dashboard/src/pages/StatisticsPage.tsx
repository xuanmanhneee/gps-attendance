import { Link } from 'react-router-dom';
import { AttendanceSessionErrorCode } from '@gps-attendance/shared';
import { getSessionApiErrorCode } from '../components/sessions/session-errors';
import { useTranslation } from '../hooks/useTranslation';
import { useEffect, useState } from 'react';
import { attendanceSessionsApi } from '../api/attendance-sessions.api';
import { useLocale } from '../hooks/useLocale';
import { Panel } from '../components/ui/Panel';

export default function StatisticsPage() {
  const vi = useLocale().locale === 'vi';
  const [threshold, setThreshold] = useState(1);
  const [query, setQuery] = useState(new URLSearchParams());
  const [report, setReport] =
    useState<Awaited<ReturnType<typeof attendanceSessionsApi.statistics>>>();
  const { t } = useTranslation();
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    attendanceSessionsApi
      .statistics(query)
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((error: unknown) => {
        if (active) setFailure(getSessionApiErrorCode(error) ?? 'unknown');
      });
    return () => {
      active = false;
    };
  }, [query]);
  const fields = vi
    ? ['Từ ngày', 'Đến hết ngày', 'Mã phiên', 'Mã người dùng']
    : ['From', 'Through', 'Session ID', 'User code'];
  const labels = vi
    ? [
        'Tổng lượt',
        'Có mặt',
        'Đi muộn',
        'Có phép',
        'Vắng',
        'Chờ duyệt',
        'Chưa điểm danh',
        'Tham dự',
        'Hoàn thành',
      ]
    : [
        'Total',
        'Present',
        'Late',
        'Excused',
        'Absent',
        'Pending review',
        'Not checked in',
        'Attendance',
        'Completion',
      ];
  const rate = (value: number | null) =>
    value === null ? '—' : (100 * value).toFixed(1) + '%';
  return (
    <div className="space-y-5 overflow-y-auto p-5 text-ink">
      <h1 className="text-xl font-bold">
        {vi ? 'Thống kê điểm danh' : 'Attendance statistics'}
      </h1>
      <Panel>
        <form
          className="flex flex-wrap items-end gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const params = new URLSearchParams();
            for (const key of ['from', 'until', 'sessionId', 'code']) {
              const value = String(data.get(key) ?? '');
              if (!String(value).trim()) continue;
              if (key === 'from' || key === 'until') {
                const date = new Date(value + 'T00:00:00');
                if (key === 'until') date.setDate(date.getDate() + 1);
                params.set(key, date.toISOString());
              } else params.set(key, String(value).trim());
            }
            setReport(undefined);
            setFailure(null);
            setQuery(params);
          }}
        >
          {['from', 'until', 'sessionId', 'code'].map((name, i) => (
            <label key={name} className="grid gap-2 text-xs font-bold">
              {fields[i]}
              <input
                type={i < 2 ? 'date' : i === 2 ? 'number' : 'text'}
                min={i === 2 ? 1 : undefined}
                name={name}
                className="rounded-lg border border-line bg-surface p-2"
              />
            </label>
          ))}
          <button className="rounded-lg bg-accent-strong px-5 py-2 text-sm font-bold text-white">
            {vi ? 'Xem báo cáo' : 'Apply'}
          </button>
        </form>
      </Panel>
      {!report ? (
        <p role="status">
          {failure === AttendanceSessionErrorCode.RECORD_UNAVAILABLE
            ? t('sessions.error.recordUnavailable')
            : failure === AttendanceSessionErrorCode.INVALID_TIME_RANGE
              ? t('sessions.error.invalidTimeRange')
              : failure
                ? vi
                  ? 'Không tải được báo cáo'
                  : 'Report unavailable'
                : '…'}
        </p>
      ) : (
        <>
          <p className="text-sm text-muted">
            {report.provisional ? (vi ? 'Tạm tính · ' : 'Provisional · ') : ''}
            {vi
              ? 'Mỗi người trong một phiên đã mở được tính một lượt. Tham dự gồm có mặt và đi muộn. Hoàn thành tính thêm vắng có phép.'
              : 'One entry per participant per started session. Attendance includes late arrivals. Completion also includes excused absences.'}
          </p>
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            {[
              report.total,
              report.present,
              report.late,
              report.excused,
              report.absent,
              report.pending,
              report.unmarked,
              rate(report.attendanceRate),
              rate(report.completionRate),
            ].map((value, i) => (
              <div
                key={labels[i]}
                className="rounded-xl border border-line bg-surface p-5"
              >
                <dt className="text-sm text-muted">{labels[i]}</dt>
                <dd className="mt-2 text-2xl font-bold">{value}</dd>
              </div>
            ))}
          </dl>
          <Panel>
            <label>
              {vi
                ? 'Số lần vắng đã chốt tối thiểu'
                : 'Minimum finalized absences'}{' '}
              <input
                type="number"
                min="0"
                className="w-20 rounded border border-line p-1"
                value={threshold}
                onChange={(e) =>
                  setThreshold(Math.max(0, Number(e.target.value)))
                }
              />
            </label>
            <p className="my-2 text-sm">
              {vi
                ? 'Vắng / tổng đã chốt · Có phép · Chờ duyệt · Chưa điểm danh · Tạm tính khác'
                : 'Absent / finalized · Excused · Pending · Unmarked · Other provisional'}
            </p>
            {report.absences
              ?.filter((row) => row.absent.length >= threshold)
              .map((row) => (
                <div key={row.code} className="border-t border-line py-2">
                  <strong>{row.code}</strong> · {row.absent.length}/{row.total}{' '}
                  · {row.excused} · {row.pending} · {row.unmarked} ·{' '}
                  {row.provisional}{' '}
                  {row.absent.map((id) => (
                    <Link
                      className="ml-2 underline"
                      key={id}
                      to={'/sessions/' + id}
                    >
                      #{id}
                    </Link>
                  ))}
                </div>
              ))}
          </Panel>
        </>
      )}
    </div>
  );
}
