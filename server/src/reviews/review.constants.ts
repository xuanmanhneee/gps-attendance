import {
  REVIEW_RESOLUTION_WINDOW_MS,
  type SessionStatus,
} from '@gps-attendance/shared';
export { REVIEW_RESOLUTION_WINDOW_MS };

export function isReviewWindowOpen(
  session: { openAt: Date; closeAt: Date; status: SessionStatus },
  now = Date.now(),
) {
  return (
    session.status !== 'cancelled' &&
    now >= session.openAt.getTime() &&
    now < session.closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS
  );
}
