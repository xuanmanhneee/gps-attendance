export { AttendanceAnalyticsErrorCode } from '../response/error_codes/attendance-analytics-error.codes';

export const attendanceMeasures = [
  'total',
  'present',
  'late',
  'absent',
  'excused',
  'attended',
  'attendanceRate',
  'completionRate',
  'absenceRate',
  'userCount',
  'sessionCount',
  'pending',
  'unmarked',
  'provisionalCount',
  'finalizedTotal',
  'finalizedAbsent',
  'finalizedExcused',
  'absentSessionIds',
] as const;
export const attendanceDimensions = [
  'userCode',
  'sessionId',
  'currentUnitId',
] as const;
export type AttendanceScope = 'finalized' | 'provisional' | 'all';
export type AttendanceMeasure = (typeof attendanceMeasures)[number];
type AttendanceRate = Extract<AttendanceMeasure, `${string}Rate`>;
export function isAttendanceRate(key: string): key is AttendanceRate {
  return attendanceMeasures.some(
    (name) => name === key && name.endsWith('Rate'),
  );
}
export type AttendanceDimension = (typeof attendanceDimensions)[number];
type DimensionValues = {
  userCode: string;
  sessionId: number;
  currentUnitId: number;
  openAt: string;
};
export type AttendanceColumn = AttendanceMeasure | keyof DimensionValues;
export type AttendanceSelect = Partial<Record<AttendanceMeasure, true>>;
export type AttendanceGroupBy = Partial<Record<AttendanceDimension, true>> & {
  openAt?: 'day' | 'month';
};
export const attendanceComparisons = [
  'equals',
  'gt',
  'gte',
  'lt',
  'lte',
] as const;
export type AttendanceComparison = (typeof attendanceComparisons)[number];
type MeasureFilter = {
  [K in AttendanceComparison]: Record<K, number> &
    Partial<Record<AttendanceComparison, number>>;
}[AttendanceComparison];
type Match<T> =
  { equals: T; in?: readonly T[] } | { equals?: T; in: readonly T[] };
export type AttendanceWhere = {
  [K in AttendanceDimension]?: Match<DimensionValues[K]>;
} & (
  | { openAt: { gte: string; lt: string } }
  | { sessionId: Match<number>; openAt?: never }
);

type OnlyKnown<T, Allowed> = T & Record<Exclude<keyof T, keyof Allowed>, never>;
type ScalarOptions<K extends PropertyKey, V> = [K] extends ['absentSessionIds']
  ? never
  : Partial<Record<Exclude<K, 'absentSessionIds'>, V>>;
export interface AttendanceAnalyticsQuery<
  S extends AttendanceSelect = AttendanceSelect,
  G extends AttendanceGroupBy = AttendanceGroupBy,
> {
  scope?: AttendanceScope;
  select: OnlyKnown<S, AttendanceSelect> &
    (keyof S extends never ? never : unknown);
  groupBy?: OnlyKnown<G, AttendanceGroupBy>;
  where: AttendanceWhere;
  having?: ScalarOptions<keyof NoInfer<S>, MeasureFilter>;
  orderBy?: ScalarOptions<keyof NoInfer<S> | keyof NoInfer<G>, 'asc' | 'desc'>;
  take?: number;
  skip?: number;
}

// Giữ trường tùy chọn khi nhóm được chọn động, suy ra trường bắt buộc với object literal.
export type AttendanceAnalyticsRow<
  S extends AttendanceSelect = AttendanceSelect,
  G extends AttendanceGroupBy = AttendanceGroupBy,
> = {
  -readonly [K in keyof S]: K extends 'absentSessionIds'
    ? number[]
    : K extends AttendanceRate
      ? number | null
      : number;
} & {
  -readonly [K in keyof G]: K extends keyof DimensionValues
    ? DimensionValues[K]
    : never;
};
export interface AttendanceAnalyticsResult<
  S extends AttendanceSelect = AttendanceSelect,
  G extends AttendanceGroupBy = AttendanceGroupBy,
> {
  scope: AttendanceScope;
  provisional: boolean;
  asOf: string;
  rows: AttendanceAnalyticsRow<S, G>[];
  hasMore: boolean;
}
