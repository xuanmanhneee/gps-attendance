import type {
  AttendanceAnalyticsQuery,
  AttendanceAnalyticsResult,
} from '@gps-attendance/shared';
// Báo cáo GET cũ cho phép khoảng ngày mở và trả đủ người trong một snapshot.
export type ReportQuery = Omit<AttendanceAnalyticsQuery, 'where' | 'take'> & {
  where: Omit<AttendanceAnalyticsQuery['where'], 'openAt'> & {
    openAt?: { gte?: string; lt?: string };
  };
  take?: number | null;
};
export interface IAttendanceAnalyticsRepository {
  query(
    query: ReportQuery,
    asOf: Date,
    creatorId: number | null,
  ): Promise<AttendanceAnalyticsResult>;
}
