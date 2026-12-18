import type { SessionStatus } from '@gps-attendance/shared';

import {
  SESSION_STATUS_LABEL_KEYS,
  SESSION_STATUS_ORDER,
} from '../../config/session-status';
import { useTranslation } from '../../hooks/useTranslation';
import { EmptyState } from './DataState';

const statusBarClass: Record<SessionStatus, string> = {
  open: 'bg-positive',
  pending: 'bg-warning',
  closed: 'bg-muted-soft',
  cancelled: 'bg-danger',
};

type StatusDistributionProps = {
  /** Số phiên theo từng trạng thái, tính từ dữ liệu API trả về. */
  counts: Record<SessionStatus, number>;
};

export const StatusDistribution = ({ counts }: StatusDistributionProps) => {
  const { t } = useTranslation();

  const total = SESSION_STATUS_ORDER.reduce(
    (sum, status) => sum + counts[status],
    0,
  );

  if (total === 0) {
    return <EmptyState description={t('sessions.empty')} />;
  }

  return (
    <div className="space-y-5 px-5 py-5">
      {/* Minimal segmented proportion bar */}
      <div
        aria-hidden="true"
        className="flex h-2 w-full gap-1 overflow-hidden rounded-full bg-surface-subtle"
      >
        {SESSION_STATUS_ORDER.map((status) => {
          const count = counts[status];
          if (count === 0) return null;
          const percent = (count / total) * 100;
          return (
            <div
              key={status}
              className={`h-full rounded-full ${statusBarClass[status]}`}
              style={{ width: `${percent}%` }}
            />
          );
        })}
      </div>

      {/* Clean horizontal list */}
      <ul className="divide-y divide-line/70">
        {SESSION_STATUS_ORDER.map((status) => {
          const count = counts[status];
          const percent = Math.round((count / total) * 100);

          return (
            <li
              key={status}
              className="flex items-center justify-between gap-3 py-2.5 text-[13px] first:pt-0 last:pb-0"
            >
              <span className="flex items-center gap-2.5 text-ink">
                <span
                  aria-hidden="true"
                  className={`size-2 rounded-full ${statusBarClass[status]}`}
                />
                {t(SESSION_STATUS_LABEL_KEYS[status])}
              </span>

              <span className="font-mono text-[12.5px] tabular-nums text-muted">
                <span className="font-medium text-ink">
                  {count.toLocaleString()}
                </span>
                <span className="ml-2 text-muted-soft">{percent}%</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
