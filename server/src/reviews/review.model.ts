import type {
  AttendanceReviewDecision,
  AttendanceStatus,
  AttendanceValidationReason,
} from '@gps-attendance/shared';

import type { AttendanceRecord } from '../records/record.model';

export interface ReviewCandidate {
  sessionId: number;
  userId: number;
  reasons: AttendanceValidationReason[];
  device?: {
    registeredDeviceId: number | null;
    fingerprint: string;
    model: string;
    reviewId: string;
  };
  createdAt: Date;
}

export interface RequestReviewInput extends ReviewCandidate {
  expiresAt: Date;
}

export type RequestReviewResult =
  'requested' | 'already-present' | 'locked' | 'record-missing';

export type ResolveReviewResult =
  | {
      status: 'resolved';
      record: AttendanceRecord;
      candidate: ReviewCandidate;
      previousStatus: AttendanceRecord['status'];
    }
  | {
      status:
        | 'device-used'
        | 'record-missing'
        | 'locked'
        | 'not-requested'
        | 'session-flushing';
    };

export interface ReviewHistoryEntry {
  reviewId?: string;
  confirmedInPerson?: boolean;
  resolvedAt: Date;
  sessionId: number;
  userId: number;
  resolverId: number;
  decision: AttendanceReviewDecision;
  reasons: AttendanceValidationReason[];
  reason?: string;
  previousStatus: AttendanceStatus;
  resolvedStatus: AttendanceStatus;
}

export interface ReviewHistoryRecord extends ReviewHistoryEntry {
  id: string;
}
