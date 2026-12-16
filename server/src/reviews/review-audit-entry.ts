import { AuditAction, AuditEntityType } from '@gps-attendance/shared';
import type { AttendanceReviewHistoryEntry } from './attendance-review.model';

export function reviewAuditEntry(entry: AttendanceReviewHistoryEntry) {
  const entityId = `${entry.sessionId}:${entry.userId}`;
  return {
    createdAt: entry.resolvedAt,
    reviewKey: entityId,
    entityType: AuditEntityType.ATTENDANCE_RECORD,
    entityId,
    action: AuditAction.REVIEW_RESOLVED,
    actorId: entry.resolverId,
    reason: entry.reason?.slice(0, 500),
    oldValue: { status: entry.previousStatus },
    newValue: { status: entry.resolvedStatus },
    metadata: {
      decision: entry.decision,
      reasons: entry.reasons,
      ...(entry.reviewId && { reviewId: entry.reviewId }),
      ...(entry.decision === 'approve' &&
        entry.confirmedInPerson && { confirmedInPerson: true }),
    },
  };
}
