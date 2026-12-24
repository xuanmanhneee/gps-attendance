import { useMemo, useState } from 'react';
import type {
  AttendanceAttemptDto,
  AttendanceParticipantResponse,
} from '@gps-attendance/shared';

type SessionStatisticsTabProps = {
  openAt: string;
  closeAt: string;
  radius: number;
  participants: AttendanceParticipantResponse[];
  attempts: AttendanceAttemptDto[];
  formatReason: (reason: string) => string;
};

type DistributionItem = {
  key: string;
  label: string;
  count: number;
  color: string;
};

const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';

const formatTimeVn = (timestampMs: number): string =>
  new Intl.DateTimeFormat('vi-VN', {
    timeZone: VIETNAM_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(timestampMs));

const percent = (value: number, total: number): number =>
  total > 0 ? Math.round((value / total) * 100) : 0;

/**
 * Tab Thống kê chi tiết cho một phiên điểm danh.
 * Dùng thuần bảng màu xanh lá cây / trắng phân tầng đậm - nhạt theo tỷ trọng.
 */
export const SessionStatisticsTab = ({
  openAt,
  closeAt,
  radius,
  participants,
  attempts,
  formatReason,
}: SessionStatisticsTabProps) => {
  const [hoveredStatusKey, setHoveredStatusKey] = useState<string | null>(null);
  const [hoveredBucketKey, setHoveredBucketKey] = useState<number | null>(null);
  const stats = useMemo(() => {
    const total = participants.length;
    const present = participants.filter((p) => p.status === 'present').length;
    const late = participants.filter((p) => p.status === 'late').length;
    const excused = participants.filter((p) => p.status === 'excused').length;
    const absent = participants.filter((p) => p.status === 'absent').length;
    const attended = present + late + excused;

    const statusItems: DistributionItem[] = [
      { key: 'present', label: 'Có mặt', count: present, color: '#105236' },
      { key: 'late', label: 'Đi muộn', count: late, color: '#3d9160' },
      { key: 'excused', label: 'Có phép', count: excused, color: '#67ad81' },
      { key: 'absent', label: 'Vắng mặt', count: absent, color: '#c1e0cc' },
    ];

    const attemptSummary = {
      approved: attempts.filter((a) => a.result === 'APPROVED').length,
      review: attempts.filter((a) => a.result === 'REVIEW').length,
      rejected: attempts.filter((a) => a.result === 'REJECTED').length,
      pending: attempts.filter((a) => a.result === null).length,
      mockDetected: attempts.filter((a) => a.isMockLocation).length,
    };

    const reasonCounts = new Map<string, number>();
    for (const attempt of attempts) {
      for (const reason of attempt.reasons) {
        reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
      }
    }
    const topReasons = [...reasonCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    const distances = participants
      .map((p) => p.distanceMeters)
      .filter((d): d is number => typeof d === 'number' && Number.isFinite(d));
    const avgDistance =
      distances.length > 0
        ? Math.round(distances.reduce((sum, d) => sum + d, 0) / distances.length)
        : null;
    const maxDistance =
      distances.length > 0 ? Math.round(Math.max(...distances)) : null;

    const checkInTimestamps = participants
      .map((p) => (p.checkedInAt ? Date.parse(p.checkedInAt) : Number.NaN))
      .filter((ts) => Number.isFinite(ts))
      .sort((a, b) => a - b);
    const earliestCheckIn = checkInTimestamps[0] ?? null;
    const latestCheckIn =
      checkInTimestamps.length > 0
        ? checkInTimestamps[checkInTimestamps.length - 1]
        : null;

    // Chia khoảng thời gian phiên thành tối đa 6 cột để thấy nhịp điểm danh.
    const openMs = Date.parse(openAt);
    const closeMs = Date.parse(closeAt);
    const timelineStart = Number.isFinite(openMs)
      ? openMs
      : (earliestCheckIn ?? 0);
    const timelineEnd = Number.isFinite(closeMs)
      ? closeMs
      : (latestCheckIn ?? timelineStart);
    const bucketCount = 6;
    const timelineBuckets = Array.from({ length: bucketCount }, (_, index) => {
      const span = Math.max(timelineEnd - timelineStart, bucketCount * 60_000);
      const bucketStart = timelineStart + (span * index) / bucketCount;
      const bucketEnd = timelineStart + (span * (index + 1)) / bucketCount;
      return {
        key: index,
        label: formatTimeVn(bucketStart),
        rangeLabel: `${formatTimeVn(bucketStart)}–${formatTimeVn(bucketEnd)}`,
        start: bucketStart,
        end: bucketEnd,
        count: 0,
      };
    });
    if (checkInTimestamps.length > 0) {
      for (const ts of checkInTimestamps) {
        const match =
          timelineBuckets.find(
            (bucket, index) =>
              ts >= bucket.start &&
              (ts < bucket.end || index === timelineBuckets.length - 1),
          ) ??
          (ts < timelineBuckets[0].start
            ? timelineBuckets[0]
            : timelineBuckets[timelineBuckets.length - 1]);
        match.count += 1;
      }
    }
    const maxBucketCount = Math.max(
      1,
      ...timelineBuckets.map((bucket) => bucket.count),
    );

    const unitsMap = new Map<
      string,
      {
        name: string;
        total: number;
        present: number;
        late: number;
        excused: number;
        absent: number;
      }
    >();
    for (const participant of participants) {
      const unitName = participant.unitName?.trim() || 'Chưa phân đơn vị';
      const entry = unitsMap.get(unitName) ?? {
        name: unitName,
        total: 0,
        present: 0,
        late: 0,
        excused: 0,
        absent: 0,
      };
      entry.total += 1;
      if (participant.status === 'present') entry.present += 1;
      else if (participant.status === 'late') entry.late += 1;
      else if (participant.status === 'excused') entry.excused += 1;
      else entry.absent += 1;
      unitsMap.set(unitName, entry);
    }
    const unitRows = [...unitsMap.values()].sort(
      (a, b) => b.total - a.total || a.name.localeCompare(b.name, 'vi'),
    );

    return {
      total,
      present,
      late,
      excused,
      absent,
      attended,
      attendanceRate: percent(attended, total),
      statusItems,
      attemptSummary,
      topReasons,
      avgDistance,
      maxDistance,
      earliestCheckIn,
      latestCheckIn,
      checkInCount: checkInTimestamps.length,
      timelineBuckets,
      maxBucketCount,
      unitRows,
    };
  }, [attempts, closeAt, openAt, participants]);

  const donutRadius = 64;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const donutSegments = stats.statusItems.map((item, index) => {
    const length =
      stats.total > 0 ? (item.count / stats.total) * donutCircumference : 0;
    const offset = stats.statusItems
      .slice(0, index)
      .reduce(
        (sum, previous) =>
          sum +
          (stats.total > 0
            ? (previous.count / stats.total) * donutCircumference
            : 0),
        0,
      );
    return { ...item, length, offset };
  });

  const attemptBars = [
    {
      key: 'approved',
      label: 'Hợp lệ (APPROVED)',
      count: stats.attemptSummary.approved,
      barClass: 'bg-green-800',
    },
    {
      key: 'review',
      label: 'Cần duyệt (REVIEW)',
      count: stats.attemptSummary.review,
      barClass: 'bg-green-500',
    },
    {
      key: 'rejected',
      label: 'Từ chối (REJECTED)',
      count: stats.attemptSummary.rejected,
      barClass: 'bg-green-300',
    },
    {
      key: 'pending',
      label: 'Chưa có kết quả',
      count: stats.attemptSummary.pending,
      barClass: 'bg-green-100',
    },
  ];

  const activeStatus = hoveredStatusKey
    ? stats.statusItems.find((item) => item.key === hoveredStatusKey) ?? null
    : null;

  return (
    <section
      role="tabpanel"
      aria-label="Thống kê phiên điểm danh"
      className="chart-fade-in space-y-4"
    >
      {/* Hàng KPI tổng quan */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <article className="rounded-xl border border-green-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wide text-green-700">
            Tỷ lệ tham gia
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-green-900">
            {stats.attendanceRate}%
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {stats.attended}/{stats.total} sinh viên có mặt / muộn / phép
          </p>
        </article>

        <article className="rounded-xl border border-green-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wide text-green-700">
            Có mặt đúng giờ
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-green-800">
            {stats.present}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {percent(stats.present, stats.total)}% tổng sĩ số
          </p>
        </article>

        <article className="rounded-xl border border-green-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wide text-green-700">
            Đi muộn / Có phép
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-green-700">
            {stats.late + stats.excused}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {stats.late} đi muộn · {stats.excused} có phép
          </p>
        </article>

        <article className="rounded-xl border border-green-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wide text-green-700">
            Vắng mặt
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-green-900">
            {stats.absent}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {percent(stats.absent, stats.total)}% tổng sĩ số
          </p>
        </article>
      </div>

      {/* Biểu đồ tròn trạng thái + kết quả xác thực */}
      <div className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-xl border border-green-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-bold text-green-900">
            Phân bố trạng thái điểm danh
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Tổng cộng {stats.total} sinh viên trong phiên
          </p>

          <div className="mt-4 grid items-center gap-5 sm:grid-cols-[176px_1fr]">
            <div className="relative mx-auto size-44">
              <svg
                viewBox="0 0 180 180"
                role="img"
                aria-label={`Biểu đồ tỷ lệ tham gia ${stats.attendanceRate}%`}
                className="chart-pie-pop size-full -rotate-90"
                onMouseLeave={() => setHoveredStatusKey(null)}
              >
                <circle
                  cx="90"
                  cy="90"
                  r={donutRadius}
                  fill="none"
                  stroke="#edf4ef"
                  strokeWidth="22"
                />
                {donutSegments.map((segment) => {
                  const isHovered = hoveredStatusKey === segment.key;
                  const isDimmed = hoveredStatusKey !== null && !isHovered;
                  return segment.length > 0 ? (
                    <circle
                      key={segment.key}
                      cx="90"
                      cy="90"
                      r={donutRadius}
                      fill="none"
                      stroke={segment.color}
                      strokeWidth={isHovered ? '27' : '22'}
                      strokeDasharray={`${segment.length} ${donutCircumference}`}
                      strokeDashoffset={-segment.offset}
                      className="cursor-pointer transition-all duration-200 ease-out"
                      style={{ opacity: isDimmed ? 0.35 : 1 }}
                      onMouseEnter={() => setHoveredStatusKey(segment.key)}
                    />
                  ) : null;
                })}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-bold tabular-nums text-green-900">
                  {activeStatus
                    ? `${percent(activeStatus.count, stats.total)}%`
                    : `${stats.attendanceRate}%`}
                </span>
                <span className="text-[11px] font-medium text-muted">
                  {activeStatus
                    ? `${activeStatus.label} (${activeStatus.count})`
                    : 'Chuyên cần'}
                </span>
              </div>
            </div>

            <div
              className="space-y-2.5"
              onMouseLeave={() => setHoveredStatusKey(null)}
            >
              {stats.statusItems.map((item, index) => {
                const ratio = percent(item.count, stats.total);
                const isHovered = hoveredStatusKey === item.key;
                const isDimmed = hoveredStatusKey !== null && !isHovered;
                return (
                  <div
                    key={item.key}
                    onMouseEnter={() => setHoveredStatusKey(item.key)}
                    className={`cursor-pointer space-y-1 rounded-lg px-2 py-1 transition-all duration-200 ${
                      isHovered
                        ? 'translate-x-0.5 bg-green-50 ring-1 ring-green-200'
                        : 'hover:bg-page'
                    }`}
                    style={{ opacity: isDimmed ? 0.5 : 1 }}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-2 font-semibold text-ink">
                        <span
                          aria-hidden="true"
                          className={`inline-block size-2.5 rounded-full transition-transform duration-200 ${
                            isHovered ? 'scale-125' : ''
                          }`}
                          style={{ backgroundColor: item.color }}
                        />
                        {item.label}
                      </span>
                      <span className="font-semibold tabular-nums text-green-900">
                        {item.count} ({ratio}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                      <div
                        className="chart-bar-grow-x h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${ratio}%`,
                          backgroundColor: item.color,
                          animationDelay: `${index * 60}ms`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </article>

        <article className="rounded-xl border border-green-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-bold text-green-900">
            Kết quả xác thực &amp; chống gian lận
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Tổng {attempts.length} lượt gửi điểm danh ·{' '}
            {stats.attemptSummary.mockDetected} lượt báo vị trí giả lập
          </p>

          <div className="mt-4 space-y-3">
            {attemptBars.map((item, index) => {
              const ratio = percent(item.count, attempts.length);
              return (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink">{item.label}</span>
                    <span className="font-semibold tabular-nums text-green-900">
                      {item.count} ({ratio}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className={`chart-bar-grow-x h-full rounded-full transition-all duration-300 ${item.barClass}`}
                      style={{
                        width: `${ratio}%`,
                        animationDelay: `${index * 70}ms`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {stats.topReasons.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-2 text-xs font-semibold text-green-800">
                Lý do / cờ cảnh báo ghi nhận
              </p>
              <div className="flex flex-wrap gap-1.5">
                {stats.topReasons.map(([reason, count]) => (
                  <span
                    key={reason}
                    className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2.5 py-0.5 text-[11px] font-medium text-green-800"
                  >
                    <span>{formatReason(reason)}</span>
                    <strong className="tabular-nums">({count})</strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </article>
      </div>

      {/* Nhịp check-in theo thời gian + thống kê khoảng cách GPS */}
      <article className="rounded-xl border border-green-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-green-900">
              Phân bố thời gian điểm danh &amp; GPS
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {stats.checkInCount} lượt có thời gian check-in (giờ Việt Nam) ·
              Bán kính cấu hình {radius} m
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-lg border border-green-200 bg-page px-2.5 py-1 text-green-900">
              Sớm nhất:{' '}
              <strong className="tabular-nums">
                {stats.earliestCheckIn !== null
                  ? formatTimeVn(stats.earliestCheckIn)
                  : '—'}
              </strong>
            </span>
            <span className="rounded-lg border border-green-200 bg-page px-2.5 py-1 text-green-900">
              Muộn nhất:{' '}
              <strong className="tabular-nums">
                {stats.latestCheckIn !== null
                  ? formatTimeVn(stats.latestCheckIn)
                  : '—'}
              </strong>
            </span>
            <span className="rounded-lg border border-green-200 bg-page px-2.5 py-1 text-green-900">
              GPS TB:{' '}
              <strong className="tabular-nums">
                {stats.avgDistance !== null ? `${stats.avgDistance} m` : '—'}
              </strong>
            </span>
            <span className="rounded-lg border border-green-200 bg-page px-2.5 py-1 text-green-900">
              GPS xa nhất:{' '}
              <strong className="tabular-nums">
                {stats.maxDistance !== null ? `${stats.maxDistance} m` : '—'}
              </strong>
            </span>
          </div>
        </div>

        <div
          className="mt-5 grid grid-cols-6 items-end gap-2 sm:gap-4"
          onMouseLeave={() => setHoveredBucketKey(null)}
        >
          {stats.timelineBuckets.map((bucket, index) => {
            const heightPercent =
              bucket.count > 0
                ? Math.max(12, Math.round((bucket.count / stats.maxBucketCount) * 100))
                : 4;
            const isHovered = hoveredBucketKey === bucket.key;
            const isDimmed = hoveredBucketKey !== null && !isHovered;
            return (
              <div
                key={bucket.key}
                title={`${bucket.rangeLabel}: ${bucket.count} lượt`}
                onMouseEnter={() => setHoveredBucketKey(bucket.key)}
                className="flex cursor-pointer flex-col items-center gap-1.5 transition-opacity duration-200"
                style={{ opacity: isDimmed ? 0.42 : 1 }}
              >
                <span
                  className={`text-xs font-bold tabular-nums transition-transform duration-200 ${
                    isHovered
                      ? '-translate-y-0.5 scale-110 text-green-900'
                      : 'text-green-800'
                  }`}
                >
                  {bucket.count}
                </span>
                <div
                  className={`flex h-28 w-full items-end rounded-lg p-1 transition-colors duration-200 ${
                    isHovered ? 'bg-green-100/70' : 'bg-surface-subtle'
                  }`}
                >
                  <div
                    className={`chart-bar-grow-html w-full rounded-md transition-colors duration-200 ${
                      bucket.count > 0
                        ? isHovered
                          ? 'bg-green-800'
                          : 'bg-green-700'
                        : 'bg-green-200/70'
                    }`}
                    style={{
                      height: `${heightPercent}%`,
                      animationDelay: `${index * 60}ms`,
                    }}
                  />
                </div>
                <span
                  className={`text-[11px] tabular-nums transition-colors duration-200 ${
                    isHovered ? 'font-bold text-green-900' : 'font-medium text-muted'
                  }`}
                >
                  {bucket.label}
                </span>
              </div>
            );
          })}
        </div>
      </article>

      {/* Bảng thống kê theo đơn vị / lớp */}
      {stats.unitRows.length > 0 && (
        <article className="overflow-hidden rounded-xl border border-green-200 bg-white shadow-xs">
          <div className="border-b border-line bg-page px-5 py-3">
            <h2 className="text-base font-bold text-green-900">
              Thống kê theo đơn vị / lớp
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="border-b border-line bg-surface-subtle text-xs text-green-800">
                <tr>
                  <th className="px-4 py-2.5">Đơn vị / Lớp</th>
                  <th className="px-3 py-2.5 text-right">Sĩ số</th>
                  <th className="px-3 py-2.5 text-right">Có mặt</th>
                  <th className="px-3 py-2.5 text-right">Đi muộn</th>
                  <th className="px-3 py-2.5 text-right">Có phép</th>
                  <th className="px-3 py-2.5 text-right">Vắng</th>
                  <th className="px-4 py-2.5">Tỷ lệ tham gia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {stats.unitRows.map((unit) => {
                  const rate = percent(
                    unit.present + unit.late + unit.excused,
                    unit.total,
                  );
                  return (
                    <tr
                      key={unit.name}
                      className="transition-colors hover:bg-page"
                    >
                      <td className="px-4 py-2.5 font-semibold text-ink">
                        {unit.name}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink">
                        {unit.total}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-green-800">
                        {unit.present}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-green-700">
                        {unit.late}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-green-600">
                        {unit.excused}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                        {unit.absent}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-surface-subtle">
                            <div
                              className="h-full rounded-full bg-green-700"
                              style={{ width: `${rate}%` }}
                            />
                          </div>
                          <span className="text-xs font-semibold tabular-nums text-green-900">
                            {rate}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </article>
      )}
    </section>
  );
};
