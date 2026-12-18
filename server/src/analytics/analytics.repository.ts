import type {
  AttendanceAnalyticsQuery,
  AttendanceAnalyticsResult,
} from '@gps-attendance/shared';
export interface IAnalyticsRepository {
  query(
    query: AttendanceAnalyticsQuery,
    asOf: Date,
    creatorId: number | null | import('../permissions/policy').SessionScope,
  ): Promise<AttendanceAnalyticsResult>;
}
