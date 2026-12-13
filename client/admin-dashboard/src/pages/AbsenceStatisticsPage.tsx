import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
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
};

const CHART_COLORS = [
  '#2563eb',
  '#7c3aed',
  '#e11d48',
  '#0d9488',
  '#d97706',
  '#4f46e5',
  '#0891b2',
  '#64748b',
] as const;

const formatEventDate = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));

const dateAtLocalStart = (value: string) =>
  new Date(`${value}T00:00:00`).toISOString();

const dateAtLocalEnd = (value: string) =>
  new Date(`${value}T23:59:59.999`).toISOString();

const VerticalBarChart = ({
  items,
  emptyMessage,
}: {
  items: BarItem[];
  emptyMessage: string;
}) => {
  const chartItems = items.filter((item) => item.value > 0);
  if (chartItems.length === 0) {
    return (
      <p className="rounded-lg bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
        {emptyMessage}
      </p>
    );
  }

  const width = Math.max(560, chartItems.length * 84);
  const height = 280;
  const left = 44;
  const right = 16;
  const top = 20;
  const bottom = 64;
  const plotHeight = height - top - bottom;
  const plotWidth = width - left - right;
  const slotWidth = plotWidth / chartItems.length;
  const barWidth = Math.min(42, slotWidth * 0.58);
  const maximum = Math.max(...chartItems.map((item) => item.value));

  return (
    <div className="overflow-x-auto">
      <svg
        role="img"
        aria-label="Biểu đồ cột lượt vắng theo tiết"
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto"
        style={{ width: `${width}px`, maxWidth: 'none' }}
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
                stroke="#e2e8f0"
                strokeDasharray={fraction === 0 ? undefined : '3 4'}
              />
              <text
                x={left - 8}
                y={y + 4}
                textAnchor="end"
                fill="#64748b"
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
          const label =
            item.label.length > 14
              ? `${item.label.slice(0, 13)}…`
              : item.label;

          return (
            <g key={`${item.label}:${index}`}>
              <title>{`${item.label}: ${item.value} lượt vắng`}</title>
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={Math.max(barHeight, 1)}
                rx="5"
                fill="#2563eb"
              />
              <text
                x={center}
                y={Math.max(y - 7, 12)}
                textAnchor="middle"
                fill="#334155"
                fontSize="11"
                fontWeight="600"
              >
                {item.value}
              </text>
              <text
                x={center}
                y={height - bottom + 20}
                textAnchor="middle"
                fill="#475569"
                fontSize="10"
              >
                {label}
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
  const chartItems = items.filter((item) => item.value > 0);
  const total = chartItems.reduce((sum, item) => sum + item.value, 0);
  if (total === 0) {
    return (
      <p className="rounded-lg bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
        {emptyMessage}
      </p>
    );
  }

  let accumulated = 0;
  const slices = chartItems.map((item, index) => {
    const startAngle = -90 + (accumulated / total) * 360;
    accumulated += item.value;
    const endAngle = -90 + (accumulated / total) * 360;
    return {
      item,
      color: CHART_COLORS[index % CHART_COLORS.length],
      startAngle,
      endAngle,
      percentage: (item.value / total) * 100,
    };
  });
  const singleSlice = slices.length === 1 ? slices[0] : null;

  return (
    <div className="grid items-center gap-5 sm:grid-cols-[minmax(180px,240px)_1fr]">
      <svg
        role="img"
        aria-label="Biểu đồ tròn lượt vắng theo sự kiện"
        viewBox="0 0 220 220"
        className="mx-auto w-full max-w-[240px]"
      >
        <title>Biểu đồ tròn lượt vắng theo sự kiện</title>
        {singleSlice ? (
          <circle cx="110" cy="110" r="96" fill={singleSlice.color}>
            <title>{`${singleSlice.item.label}: ${singleSlice.item.value} lượt vắng (100%)`}</title>
          </circle>
        ) : (
          slices.map((slice, index) => (
            <path
              key={`${slice.item.label}:${index}`}
              d={getPieSlicePath(slice.startAngle, slice.endAngle)}
              fill={slice.color}
            >
              <title>{`${slice.item.label}: ${slice.item.value} lượt vắng (${slice.percentage.toFixed(1)}%)`}</title>
            </path>
          ))
        )}
      </svg>
      <div className="min-w-0">
        <ul className="space-y-2">
          {slices.map((slice, index) => (
            <li
              key={`${slice.item.label}:${index}`}
              className="flex items-start gap-2 text-xs"
            >
              <span
                aria-hidden="true"
                className="mt-0.5 h-3 w-3 shrink-0 rounded-sm"
                style={{ backgroundColor: slice.color }}
              />
              <span className="min-w-0 flex-1">
                <span
                  className="block truncate font-medium text-slate-700"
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
              <span className="shrink-0 tabular-nums text-slate-600">
                {slice.item.value} · {slice.percentage.toFixed(1)}%
              </span>
            </li>
          ))}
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
          className="overflow-hidden rounded-lg border border-slate-200"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800">
            <span>{faculty.name}</span>
            <span className="shrink-0 text-xs tabular-nums text-slate-600">
              {faculty.absenceCount} lượt vắng · {faculty.classes.length} lớp
            </span>
          </summary>
          <div className="space-y-3 p-3">
            {faculty.classes.map((classGroup) => (
              <details
                key={getClassKey(faculty.facultyCode, classGroup.cohort)}
                className="overflow-hidden rounded-lg border border-slate-100"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium text-slate-700">
                  <span>{classGroup.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-slate-500">
                    {classGroup.absenceCount} lượt vắng · {classGroup.students.length} sinh viên
                  </span>
                </summary>
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {classGroup.students.map((student) => (
                    <details key={student.userId} className="px-3 py-2.5">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm">
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-slate-800">
                            {student.fullname}
                          </span>
                          <span className="font-mono text-xs text-slate-500">
                            {student.userCode}
                          </span>
                        </span>
                        <span className="shrink-0 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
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

  const applyDateFilter = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (fromDay && toDay && fromDay > toDay) {
      setError('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
      return;
    }
    void loadStatistics({
      ...(fromDay ? { from: dateAtLocalStart(fromDay) } : {}),
      ...(toDay ? { to: dateAtLocalEnd(toDay) } : {}),
    });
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
    const items = events.slice(0, 7).map((event) => ({
      label: event.title,
      value: event.absenceCount,
      detail: `${formatEventDate(event.openAt)} · ${
        event.periodLabel ?? 'Không gắn tiết học'
      }`,
    }));
    const remainingEvents = events.slice(7);
    const remainingAbsences = remainingEvents.reduce(
      (total, event) => total + event.absenceCount,
      0,
    );
    if (remainingAbsences > 0) {
      items.push({
        label: 'Khác',
        value: remainingAbsences,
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
            <label className="text-xs font-medium text-slate-600">
              Từ ngày
              <input
                type="date"
                value={fromDay}
                max={toDay || undefined}
                onChange={(event) => setFromDay(event.target.value)}
                className="mt-1 block rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-800"
              />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Đến ngày
              <input
                type="date"
                value={toDay}
                min={fromDay || undefined}
                onChange={(event) => setToDay(event.target.value)}
                className="mt-1 block rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-800"
              />
            </label>
            <button
              type="submit"
              disabled={isLoading}
              className="h-10 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-wait disabled:opacity-50"
            >
              Áp dụng
            </button>
            <button
              type="button"
              disabled={isLoading || (!appliedRange.from && !appliedRange.to)}
              onClick={() => {
                setFromDay('');
                setToDay('');
                void loadStatistics();
              }}
              className="h-10 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Xóa lọc
            </button>
          </form>
        </header>

        {error && (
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
        ) : statistics ? (
          <>
            <section
              aria-label="Tổng quan vắng học"
              className="grid gap-3 sm:grid-cols-3"
            >
              {[
                { label: 'Tổng lượt vắng', value: statistics.totalAbsences },
                {
                  label: 'Sinh viên có vắng',
                  value: statistics.affectedStudentCount,
                },
                {
                  label: 'Sự kiện có vắng',
                  value: statistics.affectedSessionCount,
                },
              ].map((item) => (
                <article
                  key={item.label}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <p className="text-sm text-slate-500">{item.label}</p>
                  <p className="mt-1 text-3xl font-bold tabular-nums text-slate-950">
                    {item.value}
                  </p>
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
                    <h2 className="text-base font-semibold text-slate-900">
                      Danh sách sinh viên vắng theo khoa và lớp
                    </h2>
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
