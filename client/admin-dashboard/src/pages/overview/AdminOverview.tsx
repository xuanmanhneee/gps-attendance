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
import { DataState } from '../../components/ui/DataState';
import { PageHeading } from '../../components/ui/PageHeading';
import { Panel, PanelHeader } from '../../components/ui/Panel';
import { StatusDistribution } from '../../components/ui/StatusDistribution';
import { SummaryCard } from '../../components/ui/SummaryCard';
import { UnavailableMetricsPanel } from '../../components/ui/UnavailableMetricsPanel';
import { useAttendanceSessions } from '../../hooks/useAttendanceSessions';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from '../../hooks/useTranslation';
import { buildGreeting } from '../../utils/greeting';
import {
  countSessionsByStatus,
  sortSessionsByOpenAtDesc,
} from '../../utils/session-summary';

const RECENT_SESSION_LIMIT = 5;

/**
 * Dashboard cho vai trò admin.
 *
 * Chỉ số lấy từ `GET /v0/attendance-sessions` — API duy nhất hiện có nguồn dữ
 * liệu cho dashboard. Các chỉ số user/unit/tag chưa có API nên được liệt kê
 * riêng ở trạng thái "chưa có nguồn dữ liệu".
 */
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

  return (
    <>
      <PageHeading
        eyebrow={t('dashboard.admin.eyebrow')}
        title={buildGreeting(t, user?.fullname)}
        description={t('dashboard.admin.description')}
      />

      <Operations />
      <section
        aria-label={t('dashboard.admin.eyebrow')}
        className="mb-7 grid grid-cols-2 gap-3.5 lg:grid-cols-4"
      >
        <SummaryCard
          label={t('summary.totalSessions')}
          value={hasSummaryData ? sessions.length : null}
          note={t('summary.totalSessionsNote')}
          icon={MdEventNote}
          tone="accent"
        />
        <SummaryCard
          label={t('summary.openSessions')}
          value={hasSummaryData ? counts.open : null}
          note={t('summary.statusNote')}
          icon={MdPlayCircleOutline}
          tone="positive"
        />
        <SummaryCard
          label={t('summary.pendingSessions')}
          value={hasSummaryData ? counts.pending : null}
          note={t('summary.statusNote')}
          icon={MdHourglassEmpty}
          tone="warning"
        />
        <SummaryCard
          label={t('summary.closedSessions')}
          value={hasSummaryData ? counts.closed : null}
          note={t('summary.statusNote')}
          icon={MdEventBusy}
          tone="neutral"
        />
      </section>

      <div className="grid items-start gap-[18px] lg:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.95fr)]">
        <Panel>
          <PanelHeader
            title={t('dashboard.recentSessionsTitle')}
            subtitle={t('dashboard.recentSessionsSubtitle.admin')}
          />

          <SessionTable
            sessions={recentSessions}
            isLoading={isLoading}
            error={error}
            onRetry={reload}
          />
        </Panel>

        <div className="grid gap-[18px]">
          <Panel>
            <PanelHeader
              title={t('dashboard.sessionsByStatusTitle')}
              subtitle={t('dashboard.sessionsByStatusSubtitle')}
            />

            {isLoading ? (
              <DataState variant="loading" title={t('common.loading')} />
            ) : error ? (
              <DataState
                variant="error"
                title={t('common.errorTitle')}
                description={t('sessions.loadError')}
                onRetry={reload}
                retryLabel={t('common.retry')}
              />
            ) : (
              <StatusDistribution counts={counts} />
            )}
          </Panel>

          <Panel>
            <PanelHeader
              title={t('dashboard.unavailableTitle')}
              subtitle={t('dashboard.unavailableSubtitle')}
            />

            <UnavailableMetricsPanel
              itemLabelKeys={['summary.totalUsers', 'summary.units']}
            />
          </Panel>
        </div>
      </div>
    </>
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
    <section className="mb-5 rounded-xl border border-line bg-surface p-4 text-sm">
      <h2 className="font-bold">
        {vi ? 'Vận hành từ khi khởi động' : 'Operations since startup'}
      </h2>
      <p>
        API · {data.requests} {vi ? 'yêu cầu, trung bình' : 'requests, average'}{' '}
        {data.meanMs} ms
      </p>
      <p>
        Redis ·{' '}
        {scheduler ? (
          <>
            {scheduler.queued} {vi ? 'tác vụ, đến hạn' : 'jobs, due'}{' '}
            {scheduler.due} · {vi ? 'Lần chạy lỗi' : 'Failed runs'}{' '}
            {scheduler.failures}
          </>
        ) : vi ? (
          'Kiểm tra kết nối Redis'
        ) : (
          'Check Redis connection'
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
