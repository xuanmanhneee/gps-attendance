// attendance-record.types.ts
import type { UserResponse } from '../users';

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export type AttendanceHistoryEventType =
  | 'SESSION_CREATED'
  | 'SESSION_ASSIGNED'
  | 'CHECK_IN_ATTEMPT'
  | 'GPS_VALIDATED'
  | 'GPS_REVIEW'
  | 'GPS_REJECTED'
  | 'DEVICE_REJECTED'
  | 'ATTEMPT_REJECTED'
  | 'REVIEW_DECISION'
  | 'RECORD_UPDATED';

export interface AttendanceHistoryEventDto {
  id: number;
  sessionId: number;
  userId: number;
  attemptId?: number | null;
  sessionTitle: string;
  eventType: AttendanceHistoryEventType;
  status: AttendanceStatus | null;
  attemptResult: 'APPROVED' | 'REVIEW' | 'REJECTED' | null;
  reasons: string[];
  reviewReason?: string | null;
  note: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface AttendanceParticipantResponse {
  user: UserResponse & { id: number };
  status: AttendanceStatus;
  checkedInAt: string | null;
  checkinAt?: string | null;
  updatedAt: string;
  unitName?: string | null;
  distanceMeters?: number | null;
  deviceId?: string | null;
  note?: string | null;
}

export interface StudentAttendanceHistoryItemDto {
  id: number;
  sessionId: number;
  sessionTitle: string;
  courseSection?: {
    id: number;
    code: string;
    course: { code: string; name: string };
  } | null;
  location?: {
    building: { id: number; code: string; name: string } | null;
    room: {
      id: number;
      code: string;
      name: string;
      floor: string | null;
    } | null;
  } | null;
  sessionStatus: 'open' | 'pending' | 'closed' | 'cancelled';
  openAt: string;
  closeAt: string;
  radius: number;
  sessionLatitude: number;
  sessionLongitude: number;
  status: 'present' | 'absent' | 'late' | 'excused';
  checkedInAt: string | null;
  deviceId: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  distanceMeters: number | null;
  attemptResult?: 'APPROVED' | 'REVIEW' | 'REJECTED' | null;
  attemptReasons?: string[];
  attemptReviewedAt?: string | null;
  attemptReviewNote?: string | null;
}

export interface StudentAttendanceSummary {
  totalSessions: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  attendanceRate: number;
  upcomingSessions: number;
  needsAttentionCount: number;
}

export interface SendAbsenceAlertsRequest {
  userIds: number[];
}

export interface SectionAbsenceAlertCandidate {
  userId: number;
  studentCode: string;
  fullname: string;
  absentCount: number;
  hasVerifiedEmail: boolean;
}

export interface SendAbsenceAlertsResult {
  selectedStudentCount: number;
  eligibleStudentCount: number;
  sentStudentEmailCount: number;
  sentAdminEmailCount: number;
  skippedStudentEmailCount: number;
  skippedStudentCount: number;
  alreadySentCount: number;
  failedDeliveryCount: number;
}
