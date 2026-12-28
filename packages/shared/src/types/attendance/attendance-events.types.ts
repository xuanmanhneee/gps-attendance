// Hợp đồng sự kiện dùng chung cho kiến trúc CDC Debezium -> Apache Kafka.
// Không đưa JWT, mật khẩu, token xác thực hoặc dữ liệu cá nhân thừa vào payload.

export const AttendanceEventTopic = {
  EVENTS: 'attendance.events',
  AUDIT: 'attendance.audit',
  NOTIFICATIONS: 'attendance.notifications',
  ANALYTICS: 'attendance.analytics',
  DLQ: 'attendance.dlq',
} as const;

export type AttendanceEventTopic =
  (typeof AttendanceEventTopic)[keyof typeof AttendanceEventTopic];

export const AttendanceEventType = {
  CHECKED_IN: 'AttendanceCheckedIn',
  REVIEW_REQUESTED: 'AttendanceReviewRequested',
  CHECK_IN_REJECTED: 'AttendanceCheckInRejected',
  SESSION_FINALIZED: 'AttendanceSessionFinalized',
} as const;

export type AttendanceEventType =
  (typeof AttendanceEventType)[keyof typeof AttendanceEventType];

export interface AttendanceEventEnvelope<
  TPayload extends Record<string, unknown> = Record<string, unknown>,
> {
  eventId: string;
  eventType: AttendanceEventType;
  eventVersion: 1;
  aggregateType: 'attendance' | 'attendance_session';
  aggregateId: string;
  sessionId: number;
  userId: number | null;
  occurredAt: string;
  payload: TPayload;
}

export interface AttendanceCheckedInPayload {
  attemptQueueId: string;
  status: 'present' | 'absent';
  deviceId: string;
  distanceMeters: number | null;
  reasons: string[];
}

export function buildAttendancePartitionKey(
  sessionId: number,
  userId: number | null,
): string {
  return userId === null ? `session:${sessionId}` : `${sessionId}:${userId}`;
}
