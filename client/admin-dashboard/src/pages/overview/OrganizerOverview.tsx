import { Link } from 'react-router-dom';
import { serverNow } from '@gps-attendance/shared';
import {
  MdAdd,
  MdArrowForward,
  MdEventBusy,
  MdHourglassEmpty,
  MdPlayCircleOutline,
  MdToday,
} from 'react-icons/md';

import SessionTable from '../../components/SessionTable';
import { ScrollArea } from '../../components/layout/ScrollArea';
import { Panel, PanelHeader } from '../../components/ui/Panel';
import { useAttendanceSessions } from '../../hooks/useAttendanceSessions';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from '../../hooks/useTranslation';
import { ROUTE_PATHS } from '../../routes/paths';
import { buildGreeting } from '../../utils/greeting';
import {
  countSessionsByStatus,
  countSessionsOpenedOn,
  sortSessionsByOpenAtDesc,
} from '../../utils/session-summary';

// Chỉ vài dòng gần nhất; danh sách đầy đủ nằm ở trang "Phiên điểm danh".
const RECENT_SESSION_LIMIT = 3;

type StatProps = {
  label: string;
  value: number | null;
  icon: typeof MdPlayCircleOutline;
  className?: string;
  /** Nhấn màu nhẹ khi ô này cần chú ý (vd: đang có phiên mở). */
  highlight?: boolean;
};

/** Ô phẳng sáng tối giản, hỗ trợ đầy đủ light/dark. */
const Stat = ({
  label,
  value,
  icon: Icon,
  className = '',
  highlight,
}: StatProps) => (
  <div
    className={`flex flex-col justify-between gap-5 rounded-2xl border p-4 shadow-panel transition-shadow duration-200 hover:shadow-[var(--shadow-float)] ${
      highlight
        ? 'border-positive/30 bg-positive-soft/50 text-ink'
        : 'border-line bg-surface text-ink'
    } ${className}`}
  >
    <dt className="flex items-center justify-between gap-2 text-[13px] font-medium text-muted">
      <span className="flex items-center gap-2">
        {highlight && (
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-positive"
          />
        )}
        {label}
      </span>
      <Icon
        aria-hidden="true"
        className={`size-[17px] ${highlight ? 'text-positive' : 'text-muted-soft'}`}
      />
    </dt>
    <dd className="font-display text-3xl leading-none font-semibold tracking-[-0.03em] tabular-nums text-ink">
      {value === null ? '—' : value.toLocaleString()}
    </dd>
  </div>
);

/** Ô chừa sẵn cho chỉ số chưa có API: chỉ có nét đứt, không số liệu. */
const ReservedStat = ({
  label,
  className = '',
}: {
  label: string;
  className?: string;
}) => (
  <div
    className={`flex items-center justify-between rounded-xl border border-dashed border-line bg-surface-subtle/40 px-4 py-3 text-[13px] text-muted-soft ${className}`}
  >
    <dt>{label}</dt>
    <dd aria-hidden="true" className="font-mono">
      —
    </dd>
  </div>
);

export const OrganizerOverview = () => {
  const { t } = useTranslation();
  const { user } = useAuth();

  const { sessions, isLoading, error, reload } = useAttendanceSessions({
    scope: 'created-by-me',
  });

  const counts = countSessionsByStatus(sessions);
  const recentSessions = sortSessionsByOpenAtDesc(sessions).slice(
    0,
    RECENT_SESSION_LIMIT,
  );
  const hasSummaryData = !isLoading && !error;
  const todayCount = countSessionsOpenedOn(sessions, new Date(serverNow()));

  return (
    <ScrollArea className="p-5 md:p-8">
      <div className="mx-auto w-full max-w-[1080px] space-y-7">
        {/* Clean Editorial Header */}
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[12px] font-medium text-muted-soft">
              {t('dashboard.organizer.eyebrow')}
            </p>
            <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-ink md:text-[26px]">
              {buildGreeting(t, user?.fullname)}
            </h1>
          </div>

          <Link
            to={ROUTE_PATHS.attendanceSessionCreate}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-[13.5px] font-medium text-white shadow-xs transition hover:bg-accent-strong"
          >
            <MdAdd aria-hidden="true" className="text-[17px]" />
            {t('dashboard.createSession')}
          </Link>
        </header>

        <dl className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          {/* Điểm nhấn sáng nhẹ: Today's Sessions */}
          <div className="flex min-h-[156px] flex-col justify-between rounded-2xl border border-accent/20 bg-accent-soft/75 p-5 shadow-panel">
            <dt className="flex items-center justify-between text-[13px] font-medium text-accent-strong">
              <span>{t('summary.todaySessions')}</span>
              <MdToday aria-hidden="true" className="size-[18px] opacity-80" />
            </dt>
            <dd className="font-display text-5xl leading-none font-semibold tracking-[-0.04em] tabular-nums text-ink">
              {hasSummaryData ? todayCount : '—'}
            </dd>
          </div>

          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-6">
            <Stat
              className="lg:col-span-2"
              label={t('summary.openSessions')}
              value={hasSummaryData ? counts.open : null}
              icon={MdPlayCircleOutline}
              highlight={hasSummaryData && counts.open > 0}
            />
            <Stat
              className="lg:col-span-2"
              label={t('summary.pendingSessions')}
              value={hasSummaryData ? counts.pending : null}
              icon={MdHourglassEmpty}
            />
            <Stat
              className="col-span-2 lg:col-span-2"
              label={t('summary.closedSessions')}
              value={hasSummaryData ? counts.closed : null}
              icon={MdEventBusy}
            />
            <ReservedStat
              className="lg:col-span-3"
              label={t('summary.attendanceRate')}
            />
            <ReservedStat
              className="lg:col-span-3"
              label={t('summary.attendanceRecords')}
            />
          </div>
        </dl>

        <Panel variant="card">
          <PanelHeader
            title={t('dashboard.mySessionsTitle')}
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
      </div>
    </ScrollArea>
  );
};
