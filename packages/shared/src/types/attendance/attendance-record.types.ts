// attendance-record.types.ts
import type { UserResponse } from '../users';
import type { AttendanceValidationReason } from './attendance-check-in.types';

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface AttendanceParticipantResponse {
  user: UserResponse & { id?: number };
  reviewState?: 'pending' | 'unmarked' | 'locked';
  status: AttendanceStatus;
  checkedInAt: string | null;
  updatedAt: string;
}

export interface CorrectAttendanceRequest {
  status: AttendanceStatus;
  reason: string;
}

export function attendanceBucket(
  row: Pick<AttendanceParticipantResponse, 'status' | 'reviewState'>,
) {
  return row.status === 'absent' &&
    (row.reviewState === 'pending' || row.reviewState === 'unmarked')
    ? row.reviewState
    : row.status;
}

export function attendanceSummary(
  rows: Pick<AttendanceParticipantResponse, 'status' | 'reviewState'>[],
) {
  const counts = {
    total: rows.length,
    present: 0,
    late: 0,
    absent: 0,
    excused: 0,
    pending: 0,
    unmarked: 0,
  };
  for (const row of rows) counts[attendanceBucket(row)]++;
  return { ...counts, ...attendanceRates(counts) };
}

export function attendanceRates(counts: {
  present: number;
  late: number;
  excused: number;
  total: number;
}) {
  const attended = counts.present + counts.late;
  return {
    attendanceRate: counts.total ? attended / counts.total : null,
    completionRate: counts.total
      ? (attended + counts.excused) / counts.total
      : null,
  };
}

export const REVIEW_RESOLUTION_WINDOW_MS = 10 * 60 * 1000;

export type AttendanceReviewDecision = 'approve' | 'reject';

export interface AttendanceReviewCandidateResponse {
  reviewId: string;
  sessionId: number;
  userId: number;
  student: UserResponse;
  device?: { reviewId: string; fingerprint: string; model: string };
  reasons: AttendanceValidationReason[];
}

export interface ResolveAttendanceReviewRequest {
  reviewId: string;
  confirmedInPerson?: boolean;
  decision: AttendanceReviewDecision;
  trustDeviceReviewId?: string;
  reason?: string;
}

export interface AttendanceReviewHistoryResponse {
  id: string;
  session: {
    id: number;
    title: string;
  };
  student: UserResponse;
  decision: AttendanceReviewDecision;
  reasons: AttendanceValidationReason[];
  reason: string | null;
  resolvedAt: string;
}
