import { Link } from 'react-router-dom';
import { FinalizedReport } from '../components/sessions/FinalizedReport';
import {
  AttendanceAnalyticsErrorCode,
  AttendanceSessionErrorCode,
} from '@gps-attendance/shared';
import { getSessionApiErrorCode } from '../components/sessions/session-errors';
import { useTranslation } from '../hooks/useTranslation';
import { useEffect, useState } from 'react';
import { attendanceSessionsApi } from '../api/attendance-sessions.api';
import { useLocale } from '../hooks/useLocale';
import { ScrollArea } from '../components/layout/ScrollArea';
import { PageHeading } from '../components/ui/PageHeading';
import { Panel, PanelBody, PanelHeader } from '../components/ui/Panel';
import { ErrorState, LoadingState } from '../components/ui/DataState';

const metricDotClass = (index: number) => {
  switch (index) {
    case 1:
      return 'bg-positive';
    case 2:
      return 'bg-warning';
    case 4:
      return 'bg-danger';
    case 7:
    case 8:
      return 'bg-accent';
    default:
      return 'bg-muted-soft';
  }
};

export default function StatisticsPage() {
  const vi = useLocale().locale === 'vi';
  const [threshold, setThreshold] = useState(1);
  const [finalized, setFinalized] = useState(false);
  const [query, setQuery] = useState(new URLSearchParams());
  const [report, setReport] =
    useState<Awaited<ReturnType<typeof attendanceSessionsApi.statistics>>>();
  const { t } = useTranslation();
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (query.has('finalized')) return;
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
    <ScrollArea className="p-5 md:p-8">
      <div className="mx-auto max-w-[1280px] space-y-6 text-ink">
        <PageHeading
          eyebrow={vi ? 'Báo cáo & Phân tích' : 'Analytics & Reports'}
          title={vi ? 'Thống kê điểm danh' : 'Attendance statistics'}
        />

        <Panel variant="card">
          <PanelBody className="p-5">
            <form
              className="flex flex-wrap items-end gap-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const params = new URLSearchParams();
                if (finalized) params.set('finalized', '1');
                for (const key of ['from', 'until', 'sessionId', 'code']) {
                  const value = String(data.get(key) ?? '');
                  if (!String(value).trim()) continue;
                  if (key === 'from' || key === 'until') {
                    const date = new Date(value + 'T00:00:00+07:00');
                    if (key === 'until') date.setUTCDate(date.getUTCDate() + 1);
                    params.set(key, date.toISOString());
                  } else params.set(key, String(value).trim());
                }
                setReport(undefined);
                setFailure(null);
                setQuery(params);
              }}
            >
              <label className="grid gap-1.5 text-xs font-medium text-muted">
                {vi ? 'Phạm vi' : 'Scope'}
                <select
                  className="h-9 rounded-xl border border-line bg-surface px-3 text-ink"
                  value={finalized ? 'finalized' : 'all'}
                  onChange={(e) => setFinalized(e.target.value === 'finalized')}
                >
                  <option value="all">
                    {vi ? 'Tất cả phiên đã mở' : 'All started sessions'}
                  </option>
                  <option value="finalized">
                    {vi
                      ? 'Phiên đã chốt (thử nghiệm)'
                      : 'Finalized (experimental)'}
                  </option>
                </select>
              </label>
              {['from', 'until', 'sessionId', 'code'].map((name, i) => (
                <label
                  key={name}
                  className="grid min-w-[160px] flex-1 gap-1.5 text-[12px] font-medium text-muted"
                >
                  {fields[i]}
                  <input
                    type={i < 2 ? 'date' : i === 2 ? 'number' : 'text'}
                    min={i === 2 ? 1 : undefined}
                    required={finalized && i < 2}
                    name={name}
                    className="h-9 rounded-xl border border-line bg-surface-subtle/50 px-3 text-[13.5px] text-ink transition-colors focus:border-accent focus:bg-surface focus:outline-none"
                  />
                </label>
              ))}
              <button className="h-9 rounded-xl bg-accent px-4 text-[13.5px] font-medium text-white shadow-xs transition hover:bg-accent-strong">
                {vi ? 'Xem báo cáo' : 'Apply'}
              </button>
            </form>
          </PanelBody>
        </Panel>

        {query.has('finalized') ? (
          <FinalizedReport key={query.toString()} query={query} vi={vi} />
        ) : !report ? (
          <Panel variant="card">
            {failure ? (
              <ErrorState
                description={
                  failure === AttendanceAnalyticsErrorCode.LIMIT_EXCEEDED
                    ? vi
                      ? 'Quá nhiều lượt điểm danh tạm thời. Hãy thu hẹp khoảng ngày hoặc lọc theo phiên, người dùng.'
                      : 'Too many provisional records. Narrow the date range or filter by session or user.'
                    : failure === AttendanceSessionErrorCode.RECORD_UNAVAILABLE
                      ? t('sessions.error.recordUnavailable')
                      : failure ===
                          AttendanceSessionErrorCode.INVALID_TIME_RANGE
                        ? t('sessions.error.invalidTimeRange')
                        : vi
                          ? 'Không tải được báo cáo'
                          : 'Report unavailable'
                }
              />
            ) : (
              <LoadingState />
            )}
          </Panel>
        ) : (
          <>
            <p className="text-[13px] text-muted">
              {report.provisional && (
                <span className="mr-2 inline-flex rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning">
                  {vi ? 'Tạm tính' : 'Provisional'}
                </span>
              )}
              {vi
                ? 'Mỗi người trong một phiên đã mở được tính một lượt. Tham dự gồm có mặt và đi muộn. Hoàn thành tính thêm vắng có phép.'
                : 'One entry per participant per started session. Attendance includes late arrivals. Completion also includes excused absences.'}
            </p>

            <dl className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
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
                  className="rounded-2xl border border-line bg-surface p-4.5 shadow-panel"
                >
                  <dt className="flex items-center gap-2 text-[12.5px] font-medium text-muted">
                    <span
                      aria-hidden="true"
                      className={`size-1.5 rounded-full ${metricDotClass(i)}`}
                    />
                    {labels[i]}
                  </dt>
                  <dd className="mt-3 font-display text-[26px] leading-none font-semibold tracking-[-0.03em] tabular-nums text-ink">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            <Panel variant="card">
              <PanelHeader
                title={vi ? 'Danh sách vắng đã chốt' : 'Finalized absences'}
                subtitle={
                  vi
                    ? 'Vắng / tổng đã chốt · Có phép · Chờ duyệt · Chưa điểm danh · Tạm tính khác'
                    : 'Absent / finalized · Excused · Pending · Unmarked · Other provisional'
                }
                action={
                  <label className="flex items-center gap-2 text-[12.5px] font-medium text-muted">
                    {vi
                      ? 'Số lần vắng đã chốt tối thiểu'
                      : 'Minimum finalized absences'}
                    <input
                      type="number"
                      min="0"
                      className="h-8 w-18 rounded-lg border border-line bg-surface-subtle/50 px-2.5 font-mono text-sm text-ink focus:border-accent focus:bg-surface focus:outline-none"
                      value={threshold}
                      onChange={(e) =>
                        setThreshold(Math.max(0, Number(e.target.value)))
                      }
                    />
                  </label>
                }
              />
              <PanelBody className="divide-y divide-line/80">
                {report.absences
                  ?.filter((row) => row.absent.length >= threshold)
                  .map((row) => (
                    <div
                      key={row.code}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[13px] transition-colors hover:bg-surface-subtle/40"
                    >
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[12.5px]">
                        <strong className="font-sans font-medium text-ink">
                          {row.code}
                        </strong>
                        <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[11.5px] font-medium text-danger">
                          {row.absent.length}/{row.total}
                        </span>
                        <span className="text-xs text-muted">
                          · {row.excused} · {row.pending} · {row.unmarked} ·{' '}
                          {row.provisional}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {row.absent.map((id) => (
                          <Link
                            className="rounded-lg border border-line bg-surface px-2 py-0.5 font-mono text-xs text-muted transition-colors hover:bg-surface-subtle hover:text-ink"
                            key={id}
                            to={'/sessions/' + id}
                          >
                            #{id}
                          </Link>
                        ))}
                      </div>
                    </div>
                  ))}
              </PanelBody>
            </Panel>
          </>
        )}
      </div>
    </ScrollArea>
  );
}
