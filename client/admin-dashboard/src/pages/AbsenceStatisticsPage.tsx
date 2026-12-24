import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import * as XLSX from 'xlsx';
import {
  MdEventNote,
  MdFileDownload,
  MdGroups,
  MdPersonOff,
} from 'react-icons/md';
import type {
  AttendanceAbsenceFacultyStatistics,
  AttendanceAbsenceStatisticsResponse,
} from '@gps-attendance/shared';

import { attendanceSessionsApi } from '../api/attendance-sessions.api';
import { DataState } from '../components/ui/DataState';
import { PageContainer } from '../components/ui/PageContainer';

type BarItem = {
  label: string;
  value: number;
  detail?: string;
  color?: string;
};

const CHART_COLORS = [
  '#0f766e',
  '#059669',
  '#2563eb',
  '#f59e0b',
  '#e11d48',
  '#7c3aed',
] as const;
const OTHER_CHART_COLOR = '#94a3b8';

const formatEventDate = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));

const dateAtLocalStart = (value: string) =>
  new Date(`${value}T00:00:00`).toISOString();

const dateAtLocalEnd = (value: string) =>
  new Date(`${value}T23:59:59.999`).toISOString();

const toDateInputValue = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;

const formatMinute = (minute: number | null) =>
  minute === null
    ? ''
    : `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(
        minute % 60,
      ).padStart(2, '0')}`;

