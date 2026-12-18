import type {
  AttendanceAnalyticsQuery,
  AttendanceAnalyticsResult,
} from '@gps-attendance/shared';
export interface IAnalyticsRepository {
  query(
    query: AttendanceAnalyticsQuery,
    asOf: Date,
    creatorId: number | null,
  ): Promise<AttendanceAnalyticsResult>;
}
