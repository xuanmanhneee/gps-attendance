import { useEffect, useState } from 'react';
import type { AttendanceOperations } from '@gps-attendance/shared';
import { httpClient } from '../../api/http';
import { useLocale } from '../../hooks/useLocale';
import {
  MdEventBusy,
  MdEventNote,
  MdHourglassEmpty,
  MdPlayCircleOutline,
} from 'react-icons/md';

import SessionTable from '../../components/SessionTable';
import { PageHeading } from '../../components/ui/PageHeading';
import { Panel, PanelHeader } from '../../components/ui/Panel';
import { StatusDistribution } from '../../components/ui/StatusDistribution';
import { SummaryCard } from '../../components/ui/SummaryCard';
import { ScrollArea } from '../../components/layout/ScrollArea';
import { useAttendanceSessions } from '../../hooks/useAttendanceSessions';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from '../../hooks/useTranslation';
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
    <ScrollArea className="p-4 md:p-6">
      <PageHeading title={buildGreeting(t, user?.fullname)} />

      <section
        aria-label={t('dashboard.admin.eyebrow')}
        className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4 md:gap-5"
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

      <div
        className={
          showDistribution
            ? 'grid items-start gap-5 min-[1400px]:grid-cols-[minmax(0,1fr)_320px]'
            : ''
        }
      >
        <Panel variant="card">
          <PanelHeader title={t('dashboard.recentSessionsTitle')} />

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
        .getFresh<AttendanceOperations>('/v0/attendance-sessions/operations')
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
      <p role="alert">
        {vi ? 'Không lấy được số liệu vận hành' : 'Monitoring unavailable'}
      </p>
    );
  const { scheduler, attempts } = data;
  return (
    <section className="mt-5 rounded-2xl border border-line bg-surface p-5 text-sm">
      <details>
        <summary className="cursor-pointer font-medium">
          {vi ? 'Vận hành từ khi khởi động' : 'Operations since startup'}
        </summary>
        <p>
          API · {data.requests}{' '}
          {vi ? 'yêu cầu, trung bình' : 'requests, average'} {data.meanMs} ms
        </p>
        <p>
          {scheduler && (
            <>
              Redis · {scheduler.queued} {vi ? 'tác vụ, đến hạn' : 'jobs, due'}{' '}
              {scheduler.due} · {vi ? 'Lần chạy lỗi' : 'Failed runs'}{' '}
              {scheduler.failures}
            </>
          )}
        </p>
        <p>
          {vi ? 'Từ chối theo lý do trên' : 'Rejections by reason across'}{' '}
          {attempts} {vi ? 'lượt' : 'attempts'} ·{' '}
          {Object.entries(data.rejected)
            .map(
              ([key, n]) => key + ' ' + ((100 * n) / attempts).toFixed(1) + '%',
            )
            .join(' · ') || '0%'}
        </p>
      </details>
      {!scheduler && (
        <p role="alert">
          {vi ? 'Kiểm tra kết nối Redis' : 'Check Redis connection'}
        </p>
      )}
      {!!scheduler?.retrying.length && (
        <p role="alert">
          {vi
            ? 'Kiểm tra Redis, PostgreSQL và nhật ký tác vụ đang thử lại'
            : 'Check Redis, PostgreSQL and retry logs'}{' '}
          · {scheduler.retrying.join(', ')}
        </p>
      )}
      {data.overdue.length > 0 && (
        <p role="alert" className="font-bold text-amber-700">
          {vi
            ? 'Quá hạn ghi kết quả. Kiểm tra Redis và đối soát danh sách phiên '
            : 'Overdue flush. Check Redis and reconcile rosters for sessions '}
          {data.overdue.join(', ')}
        </p>
      )}
    </section>
  );
}
