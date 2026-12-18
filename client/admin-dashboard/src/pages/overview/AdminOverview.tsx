import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AttendanceOperations } from '@gps-attendance/shared';
import {
  MdArrowForward,
  MdBarChart,
  MdErrorOutline,
  MdEventBusy,
  MdEventNote,
  MdExpandMore,
  MdHourglassEmpty,
  MdPlayCircleOutline,
  MdShield,
  MdWarningAmber,
} from 'react-icons/md';

import { httpClient } from '../../api/http';
import SessionTable from '../../components/SessionTable';
import { ScrollArea } from '../../components/layout/ScrollArea';
import { Panel, PanelHeader } from '../../components/ui/Panel';
import { StatusDistribution } from '../../components/ui/StatusDistribution';
import { SummaryCard } from '../../components/ui/SummaryCard';
import { useAttendanceSessions } from '../../hooks/useAttendanceSessions';
import { useAuth } from '../../hooks/useAuth';
import { useLocale } from '../../hooks/useLocale';
import { useTranslation } from '../../hooks/useTranslation';
import { ROUTE_PATHS } from '../../routes/paths';
import { buildGreeting } from '../../utils/greeting';
import {
  countSessionsByStatus,
  sortSessionsByOpenAtDesc,
} from '../../utils/session-summary';

const RECENT_SESSION_LIMIT = 5;

