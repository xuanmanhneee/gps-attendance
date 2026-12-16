import type {
  AttendanceReviewDecision,
  AttendanceStatus,
  AttendanceValidationReason,
} from '@gps-attendance/shared';

import type { AttendanceRecord } from '../records/attendance-record.model';

export interface AttendanceReviewCandidate {
  sessionId: number;
  userId: number;
  reasons: AttendanceValidationReason[];
  device?: {
    registeredDeviceId: number;
    fingerprint: string;
    model: string;
    reviewId: string;
  };
  createdAt: Date;
}

export interface RequestAttendanceReviewInput extends AttendanceReviewCandidate {
  expiresAt: Date;
}

export type RequestAttendanceReviewResult =
  'requested' | 'already-present' | 'locked' | 'record-missing';

export type ResolveAttendanceReviewResult =
  | {
      status: 'resolved';
      record: AttendanceRecord;
      candidate: AttendanceReviewCandidate;
      previousStatus: AttendanceRecord['status'];
    }
  | {
      status:
        'record-missing' | 'locked' | 'not-requested' | 'session-flushing';
    };

export interface AttendanceReviewHistoryEntry {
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

export interface AttendanceReviewHistoryRecord extends AttendanceReviewHistoryEntry {
  id: string;
}
