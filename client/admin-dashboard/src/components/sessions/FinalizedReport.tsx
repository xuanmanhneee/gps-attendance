import { useEffect, useState } from 'react';
import {
  ApiError,
  AttendanceAnalyticsErrorCode,
  REVIEW_RESOLUTION_WINDOW_MS,
  type AttendanceAnalyticsResult,
  type AttendanceWhere,
  type AttendanceGroupBy,
  type AttendanceDimension,
} from '@gps-attendance/shared';
import { attendanceSessionsApi } from '../../api/attendance-sessions.api';
import { unitsApi } from '../../api/units.api';
import { useAuth } from '../../hooks/useAuth';
import { Panel, PanelHeader, PanelBody } from '../ui/Panel';
import { LoadingState, EmptyState, ErrorState } from '../ui/DataState';

const size = 20;
const select = {
  total: true,
  attended: true,
  absent: true,
  attendanceRate: true,
} as const;
type Group = AttendanceDimension | 'day' | 'month';

export function FinalizedReport({
  where,
  vi,
}: {
  where: AttendanceWhere;
  vi: boolean;
}) {
  const [group, setGroup] = useState<Group>('month');
  const canReadUnits = useAuth().user?.permissions.includes('unit.read');
  const [unitNames, setUnitNames] = useState(new Map<number, string>());
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<AttendanceAnalyticsResult<typeof select>>();
  const [error, setError] = useState<ApiError | null | undefined>();
  const labels: Record<Group, string> = {
    month: vi ? 'Tháng' : 'Month',
    day: vi ? 'Ngày' : 'Day',
    userCode: vi ? 'Mã người dùng' : 'User code',
    sessionId: vi ? 'Mã phiên' : 'Session ID',
    currentUnitId: vi ? 'Đơn vị hiện tại' : 'Current unit',
  };
  const byTime = group === 'month' || group === 'day';
  const key = byTime ? 'openAt' : group;
  useEffect(() => {
    if (group !== 'currentUnitId' || !canReadUnits) return;
    let active = true;
    unitsApi.getAll().then(
      (units) => {
        if (active) setUnitNames(new Map(units.map((u) => [u.id, u.name])));
      },
      () => {
        if (active) setUnitNames(new Map());
      },
    );
    return () => {
      active = false;
    };
  }, [group, canReadUnits]);
  useEffect(() => {
    let active = true;
    setData(undefined);
    setError(undefined);
    const groupBy: AttendanceGroupBy = byTime
      ? { openAt: group }
      : { [group]: true };
    attendanceSessionsApi
      .analytics({
        select,
        groupBy,
        where,
        orderBy: byTime ? {} : { absent: 'desc' },
        take: size,
        skip: offset,
      })
      .then((result) => {
        if (active) setData(result);
      })
      .catch((e: unknown) => {
        if (active) setError(e instanceof ApiError ? e : null);
      });
    return () => {
      active = false;
    };
  }, [where, group, offset, byTime]);
  const minutes = REVIEW_RESOLUTION_WINDOW_MS / 60000;
  return (
    <Panel variant="card">
      <PanelHeader
        title={vi ? 'Phiên đã chốt' : 'Finalized sessions'}
        subtitle={
          vi
            ? `Đã lưu và hết hạn duyệt (${minutes} phút sau khi đóng). Theo giờ Việt Nam, tối đa 366 ngày.`
            : `Saved and past the ${minutes}-minute review window. Vietnam time, up to 366 days.`
        }
        action={
          <select
            aria-label={vi ? 'Nhóm theo' : 'Group by'}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
            value={group}
            onChange={(e) => {
              setData(undefined);
              setGroup(e.target.value as Group);
              setOffset(0);
            }}
          >
            {Object.entries(labels).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        }
      />
      <PanelBody className="overflow-x-auto">
        {error !== undefined ? (
          <ErrorState
            description={
              error?.status === 400
                ? vi
                  ? 'Kiểm tra bộ lọc và khoảng ngày (tối đa 366 ngày).'
                  : 'Check filters and date range (up to 366 days).'
                : error?.code ===
                    AttendanceAnalyticsErrorCode.RECORD_UNAVAILABLE
                  ? vi
                    ? 'Cần đối soát dữ liệu điểm danh.'
                    : 'Attendance data needs reconciliation.'
                  : vi
                    ? 'Không tải được báo cáo.'
                    : 'Report unavailable.'
            }
          />
        ) : !data ? (
          <LoadingState />
        ) : !data.rows.length ? (
          <EmptyState />
        ) : (
          <table className="w-full whitespace-nowrap text-right text-sm">
            <thead className="text-muted">
              <tr>
                {[
                  labels[group],
                  vi ? 'Tổng lượt' : 'Total',
                  vi ? 'Tham dự' : 'Attended',
                  vi ? 'Vắng' : 'Absent',
                  vi ? 'Tỷ lệ tham dự' : 'Attendance rate',
                ].map((label) => (
                  <th
                    scope="col"
                    key={label}
                    className="px-4 py-3 first:text-left"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => {
                const rate = row.attendanceRate;
                return (
                  <tr
                    key={String(row[key])}
                    className="border-t border-line tabular-nums"
                  >
                    <th scope="row" className="px-4 py-3 text-left font-medium">
                      {key === 'currentUnitId'
                        ? (canReadUnits && unitNames.get(row.currentUnitId!)) ||
                          (vi ? 'Đơn vị #' : 'Unit #') + row.currentUnitId
                        : row[key]}
                    </th>
                    <td className="px-4">{row.total}</td>
                    <td className="px-4">{row.attended}</td>
                    <td className="px-4">{row.absent}</td>
                    <td className="px-4">
                      {typeof rate === 'number'
                        ? (rate * 100).toFixed(1) + '%'
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {data && (offset > 0 || data.hasMore) && (
          <div className="flex justify-end gap-4 p-4 text-sm">
            <button
              disabled={!offset}
              className="disabled:opacity-40"
              onClick={() => setOffset(offset - size)}
            >
              {vi ? 'Trước' : 'Previous'}
            </button>
            <span>{offset / size + 1}</span>
            <button
              disabled={!data.hasMore}
              className="disabled:opacity-40"
              onClick={() => setOffset(offset + size)}
            >
              {vi ? 'Sau' : 'Next'}
            </button>
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}
