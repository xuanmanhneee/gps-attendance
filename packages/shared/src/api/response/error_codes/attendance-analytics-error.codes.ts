export const AttendanceAnalyticsErrorCode = {
  INVALID_QUERY: 'ATTENDANCE_ANALYTICS_INVALID_QUERY',
  LIMIT_EXCEEDED: 'ATTENDANCE_ANALYTICS_LIMIT_EXCEEDED',
  RECORD_UNAVAILABLE: 'ATTENDANCE_ANALYTICS_RECORD_UNAVAILABLE',
} as const;
export type AttendanceAnalyticsErrorCode =
  (typeof AttendanceAnalyticsErrorCode)[keyof typeof AttendanceAnalyticsErrorCode];
