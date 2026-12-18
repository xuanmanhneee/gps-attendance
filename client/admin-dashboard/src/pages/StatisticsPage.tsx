import { Link } from 'react-router-dom';
import { FinalizedReport } from '../components/sessions/FinalizedReport';
import {
  AttendanceAnalyticsErrorCode,
  ApiError,
  type AttendanceWhere,
  type AttendanceAnalyticsResult,
} from '@gps-attendance/shared';
import { reportDates, reportWhere } from './statistics-filters';
import { useTranslation } from '../hooks/useTranslation';
import { useEffect, useState } from 'react';
import { attendanceSessionsApi } from '../api/attendance-sessions.api';
import { useLocale } from '../hooks/useLocale';
import { ScrollArea } from '../components/layout/ScrollArea';
import { PageHeading } from '../components/ui/PageHeading';
import { Panel, PanelBody, PanelHeader } from '../components/ui/Panel';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/ui/DataState';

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

const totals = {
  total: true,
  present: true,
  late: true,
  excused: true,
  absent: true,
  pending: true,
  unmarked: true,
  attendanceRate: true,
  completionRate: true,
} as const;
const absenceMeasures = {
  finalizedTotal: true,
  finalizedAbsent: true,
  finalizedExcused: true,
  pending: true,
  unmarked: true,
  provisionalCount: true,
  absentSessionIds: true,
} as const;
const groupBy = { userCode: true } as const;
const pageSize = 100;

function ReportError({ error, vi }: { error: unknown; vi: boolean }) {
  const { t } = useTranslation();
  const code = error instanceof ApiError ? error.code : null;
  return (
    <ErrorState
      description={
        code === AttendanceAnalyticsErrorCode.RECORD_UNAVAILABLE
          ? t('sessions.error.recordUnavailable')
          : code === AttendanceAnalyticsErrorCode.LIMIT_EXCEEDED
            ? vi
              ? 'Vượt giới hạn thống kê. Hãy thu hẹp khoảng ngày hoặc lọc theo phiên, người dùng.'
              : 'Report limit exceeded. Narrow the dates or filter by session or user.'
            : code === AttendanceAnalyticsErrorCode.INVALID_QUERY
              ? vi
                ? 'Kiểm tra lại bộ lọc.'
                : 'Check the filters.'
              : vi
                ? 'Không tải được báo cáo'
                : 'Report unavailable'
      }
    />
  );
}

export default function StatisticsPage() {
  const vi = useLocale().locale === 'vi';
  const [dates] = useState(() => reportDates(Date.now()));
  const [query, setQuery] = useState(() => ({
    finalized: false,
    where: reportWhere(dates),
  }));
  const { where, finalized } = query;
  const [summary, setSummary] =
    useState<AttendanceAnalyticsResult<typeof totals>>();
  const [failure, setFailure] = useState<unknown>();
  const report = summary?.rows[0];

  useEffect(() => {
    if (finalized || !where) return;
    let active = true;
    attendanceSessionsApi
      .analytics({ scope: 'all', where, select: totals })
      .then((data) => {
        if (active) setSummary(data);
      })
      .catch((error: unknown) => {
        if (active) setFailure(error);
      });
    return () => {
      active = false;
    };
  }, [finalized, where]);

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
                const value = (name: string) =>
                  String(data.get(name) ?? '').trim();
                setSummary(undefined);
                setFailure(undefined);
                setQuery({
                  finalized: value('scope') === 'finalized',
                  where: reportWhere(
                    { from: value('from'), until: value('until') },
                    value('sessionId'),
                    value('code'),
                  ),
                });
              }}
            >
              <label className="grid gap-1.5 text-xs font-medium text-muted">
                {vi ? 'Phạm vi' : 'Scope'}
                <select
                  className="h-9 rounded-xl border border-line bg-surface px-3 text-ink"
                  name="scope"
                >
                  <option value="all">
                    {vi ? 'Phiên đã mở' : 'Started sessions'}
                  </option>
                  <option value="finalized">
                    {vi ? 'Phiên đã chốt' : 'Finalized'}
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
                    defaultValue={
                      name === 'from'
                        ? dates.from
                        : name === 'until'
                          ? dates.until
                          : undefined
                    }
                    max={i === 2 ? 2147483647 : undefined}
                    maxLength={i === 3 ? 100 : undefined}
                    name={name}
                    className="h-9 rounded-xl border border-line bg-surface-subtle/50 px-3 text-[13.5px] text-ink transition-colors focus:border-accent focus:bg-surface focus:outline-none"
                  />
                </label>
              ))}
              <button className="h-9 rounded-xl bg-accent px-4 text-[13.5px] font-medium text-white shadow-xs transition hover:bg-accent-strong">
                {vi ? 'Xem báo cáo' : 'Apply'}
              </button>
            </form>
            <p className="mt-2 text-xs text-muted">
              {vi
                ? 'Theo giờ Việt Nam, tối đa 366 ngày. Xóa cả hai ngày để tra riêng theo mã phiên.'
                : 'Vietnam time, up to 366 days. Clear both dates to search by session ID alone.'}
            </p>
          </PanelBody>
        </Panel>

        {!where ? (
          <ErrorState
            description={
              vi
                ? 'Chọn khoảng ngày hợp lệ tối đa 366 ngày hoặc chỉ nhập mã phiên.'
                : 'Choose a valid range up to 366 days or enter a session ID without dates.'
            }
          />
        ) : finalized ? (
          <FinalizedReport key={JSON.stringify(where)} where={where} vi={vi} />
        ) : !report ? (
          <Panel variant="card">
            {failure !== undefined ? (
              <ReportError error={failure} vi={vi} />
            ) : (
              <LoadingState />
            )}
          </Panel>
        ) : (
          <>
            <p className="text-[13px] text-muted">
              {summary?.provisional && (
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

            <Absences where={where} vi={vi} />
          </>
        )}
      </div>
    </ScrollArea>
  );
}