const VerticalBarChart = ({
  items,
  emptyMessage,
}: {
  items: BarItem[];
  emptyMessage: string;
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const chartItems = items.filter((item) => item.value > 0);
  if (chartItems.length === 0) {
    return (
      <p className="rounded-lg bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
        {emptyMessage}
      </p>
    );
  }

  const width = Math.max(560, chartItems.length * 60);
  const height = 280;
  const left = 44;
  const right = 16;
  const top = 26;
  const bottom = 54;
  const plotHeight = height - top - bottom;
  const plotWidth = width - left - right;
  const slotWidth = plotWidth / chartItems.length;
  const barWidth = Math.min(42, slotWidth * 0.58);
  const maximum = Math.max(...chartItems.map((item) => item.value));
  const total = chartItems.reduce((sum, item) => sum + item.value, 0);
  const hoveredItem =
    hoveredIndex !== null ? chartItems[hoveredIndex] ?? null : null;

  return (
    <div className="min-w-0">
      <div className="mb-2 flex min-h-7 items-center justify-between gap-2 text-xs">
        {hoveredItem ? (
          <div className="chart-fade-in inline-flex items-center gap-2 rounded-full border border-green-200 bg-green-50 px-3 py-1 text-green-900">
            <span className="size-2 rounded-full bg-green-700" aria-hidden="true" />
            <span className="font-semibold">Tiết {hoveredItem.label}:</span>
            <span className="font-bold tabular-nums">
              {hoveredItem.value} lượt vắng
            </span>
            <span className="text-green-700 tabular-nums">
              ({((hoveredItem.value / total) * 100).toFixed(1)}%)
            </span>
          </div>
        ) : (
          <span className="text-muted">Di chuột vào cột để xem chi tiết</span>
        )}
      </div>

      <svg
        role="img"
        aria-label="Biểu đồ cột lượt vắng theo tiết"
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full"
        preserveAspectRatio="xMidYMid meet"
        onMouseLeave={() => setHoveredIndex(null)}
      >
        <title>Biểu đồ cột lượt vắng theo tiết</title>
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
          const y = top + plotHeight * (1 - fraction);
          const value = Math.round(maximum * fraction);
          return (
            <g key={fraction}>
              <line
                x1={left}
                x2={width - right}
                y1={y}
                y2={y}
                stroke="#dce9df"
                strokeDasharray={fraction === 0 ? undefined : '3 4'}
              />
              <text
                x={left - 8}
                y={y + 4}
                textAnchor="end"
                fill="#586f60"
                fontSize="10"
              >
                {value}
              </text>
            </g>
          );
        })}
        {chartItems.map((item, index) => {
          const barHeight = (item.value / maximum) * plotHeight;
          const x = left + slotWidth * index + (slotWidth - barWidth) / 2;
          const y = top + plotHeight - barHeight;
          const center = left + slotWidth * index + slotWidth / 2;
          const [firstLine, secondLine = ''] = item.label.includes('–')
            ? item.label.split('–').map((part) => part.trim())
            : item.label === 'Không gắn tiết học'
              ? ['Không gắn', 'tiết học']
              : [item.label, ''];
          const isHovered = hoveredIndex === index;
          const isDimmed = hoveredIndex !== null && !isHovered;

          return (
            <g
              key={`${item.label}:${index}`}
              className="cursor-pointer transition-opacity duration-200"
              style={{ opacity: isDimmed ? 0.38 : 1 }}
              onMouseEnter={() => setHoveredIndex(index)}
            >
              <title>{`${item.label}: ${item.value} lượt vắng`}</title>
              <rect
                x={left + slotWidth * index}
                y={top}
                width={slotWidth}
                height={plotHeight}
                fill={isHovered ? '#eef7f1' : 'transparent'}
                rx="6"
                className="transition-colors duration-200"
              />
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={Math.max(barHeight, 1)}
                rx="5"
                fill={isHovered ? '#105236' : '#24784b'}
                className="chart-bar-grow transition-colors duration-200"
                style={{
                  animationDelay: `${Math.min(index * 38, 480)}ms`,
                }}
              />
              <text
                x={center}
                y={Math.max(y - (isHovered ? 10 : 7), 12)}
                textAnchor="middle"
                fill={isHovered ? '#0d422d' : '#2a4635'}
                fontSize={isHovered ? '12.5' : '11'}
                fontWeight={isHovered ? '700' : '600'}
                className="chart-fade-in transition-all duration-200"
                style={{
                  animationDelay: `${Math.min(index * 38 + 180, 620)}ms`,
                }}
              >
                {item.value}
              </text>
              <text
                x={center}
                y={height - bottom + 14}
                textAnchor="middle"
                fill={isHovered ? '#105236' : '#405b49'}
                fontWeight={isHovered ? '700' : '400'}
                fontSize="9"
                className="transition-colors duration-200"
              >
                <tspan x={center}>{firstLine}</tspan>
                {secondLine && (
                  <tspan x={center} dy="11">
                    {secondLine}
                  </tspan>
                )}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

const getPieSlicePath = (startAngle: number, endAngle: number) => {
  const center = 110;
  const radius = 96;
  const toPoint = (angle: number) => {
    const radians = (angle * Math.PI) / 180;
    return {
      x: center + radius * Math.cos(radians),
      y: center + radius * Math.sin(radians),
    };
  };
  const start = toPoint(startAngle);
  const end = toPoint(endAngle);
  const largeArcFlag = endAngle - startAngle > 180 ? 1 : 0;

  return `M ${center} ${center} L ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x} ${end.y} Z`;
};

const PieChart = ({
  items,
  emptyMessage,
}: {
  items: BarItem[];
  emptyMessage: string;
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const chartItems = items.filter((item) => item.value > 0);
  const total = chartItems.reduce((sum, item) => sum + item.value, 0);
  if (total === 0) {
    return (
      <p className="rounded-lg bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
        {emptyMessage}
      </p>
    );
  }

  const slices = chartItems.map((item, index) => {
    const previousTotal = chartItems
      .slice(0, index)
      .reduce((sum, previous) => sum + previous.value, 0);
    const nextTotal = previousTotal + item.value;
    const startAngle = -90 + (previousTotal / total) * 360;
    const endAngle = -90 + (nextTotal / total) * 360;
    const midRadians = (((startAngle + endAngle) / 2) * Math.PI) / 180;
    return {
      item,
      color: item.color ?? CHART_COLORS[index % CHART_COLORS.length],
      startAngle,
      endAngle,
      offsetX: Math.cos(midRadians) * 7,
      offsetY: Math.sin(midRadians) * 7,
      percentage: (item.value / total) * 100,
    };
  });
  const singleSlice = slices.length === 1 ? slices[0] : null;
  const activeSlice = hoveredIndex !== null ? slices[hoveredIndex] ?? null : null;

  return (
    <div className="grid items-center gap-5 sm:grid-cols-[minmax(180px,240px)_1fr]">
      <svg
        role="img"
        aria-label={`Biểu đồ donut lượt vắng theo sự kiện, tổng ${total} lượt`}
        viewBox="0 0 220 220"
        className="chart-pie-pop mx-auto w-full max-w-[240px] overflow-visible"
        onMouseLeave={() => setHoveredIndex(null)}
      >
        <title>{`Biểu đồ donut lượt vắng theo sự kiện, tổng ${total} lượt`}</title>
        {singleSlice ? (
          <circle
            cx="110"
            cy="110"
            r="96"
            fill={singleSlice.color}
            className="cursor-pointer transition-transform duration-200 hover:scale-[1.03]"
            style={{ transformOrigin: '110px 110px' }}
            onMouseEnter={() => setHoveredIndex(0)}
          >
            <title>{`${singleSlice.item.label}: ${singleSlice.item.value} lượt vắng (100%)`}</title>
          </circle>
        ) : (
          slices.map((slice, index) => {
            const isHovered = hoveredIndex === index;
            const isDimmed = hoveredIndex !== null && !isHovered;
            return (
              <path
                key={`${slice.item.label}:${index}`}
                d={getPieSlicePath(slice.startAngle, slice.endAngle)}
                fill={slice.color}
                className="cursor-pointer transition-all duration-200 ease-out"
                style={{
                  transform: isHovered
                    ? `translate(${slice.offsetX}px, ${slice.offsetY}px)`
                    : 'translate(0px, 0px)',
                  opacity: isDimmed ? 0.36 : 1,
                }}
                onMouseEnter={() => setHoveredIndex(index)}
              >
                <title>{`${slice.item.label}: ${slice.item.value} lượt vắng (${slice.percentage.toFixed(1)}%)`}</title>
              </path>
            );
          })
        )}
        <circle cx="110" cy="110" r="52" fill="white" />
        <text
          x="110"
          y="105"
          textAnchor="middle"
          fill={activeSlice ? activeSlice.color : '#0f172a'}
          fontSize="23"
          fontWeight="700"
          className="transition-colors duration-200"
        >
          {activeSlice ? activeSlice.item.value : total}
        </text>
        <text
          x="110"
          y="123"
          textAnchor="middle"
          fill="#64748b"
          fontSize="10"
        >
          {activeSlice
            ? `${activeSlice.percentage.toFixed(1)}% · lượt vắng`
            : 'lượt vắng'}
        </text>
        {activeSlice && (
          <text
            x="110"
            y="138"
            textAnchor="middle"
            fill="#405b49"
            fontSize="9"
            fontWeight="600"
          >
            {activeSlice.item.label.length > 14
              ? `${activeSlice.item.label.slice(0, 13)}…`
              : activeSlice.item.label}
          </text>
        )}
      </svg>
      <div className="min-w-0">
        <ul className="space-y-1.5" onMouseLeave={() => setHoveredIndex(null)}>
          {slices.map((slice, index) => {
            const isHovered = hoveredIndex === index;
            const isDimmed = hoveredIndex !== null && !isHovered;
            return (
              <li
                key={`${slice.item.label}:${index}`}
                onMouseEnter={() => setHoveredIndex(index)}
                className={`flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1 text-xs transition-all duration-200 ${
                  isHovered
                    ? 'translate-x-0.5 bg-green-50 ring-1 ring-green-200'
                    : 'hover:bg-page'
                }`}
                style={{ opacity: isDimmed ? 0.5 : 1 }}
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 h-3 w-3 shrink-0 rounded-sm transition-transform duration-200 ${
                    isHovered ? 'scale-110' : ''
                  }`}
                  style={{ backgroundColor: slice.color }}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={`block truncate ${
                      isHovered
                        ? 'font-bold text-green-900'
                        : 'font-medium text-slate-700'
                    }`}
                    title={slice.item.label}
                  >
                    {slice.item.label}
                  </span>
                  {slice.item.detail && (
                    <span className="block truncate text-slate-500">
                      {slice.item.detail}
                    </span>
                  )}
                </span>
                <span
                  className={`shrink-0 tabular-nums ${
                    isHovered
                      ? 'font-bold text-green-900'
                      : 'text-slate-600'
                  }`}
                >
                  {slice.item.value} · {slice.percentage.toFixed(1)}%
                </span>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 border-t border-slate-100 pt-2 text-xs font-semibold text-slate-700">
          Tổng {total} lượt vắng
        </p>
      </div>
    </div>
  );
};

const getClassKey = (facultyCode: string | null, cohort: string | null) =>
  `${facultyCode ?? 'unassigned'}:${cohort?.trim().toLocaleUpperCase('vi') ?? 'unassigned'}`;

const FacultyAbsenceList = ({
  faculties,
}: {
  faculties: AttendanceAbsenceFacultyStatistics[];
}) => {
  if (faculties.length === 0) {
    return (
      <DataState
        variant="empty"
        title="Chưa có sinh viên vắng trong khoảng thời gian này"
        description="Chỉ tính bản ghi vắng ở buổi đã kết thúc; buổi bị hủy không được đưa vào thống kê."
      />
    );
  }

  return (
    <div className="max-h-[720px] space-y-3 overflow-y-auto p-4">
      {faculties.map((faculty) => (
        <details
          key={faculty.facultyCode ?? 'unassigned'}
          open={faculties.length === 1}
          className="group overflow-hidden rounded-lg border border-slate-200"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800">
            <span className="flex min-w-0 items-center">
              <span
                aria-hidden="true"
                className="mr-2 inline-block w-3 shrink-0 text-slate-500 transition-transform group-open:rotate-90"
              >
                ›
              </span>
              <span className="truncate">{faculty.name}</span>
            </span>
            <span className="shrink-0 text-xs tabular-nums text-slate-600">
              {faculty.absenceCount} lượt vắng · {faculty.classes.length} lớp
            </span>
          </summary>
          <div className="space-y-3 p-3">
            {faculty.classes.map((classGroup) => (
              <details
                key={getClassKey(faculty.facultyCode, classGroup.cohort)}
                className="group overflow-hidden rounded-lg border border-slate-100"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium text-slate-700">
                  <span className="flex min-w-0 items-center">
                    <span
                      aria-hidden="true"
                      className="mr-2 inline-block w-3 shrink-0 text-slate-500 transition-transform group-open:rotate-90"
                    >
                      ›
                    </span>
                    <span className="truncate">{classGroup.name}</span>
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-slate-500">
                    {classGroup.absenceCount} lượt vắng · {classGroup.students.length} sinh viên
                  </span>
                </summary>
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {classGroup.students.map((student) => (
                    <details
                      key={student.userId}
                      className="group px-3 py-2.5"
                    >
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm">
                        <span className="flex min-w-0 items-center">
                          <span
                            aria-hidden="true"
                            className="mr-2 inline-block w-3 shrink-0 text-slate-500 transition-transform group-open:rotate-90"
                          >
                            ›
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-slate-800">
                              {student.fullname}
                            </span>
                            <span className="font-mono text-xs text-slate-500">
                              {student.userCode}
                            </span>
                          </span>
                        </span>
                        <span className="shrink-0 rounded-full border border-rose-200 bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-800">
                          {student.absenceCount} buổi vắng
                        </span>
                      </summary>
                      <ul className="mt-2 space-y-1 border-l-2 border-slate-200 pl-3 text-xs text-slate-600">
                        {student.events.map((event) => (
                          <li key={event.sessionId}>
                            <span className="font-medium text-slate-700">
                              {event.title}
                            </span>
                            <span> · {formatEventDate(event.openAt)}</span>
                            <span>
                              {' · '}
                              {event.periodLabel ?? 'Không gắn tiết học'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ))}
                </div>
              </details>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
};

const filterFacultyGroups = (
  faculties: AttendanceAbsenceFacultyStatistics[],
  facultyCode: string,
  classKey: string,
  search: string,
) => {
  const normalizedSearch = search.trim().toLocaleLowerCase('vi');
  return faculties
    .filter(
      (faculty) =>
        !facultyCode ||
        String(faculty.facultyCode ?? 'unassigned') === facultyCode,
    )
    .map((faculty) => {
      const classes = faculty.classes
        .filter(
          (classGroup) =>
            !classKey ||
            getClassKey(faculty.facultyCode, classGroup.cohort) === classKey,
        )
        .map((classGroup) => {
          const students = classGroup.students.filter(
            (student) =>
              !normalizedSearch ||
              `${student.fullname} ${student.userCode}`
                .toLocaleLowerCase('vi')
                .includes(normalizedSearch),
          );
          return {
            ...classGroup,
            students,
            absenceCount: students.reduce(
              (total, student) => total + student.absenceCount,
              0,
            ),
          };
        })
        .filter((classGroup) => classGroup.students.length > 0);
      return {
        ...faculty,
        classes,
        absenceCount: classes.reduce(
          (total, classGroup) => total + classGroup.absenceCount,
          0,
        ),
      };
    })
    .filter((faculty) => faculty.classes.length > 0);
};

const AbsenceStatisticsPage = () => {
  const [statistics, setStatistics] =
    useState<AttendanceAbsenceStatisticsResponse | null>(null);
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [appliedRange, setAppliedRange] = useState<{
    from?: string;
    to?: string;
  }>({});
  const [selectedQuickRange, setSelectedQuickRange] = useState<
    '7days' | '30days' | 'all' | 'custom'
  >('all');
  const [facultyFilter, setFacultyFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStatistics = useCallback(async (range: {
    from?: string;
    to?: string;
  } = {}) => {
    setIsLoading(true);
    setError(null);
    try {
      setStatistics(await attendanceSessionsApi.getAbsenceStatistics(range));
      setAppliedRange(range);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Không tải được thống kê vắng học.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatistics();
  }, [loadStatistics]);

  const dateRangeError =
    fromDay && toDay && fromDay > toDay
      ? 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.'
      : null;

  const applyDateFilter = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (dateRangeError) return;
    setSelectedQuickRange('custom');
    void loadStatistics({
      ...(fromDay ? { from: dateAtLocalStart(fromDay) } : {}),
      ...(toDay ? { to: dateAtLocalEnd(toDay) } : {}),
    });
  };

  const applyQuickRange = (days: 7 | 30 | null) => {
    if (days === null) {
      setFromDay('');
      setToDay('');
      setSelectedQuickRange('all');
      void loadStatistics();
      return;
    }

    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - days + 1);
    const nextFromDay = toDateInputValue(start);
    const nextToDay = toDateInputValue(end);
    setFromDay(nextFromDay);
    setToDay(nextToDay);
    setSelectedQuickRange(days === 7 ? '7days' : '30days');
    void loadStatistics({
      from: dateAtLocalStart(nextFromDay),
      to: dateAtLocalEnd(nextToDay),
    });
  };

  const exportExcel = () => {
    if (!statistics) return;

    const detailRows = statistics.faculties.flatMap((faculty) =>
      faculty.classes.flatMap((classGroup) =>
        classGroup.students.flatMap((student) =>
          student.events.map((event) => [
            student.userCode,
            student.fullname,
            classGroup.name,
            faculty.name,
            student.absenceCount,
            event.title,
            formatEventDate(event.openAt),
            event.periodLabel ?? 'Không gắn tiết học',
            event.note?.trim() ?? '',
          ]),
        ),
      ),
    );
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['Chỉ số', 'Giá trị'],
        [
          'Từ ngày',
          appliedRange.from
            ? new Date(appliedRange.from).toLocaleDateString('vi-VN')
            : 'Tất cả',
        ],
        [
          'Đến ngày',
          appliedRange.to
            ? new Date(appliedRange.to).toLocaleDateString('vi-VN')
            : 'Tất cả',
        ],
        ['Tổng lượt vắng', statistics.totalAbsences],
        ['Sinh viên có vắng', statistics.affectedStudentCount],
        ['Sự kiện có vắng', statistics.affectedSessionCount],
      ]),
      'Tong quan',
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['Tiết học', 'Bắt đầu', 'Kết thúc', 'Lượt vắng'],
        ...statistics.byPeriod.map((period) => [
          period.label,
          formatMinute(period.startMinute),
          formatMinute(period.endMinute),
          period.absenceCount,
        ]),
      ]),
      'Theo tiet',
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['Mã phiên', 'Sự kiện', 'Thời gian mở', 'Tiết học', 'Lượt vắng'],
        ...statistics.byEvent.map((event) => [
          event.sessionId,
          event.title,
          formatEventDate(event.openAt),
          event.periodLabel ?? 'Không gắn tiết học',
          event.absenceCount,
        ]),
      ]),
      'Theo su kien',
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        [
          'STT',
          'MSSV',
          'Họ và tên',
          'Lớp / khóa',
          'Khoa',
          'Tổng buổi vắng',
          'Buổi vắng học / Sự kiện',
          'Thời gian mở',
          'Tiết học',
          'Ghi chú',
        ],
        ...detailRows.map((row, index) => [index + 1, ...row]),
      ]),
      'Chi tiet vang',
    );

    const rangeLabel =
      appliedRange.from || appliedRange.to
        ? `${
            appliedRange.from
              ? toDateInputValue(new Date(appliedRange.from))
              : 'dau'
          }-${
            appliedRange.to
              ? toDateInputValue(new Date(appliedRange.to))
              : 'nay'
          }`
        : 'tat-ca';
    XLSX.writeFile(workbook, `thong-ke-vang-hoc-${rangeLabel}.xlsx`);
  };

  const classOptions = useMemo(
    () =>
      (statistics?.faculties ?? [])
        .filter(
          (faculty) =>
            !facultyFilter ||
            String(faculty.facultyCode ?? 'unassigned') === facultyFilter,
        )
        .flatMap((faculty) =>
          faculty.classes.map((classGroup) => ({
            key: getClassKey(faculty.facultyCode, classGroup.cohort),
            name: classGroup.name,
          })),
        ),
    [facultyFilter, statistics],
  );

  const filteredFaculties = useMemo(
    () =>
      filterFacultyGroups(
        statistics?.faculties ?? [],
        facultyFilter,
        classFilter,
        studentSearch,
      ),
    [classFilter, facultyFilter, statistics, studentSearch],
  );

  const periodChart = useMemo(
    () =>
      (statistics?.byPeriod ?? []).map((period) => ({
        label: period.label,
        value: period.absenceCount,
      })),
    [statistics],
  );
  const eventPieChart = useMemo(() => {
    const events = statistics?.byEvent ?? [];
    const items: BarItem[] = events.slice(0, 6).map((event, index) => ({
      label: event.title,
      value: event.absenceCount,
      color: CHART_COLORS[index % CHART_COLORS.length],
      detail: `${formatEventDate(event.openAt)} · ${
        event.periodLabel ?? 'Không gắn tiết học'
      }`,
    }));
    const remainingEvents = events.slice(6);
    const remainingAbsences = remainingEvents.reduce(
      (total, event) => total + event.absenceCount,
      0,
    );
    if (remainingAbsences > 0) {
      items.push({
        label: 'Khác',
        value: remainingAbsences,
        color: OTHER_CHART_COLOR,
        detail: `${remainingEvents.length} sự kiện`,
      });
    }
    return items;
  }, [statistics]);

  return (
    <PageContainer className="overflow-y-auto bg-slate-50">
      <div className="mx-auto w-full max-w-[1600px] space-y-5 p-4 sm:p-6 xl:p-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
              Báo cáo chuyên cần
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-950">
              Thống kê vắng học
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-600">
              Thống kê bản ghi vắng ở các buổi đã kết thúc, theo tiết học, sự kiện,
              khoa theo mã đầu của trường Khóa và lớp theo toàn bộ giá trị
              (ví dụ CTK47B). Buổi bị hủy được loại trừ.
            </p>
          </div>
          <form
            onSubmit={applyDateFilter}
            className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm"
          >
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-600">
                Khoảng nhanh
              </span>
              <div className="flex h-10 items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                {[
                  { label: '7 ngày', value: '7days', days: 7 as const },
                  { label: '30 ngày', value: '30days', days: 30 as const },
                  { label: 'Tất cả', value: 'all', days: null },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    disabled={isLoading}
                    aria-pressed={selectedQuickRange === option.value}
                    onClick={() => applyQuickRange(option.days)}
                    className={`h-9 rounded-md px-2.5 text-xs font-semibold transition disabled:cursor-wait disabled:opacity-50 ${
                      selectedQuickRange === option.value
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="text-xs font-medium text-slate-600">
              Từ ngày
              <input
                type="date"
                value={fromDay}
                max={toDay || undefined}
                aria-invalid={Boolean(dateRangeError)}
                aria-describedby={
                  dateRangeError ? 'date-range-error' : undefined
                }
                onChange={(event) => {
                  setFromDay(event.target.value);
                  setSelectedQuickRange('custom');
                }}
                className={`mt-1 block rounded-lg border px-2.5 py-2 text-sm text-slate-800 ${
                  dateRangeError ? 'border-rose-400' : 'border-slate-300'
                }`}
              />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Đến ngày
              <input
                type="date"
                value={toDay}
                min={fromDay || undefined}
                aria-invalid={Boolean(dateRangeError)}
                aria-describedby={
                  dateRangeError ? 'date-range-error' : undefined
                }
                onChange={(event) => {
                  setToDay(event.target.value);
                  setSelectedQuickRange('custom');
                }}
                className={`mt-1 block rounded-lg border px-2.5 py-2 text-sm text-slate-800 ${
                  dateRangeError ? 'border-rose-400' : 'border-slate-300'
                }`}
              />
            </label>
            {dateRangeError && (
              <p
                id="date-range-error"
                role="alert"
                className="basis-full text-xs font-medium text-rose-700"
              >
                {dateRangeError}
              </p>
            )}
            <button
              type="submit"
              disabled={isLoading || Boolean(dateRangeError)}
              className="h-10 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-wait disabled:opacity-50"
            >
              Áp dụng
            </button>
            <button
              type="button"
              disabled={isLoading || (!fromDay && !toDay)}
              onClick={() => applyQuickRange(null)}
              className="h-10 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Xóa lọc
            </button>
            <button
              type="button"
              disabled={!statistics || isLoading}
              onClick={exportExcel}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <MdFileDownload aria-hidden="true" className="h-4 w-4" />
              Xuất Excel
            </button>
          </form>
        </header>

        {error && statistics && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadStatistics(appliedRange)}
              className="shrink-0 font-semibold underline"
            >
              Thử lại
            </button>
          </div>
        )}

        {isLoading && !statistics ? (
          <div className="rounded-xl border border-slate-200 bg-white">
            <DataState variant="loading" title="Đang tải thống kê vắng học…" />
          </div>
        ) : error && !statistics ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50 p-5 text-rose-900 shadow-sm"
          >
            <div>
              <h2 className="font-semibold">Không tải được thống kê</h2>
              <p className="mt-1 text-sm">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => void loadStatistics(appliedRange)}
              disabled={isLoading}
              className="rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
            >
              Thử lại
            </button>
          </div>
        ) : statistics ? (
          <>
            <section
              aria-label="Tổng quan vắng học"
              className="grid gap-3 sm:grid-cols-3"
            >
              {[
                {
                  label: 'Tổng lượt vắng',
                  value: statistics.totalAbsences,
                  description: 'Bản ghi trạng thái absent',
                  Icon: MdPersonOff,
                  cardStyle: 'border-l-4 border-l-rose-500',
                  iconStyle: 'text-rose-600',
                  valueStyle: 'text-rose-700',
                },
                {
                  label: 'Sinh viên có vắng',
                  value: statistics.affectedStudentCount,
                  description: `Trung bình ${
                    statistics.affectedStudentCount
                      ? (
                          statistics.totalAbsences /
                          statistics.affectedStudentCount
                        ).toFixed(1)
                      : '0.0'
                  } lượt/SV`,
                  Icon: MdGroups,
                  cardStyle: 'border-l-4 border-l-amber-500',
                  iconStyle: 'text-amber-600',
                  valueStyle: 'text-amber-700',
                },
                {
                  label: 'Sự kiện có vắng',
                  value: statistics.affectedSessionCount,
                  description: 'Phiên đã kết thúc',
                  Icon: MdEventNote,
                  cardStyle: 'border-l-4 border-l-emerald-600',
                  iconStyle: 'text-emerald-700',
                  valueStyle: 'text-emerald-800',
                },
              ].map((item) => (
                <article
                  key={item.label}
                  className={`rounded-xl border border-slate-200 bg-white p-3 shadow-sm ${item.cardStyle}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="ui-uppercase-label">
                        {item.label}
                      </p>
                      <p
                        className={`ui-kpi-value mt-0.5 ${item.valueStyle}`}
                      >
                        {item.value}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {item.description}
                      </p>
                    </div>
                    <item.Icon
                      aria-hidden="true"
                      className={`mt-1 h-5 w-5 shrink-0 ${item.iconStyle}`}
                    />
                  </div>
                </article>
              ))}
            </section>

            <section
              aria-label="Biểu đồ vắng học"
              className="grid gap-4 xl:grid-cols-2"
            >
              <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-4">
                  <h2 className="text-base font-semibold text-slate-900">
                    Lượt vắng theo tiết
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Cột thể hiện số lượt vắng trong từng khung giờ.
                  </p>
                </div>
                <VerticalBarChart
                  items={periodChart}
                  emptyMessage="Chưa có dữ liệu tiết học."
                />
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-4">
                  <h2 className="text-base font-semibold text-slate-900">
                    Lượt vắng theo sự kiện
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Tỷ trọng lượt vắng theo sự kiện; các sự kiện còn lại được gộp vào “Khác”.
                  </p>
                </div>
                <PieChart
                  items={eventPieChart}
                  emptyMessage="Chưa có sự kiện điểm danh."
                />
              </article>
            </section>

            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <header className="border-b border-slate-200 p-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-slate-900">
                        Danh sách sinh viên vắng theo khoa và lớp
                      </h2>
                      <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                        Chỉ lọc danh sách bên dưới
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Khoa xác định theo mã đầu của trường Khóa; lớp theo toàn bộ
                      giá trị như CTK47B. Mở khoa/lớp hoặc sinh viên để xem sự kiện.
                    </p>
                  </div>
                  <span className="text-xs tabular-nums text-slate-500">
                    {filteredFaculties.reduce(
                      (total, faculty) =>
                        total +
                        faculty.classes.reduce(
                          (classTotal, classGroup) =>
                            classTotal + classGroup.students.length,
                          0,
                        ),
                      0,
                    )}{' '}
                    sinh viên trong danh sách
                  </span>
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-3">
                  <label className="text-xs font-medium text-slate-600">
                    Khoa
                    <select
                      value={facultyFilter}
                      onChange={(event) => {
                        setFacultyFilter(event.target.value);
                        setClassFilter('');
                      }}
                      className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="">Tất cả khoa</option>
                      {(statistics.faculties ?? []).map((faculty) => (
                        <option
                          key={faculty.facultyCode ?? 'unassigned'}
                          value={faculty.facultyCode ?? 'unassigned'}
                        >
                          {faculty.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium text-slate-600">
                    Lớp / khóa
                    <select
                      value={classFilter}
                      onChange={(event) => setClassFilter(event.target.value)}
                      className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="">Tất cả lớp</option>
                      {classOptions.map((classOption) => (
                        <option key={classOption.key} value={classOption.key}>
                          {classOption.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium text-slate-600">
                    Tìm sinh viên
                    <input
                      type="search"
                      value={studentSearch}
                      onChange={(event) => setStudentSearch(event.target.value)}
                      placeholder="Tên hoặc mã sinh viên"
                      className="mt-1 block h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </label>
                </div>
              </header>
              <FacultyAbsenceList faculties={filteredFaculties} />
            </section>
          </>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white">
            <DataState
              variant="empty"
              title="Chưa có dữ liệu thống kê"
              description="Thử tải lại hoặc chọn khoảng thời gian khác."
            />
          </div>
        )}
      </div>
    </PageContainer>
  );
};

export default AbsenceStatisticsPage;