export const AdminOverview = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { sessions, isLoading, error, reload } = useAttendanceSessions();

  const counts = countSessionsByStatus(sessions);
  const recentSessions = sortSessionsByOpenAtDesc(sessions).slice(
    0,
    RECENT_SESSION_LIMIT,
  );
  const hasSummaryData = !isLoading && !error;
  const showDistribution = hasSummaryData && sessions.length > 0;

  return (
    <ScrollArea className="p-5 md:p-8">
      <div className="mx-auto max-w-[1320px] space-y-7">
        {/* Clean Editorial Header */}
        <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="space-y-1">
            <p className="text-[12px] font-medium text-muted-soft">
              {t('dashboard.admin.eyebrow')}
            </p>
            <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-ink md:text-[28px]">
              {buildGreeting(t, user?.fullname)}
            </h1>
            {hasSummaryData && (
              <p className="flex flex-wrap items-center gap-2 pt-0.5 text-[13px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`size-1.5 rounded-full ${
                      counts.open > 0 ? 'bg-positive' : 'bg-muted-soft'
                    }`}
                  />
                  <span className="font-medium tabular-nums text-ink">
                    {counts.open.toLocaleString()}
                  </span>{' '}
                  {t('summary.openSessions').toLowerCase()}
                </span>
                <span aria-hidden="true" className="text-line">
                  ·
                </span>
                <span>
                  <span className="font-medium tabular-nums text-ink">
                    {sessions.length.toLocaleString()}
                  </span>{' '}
                  {t('summary.totalSessions').toLowerCase()}
                </span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={ROUTE_PATHS.attendanceSessions}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-[13px] font-medium text-white shadow-xs transition hover:bg-accent-strong"
            >
              <MdEventNote aria-hidden="true" className="text-[16px]" />
              {t('navigation.attendanceSessions')}
            </Link>
            <Link
              to={ROUTE_PATHS.statistics}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-medium text-ink shadow-xs transition hover:bg-surface-subtle"
            >
              <MdBarChart
                aria-hidden="true"
                className="text-[16px] text-muted"
              />
              {t('navigation.statistics')}
            </Link>
            <Link
              to={ROUTE_PATHS.risk}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-medium text-ink shadow-xs transition hover:bg-surface-subtle"
            >
              <MdShield aria-hidden="true" className="text-[16px] text-muted" />
              {t('navigation.risk')}
            </Link>
          </div>
        </header>

        {/* Minimalist KPI Grid */}
        <section
          aria-label={t('dashboard.admin.eyebrow')}
          className="grid grid-cols-2 gap-3.5 md:gap-4 xl:grid-cols-4"
        >
          <SummaryCard
            label={t('summary.totalSessions')}
            value={hasSummaryData ? sessions.length : null}
            icon={MdEventNote}
            tone="accent"
          />
          <SummaryCard
            label={t('summary.openSessions')}
            value={hasSummaryData ? counts.open : null}
            icon={MdPlayCircleOutline}
            tone="positive"
          />
          <SummaryCard
            label={t('summary.pendingSessions')}
            value={hasSummaryData ? counts.pending : null}
            icon={MdHourglassEmpty}
            tone="warning"
          />
          <SummaryCard
            label={t('summary.closedSessions')}
            value={hasSummaryData ? counts.closed : null}
            icon={MdEventBusy}
            tone="neutral"
          />
        </section>

        {/* Recent Sessions + Status Distribution */}
        <div
          className={
            showDistribution
              ? 'grid items-start gap-5 min-[1320px]:grid-cols-[minmax(0,1fr)_320px]'
              : ''
          }
        >
          <Panel variant="card">
            <PanelHeader
              title={t('dashboard.recentSessionsTitle')}
              action={
                <Link
                  to={ROUTE_PATHS.attendanceSessions}
                  className="inline-flex items-center gap-1 text-[12.5px] font-medium text-muted transition-colors hover:text-ink"
                >
                  {t('navigation.attendanceSessions')}
                  <MdArrowForward aria-hidden="true" className="text-[14px]" />
                </Link>
              }
            />

            <SessionTable
              sessions={recentSessions}
              isLoading={isLoading}
              error={error}
              onRetry={reload}
            />
          </Panel>

          {showDistribution && (
            <Panel variant="card">
              <PanelHeader title={t('dashboard.sessionsByStatusTitle')} />
              <StatusDistribution counts={counts} />
            </Panel>
          )}
        </div>

        <Operations />
      </div>
    </ScrollArea>
  );
};

function Operations() {
  const [data, setData] = useState<AttendanceOperations | null>();
  const vi = useLocale().locale === 'vi';
  useEffect(() => {
    let active = true;
    async function load() {
      const value = await httpClient
        .getFresh<AttendanceOperations>('/v2/attendance-sessions/operations')
        .catch(() => null);
      if (active) setData(value);
    }
    void load();
    const timer = setInterval(load, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  if (data === undefined) return null;
  if (!data)
    return (
      <div
        role="alert"
        className="flex items-center gap-2.5 rounded-2xl border border-danger/20 bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger"
      >
        <MdErrorOutline aria-hidden="true" className="size-4 shrink-0" />
        {vi ? 'Không lấy được số liệu vận hành' : 'Monitoring unavailable'}
      </div>
    );

  const { scheduler, attempts } = data;
  const rejectedEntries = Object.entries(data.rejected);
  const hasAlerts =
    !scheduler ||
    Boolean(scheduler?.retrying.length) ||
    data.overdue.length > 0;

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-panel">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-surface-subtle/50 [&::-webkit-details-marker]:hidden">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[13.5px] font-semibold text-ink">
              {vi ? 'Vận hành từ khi khởi động' : 'Operations since startup'}
            </span>
            <span className="font-mono text-[12px] text-muted-soft">
              API · {data.requests.toLocaleString()} req · {data.meanMs} ms
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${
                hasAlerts
                  ? 'bg-warning-soft text-warning'
                  : 'bg-positive-soft text-positive'
              }`}
            >
              <span className="size-1.5 rounded-full bg-current" />
              {hasAlerts
                ? vi
                  ? 'Cần chú ý'
                  : 'Attention'
                : vi
                  ? 'Ổn định'
                  : 'Healthy'}
            </span>
            <MdExpandMore
              aria-hidden="true"
              className="size-5 text-muted-soft transition-transform duration-200 group-open:rotate-180"
            />
          </div>
        </summary>

        <div className="grid gap-4 border-t border-line bg-surface-subtle/35 p-5 md:grid-cols-3">
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="text-[12px] font-medium text-muted-soft">API</p>
            <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-ink">
              {data.meanMs}{' '}
              <span className="text-xs font-normal text-muted">ms</span>
            </p>
            <p className="mt-1 text-[12px] text-muted">
              {data.requests.toLocaleString()}{' '}
              {vi ? 'yêu cầu, trung bình' : 'requests, average'} {data.meanMs}{' '}
              ms
            </p>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="text-[12px] font-medium text-muted-soft">Redis</p>
            {scheduler ? (
              <>
                <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-ink">
                  {scheduler.queued}{' '}
                  <span className="text-xs font-normal text-muted">
                    {vi ? 'tác vụ' : 'jobs'}
                  </span>
                </p>
                <p className="mt-1 text-[12px] text-muted">
                  {vi ? 'Đến hạn' : 'Due'}{' '}
                  <span className="font-mono font-medium text-ink">
                    {scheduler.due}
                  </span>{' '}
                  · {vi ? 'Lần chạy lỗi' : 'Failed runs'}{' '}
                  <span
                    className={`font-mono font-medium ${
                      scheduler.failures > 0 ? 'text-danger' : 'text-ink'
                    }`}
                  >
                    {scheduler.failures}
                  </span>
                </p>
              </>
            ) : (
              <p className="mt-1.5 text-xs font-medium text-danger">
                {vi ? 'Mất kết nối Redis' : 'Redis disconnected'}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="text-[12px] font-medium text-muted-soft">
              {vi ? 'Từ chối điểm danh' : 'Rejections'}
            </p>
            <p className="mt-1.5 text-[12px] text-muted">
              {vi ? 'Từ chối theo lý do trên' : 'Rejections by reason across'}{' '}
              <span className="font-mono font-medium text-ink">{attempts}</span>{' '}
              {vi ? 'lượt' : 'attempts'}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {rejectedEntries.length > 0 ? (
                rejectedEntries.map(([key, n]) => (
                  <span
                    key={key}
                    className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-ink"
                  >
                    {key}{' '}
                    <span className="text-muted">
                      {attempts > 0 ? ((100 * n) / attempts).toFixed(1) : '0.0'}
                      %
                    </span>
                  </span>
                ))
              ) : (
                <span className="font-mono text-xs font-medium text-positive">
                  0%
                </span>
              )}
            </div>
          </div>
        </div>
      </details>

      {hasAlerts && (
        <div className="space-y-1.5 border-t border-line bg-warning-soft/50 px-5 py-3 text-[13px]">
          {!scheduler && (
            <p
              role="alert"
              className="flex items-center gap-2 font-medium text-danger"
            >
              <MdErrorOutline aria-hidden="true" className="size-4 shrink-0" />
              {vi ? 'Kiểm tra kết nối Redis' : 'Check Redis connection'}
            </p>
          )}
          {!!scheduler?.retrying.length && (
            <p
              role="alert"
              className="flex items-center gap-2 font-medium text-warning"
            >
              <MdWarningAmber aria-hidden="true" className="size-4 shrink-0" />
              <span>
                {vi
                  ? 'Kiểm tra Redis, PostgreSQL và nhật ký tác vụ đang thử lại'
                  : 'Check Redis, PostgreSQL and retry logs'}{' '}
                ·{' '}
                <span className="font-mono">
                  {scheduler.retrying.join(', ')}
                </span>
              </span>
            </p>
          )}
          {data.overdue.length > 0 && (
            <p
              role="alert"
              className="flex items-center gap-2 font-semibold text-warning"
            >
              <MdWarningAmber aria-hidden="true" className="size-4 shrink-0" />
              <span>
                {vi
                  ? 'Quá hạn ghi kết quả. Kiểm tra Redis và đối soát danh sách phiên '
                  : 'Overdue flush. Check Redis and reconcile rosters for sessions '}
                <span className="font-mono">{data.overdue.join(', ')}</span>
              </span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