function Absences({ where, vi }: { where: AttendanceWhere; vi: boolean }) {
  const [threshold, setThreshold] = useState(1);
  const [skip, setSkip] = useState(0);
  const [data, setData] =
    useState<
      AttendanceAnalyticsResult<typeof absenceMeasures, typeof groupBy>
    >();
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    let active = true;
    setData(undefined);
    setError(undefined);
    attendanceSessionsApi
      .analytics({
        scope: 'all',
        where,
        select: absenceMeasures,
        groupBy,
        having: { finalizedAbsent: { gte: threshold } },
        take: pageSize,
        skip,
      })
      .then((result) => {
        if (active) setData(result);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason);
      });
    return () => {
      active = false;
    };
  }, [where, threshold, skip]);
  return (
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
              onChange={(e) => {
                setThreshold(Math.max(0, Math.floor(Number(e.target.value))));
                setSkip(0);
              }}
            />
          </label>
        }
      />
      <PanelBody className="divide-y divide-line/80">
        {error !== undefined ? (
          <ReportError error={error} vi={vi} />
        ) : !data ? (
          <LoadingState />
        ) : !data.rows.length ? (
          <EmptyState />
        ) : (
          data.rows.map((row) => (
            <div
              key={row.userCode}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[13px] transition-colors hover:bg-surface-subtle/40"
            >
              <div className="flex flex-wrap items-center gap-2 font-mono text-[12.5px]">
                <strong className="font-sans font-medium text-ink">
                  {row.userCode}
                </strong>
                <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[11.5px] font-medium text-danger">
                  {row.finalizedAbsent}/{row.finalizedTotal}
                </span>
                <span className="text-xs text-muted">
                  · {row.finalizedExcused} · {row.pending} · {row.unmarked} ·{' '}
                  {row.provisionalCount}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {row.absentSessionIds.map((id) => (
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
          ))
        )}
        {data && (skip > 0 || data.hasMore) && (
          <div className="flex justify-end gap-4 p-4 text-sm">
            <button
              disabled={!skip}
              className="disabled:opacity-40"
              onClick={() => setSkip(skip - pageSize)}
            >
              {vi ? 'Trước' : 'Previous'}
            </button>
            <span>{skip / pageSize + 1}</span>
            {data.hasMore && skip >= 10000 ? (
              <span>
                {vi
                  ? 'Thu hẹp bộ lọc để xem thêm.'
                  : 'Narrow filters to see more.'}
              </span>
            ) : (
              <button
                disabled={!data.hasMore}
                className="disabled:opacity-40"
                onClick={() => setSkip(skip + pageSize)}
              >
                {vi ? 'Sau' : 'Next'}
              </button>
            )}
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}
