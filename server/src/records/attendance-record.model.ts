import {
  AttendanceStatus,
  AttendanceValidationReason,
} from '@gps-attendance/shared';

export interface Correction {
  sessionId: number;
  userId: number;
  actorId: number;
  reason: string;
  status: AttendanceStatus;
  at: string;
  key: string;
}

export interface AttendanceRecord {
  changes?: (Correction & { previous: AttendanceStatus })[];
  reviewed?: { actorId: number; at: string; status: AttendanceStatus };
  review?: {
    reasons: AttendanceValidationReason[];
    reason?: string;
    reviewId?: string;
    confirmedInPerson?: boolean;
  };
  sessionId: number;
  userId: number;
  status: AttendanceStatus;
  checkedInAt: Date | null; // null nếu absent
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  updatedAt: Date;
  updateBy: number | null;
}

export interface MarkPresentInput {
  closeAt?: Date;
  sessionId: number;
  userId: number;
  checkedInAt: Date;
  latitude: number;
  longitude: number;
  accuracy: number;
  updateBy: number;
}
