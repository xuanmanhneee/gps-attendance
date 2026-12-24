import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MdChevronLeft,
  MdChevronRight,
  MdEmail,
  MdFileDownload,
  MdSearch,
} from 'react-icons/md';
import * as XLSX from 'xlsx';
import type { SectionAbsenceAlertCandidate } from '@gps-attendance/shared';
import { courseSectionsApi } from '../api/course-sections.api';
import type { CourseSectionAttendanceOverview } from '../api/course-sections.api';
import type { TeachingSectionOption } from '../api/attendance-sessions.api';
import { DataState } from '../components/ui/DataState';
import { PageContainer } from '../components/ui/PageContainer';

const ATTENDANCE_PAGE_SIZE = 6;
const ABSENCE_FEEDBACK_PAGE_SIZE = 10;

type AlertFilter = 'all' | 'red' | 'yellow' | 'normal';

const getAlertLevel = (absentCount: number): Exclude<AlertFilter, 'all'> =>
  absentCount >= 3 ? 'red' : absentCount >= 2 ? 'yellow' : 'normal';

const formatCount = (value: number) => value.toLocaleString('vi-VN');

type AttendanceChartItem = {
  label: string;
  value: number;
  color: string;
};

const AttendanceDonutChart = ({
  items,
  total,
}: {
  items: AttendanceChartItem[];
  total: number;
}) => {
  const radius = 72;
  const circumference = 2 * Math.PI * radius;
  const segments = items.map((item, itemIndex) => {
    const length = total > 0 ? (item.value / total) * circumference : 0;
    const offset = items
      .slice(0, itemIndex)
      .reduce(
        (sum, previous) =>
          sum + (total > 0 ? (previous.value / total) * circumference : 0),
        0,
      );
    return { ...item, length, offset };
  });

  return (
    <div className="grid items-center gap-5 sm:grid-cols-[minmax(180px,240px)_1fr]">
      <div className="relative mx-auto w-full max-w-[240px]">
        <svg
          role="img"
          aria-label={`Tỷ lệ trạng thái điểm danh trên tổng ${formatCount(total)} lượt`}
          viewBox="0 0 220 220"
          className="block w-full"
        >
          <title>{`Tỷ lệ trạng thái điểm danh, tổng ${formatCount(total)} lượt`}</title>
          <circle
            cx="110"
            cy="110"
            r={radius}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth="28"
          />
          {segments.map((segment) => (
            <circle
              key={segment.label}
              cx="110"
              cy="110"
              r={radius}
              fill="none"
              stroke={segment.color}
              strokeWidth="28"
              strokeDasharray={`${segment.length} ${circumference - segment.length}`}
              strokeDashoffset={-segment.offset}
              transform="rotate(-90 110 110)"
            >
              <title>{`${segment.label}: ${formatCount(segment.value)} lượt`}</title>
            </circle>
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-bold tabular-nums text-slate-900">
            {formatCount(total)}
          </span>
          <span className="text-xs text-slate-500">lượt</span>
        </div>
      </div>
      <ul className="space-y-3">
        {items.map((item) => {
          const percentage = total > 0 ? (item.value / total) * 100 : 0;
          return (
            <li
              key={item.label}
              className="flex items-center gap-2 text-sm"
            >
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              <span className="min-w-0 flex-1 font-medium text-slate-700">
                {item.label}
              </span>
              <span className="shrink-0 text-right tabular-nums text-slate-600">
                {formatCount(item.value)} lượt · {percentage.toFixed(1)}%
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

type SessionAbsenceChartItem = {
  id: number;
  label: string;
  title: string;
  value: number;
};

const AbsenceBySessionChart = ({
  items,
}: {
  items: SessionAbsenceChartItem[];
}) => {
  if (items.length === 0) {
    return (
      <p className="rounded-lg bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
        Chưa có buổi học đã kết thúc để thống kê.
      </p>
    );
  }

  const width = Math.max(560, items.length * 68);
  const height = 240;
  const left = 34;
  const right = 16;
  const top = 24;
  const bottom = 38;
  const plotHeight = height - top - bottom;
  const plotWidth = width - left - right;
  const slotWidth = plotWidth / items.length;
  const barWidth = Math.min(42, slotWidth * 0.58);
  const maximum = Math.max(1, ...items.map((item) => item.value));
  const tickValues = [...new Set([maximum, Math.round(maximum / 2), 0])];

  return (
    <div className="overflow-x-auto">
      <svg
        role="img"
        aria-label={`Lượt vắng theo ${items.length} buổi học đã kết thúc`}
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full"
        style={{ minWidth: `${width}px` }}
        preserveAspectRatio="xMidYMid meet"
      >
        <title>Lượt vắng theo buổi học</title>
        {tickValues.map((value) => {
          const y = top + plotHeight * (1 - value / maximum);
          return (
            <g key={value}>
              <line
                x1={left}
                x2={width - right}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeDasharray={value === 0 ? undefined : '3 4'}
              />
              <text
                x={left - 7}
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
        {items.map((item, index) => {
          const barHeight = (item.value / maximum) * plotHeight;
          const x = left + slotWidth * index + (slotWidth - barWidth) / 2;
          const y = top + plotHeight - barHeight;
          const center = left + slotWidth * index + slotWidth / 2;
          return (
            <g key={item.id}>
              <title>{`${item.label} · ${item.title}: ${formatCount(item.value)} lượt vắng`}</title>
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={Math.max(barHeight, 1)}
                rx="5"
                fill="#e45b52"
              />
              <text
                x={center}
                y={Math.max(y - 7, 14)}
                textAnchor="middle"
                fill="#7f1d1d"
                fontSize="11"
                fontWeight="600"
              >
                {formatCount(item.value)}
              </text>
              <text
                x={center}
                y={height - bottom + 19}
                textAnchor="middle"
                fill="#64748b"
                fontSize="10"
              >
                {item.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

const OrganizerAbsenceStatisticsPage = () => {
  const [sections, setSections] = useState<TeachingSectionOption[]>([]);
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [overview, setOverview] =
    useState<CourseSectionAttendanceOverview | null>(null);
  const [search, setSearch] = useState('');
  const [alertFilter, setAlertFilter] = useState<AlertFilter>('all');
  const [absenceSort, setAbsenceSort] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [isLoadingSections, setIsLoadingSections] = useState(true);
  const [isLoadingOverview, setIsLoadingOverview] = useState(false);
  const [isSendingAbsenceFeedback, setIsSendingAbsenceFeedback] =
    useState(false);
  const [
    isLoadingAbsenceFeedbackRecipients,
    setIsLoadingAbsenceFeedbackRecipients,
  ] = useState(false);
  const [isAbsenceFeedbackDialogOpen, setIsAbsenceFeedbackDialogOpen] =
    useState(false);
  const [absenceFeedbackRecipients, setAbsenceFeedbackRecipients] = useState<
    SectionAbsenceAlertCandidate[]
  >([]);
  const [selectedAbsenceFeedbackUserIds, setSelectedAbsenceFeedbackUserIds] =
    useState<number[]>([]);
  const [absenceFeedbackRecipientPage, setAbsenceFeedbackRecipientPage] =
    useState(1);
  const absenceFeedbackRecipientsRef = useRef<HTMLDivElement>(null);
  const [absenceFeedbackStatus, setAbsenceFeedbackStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    courseSectionsApi
      .list()
      .then((data) => {
        if (!active) return;
        setSections(data);
        setSelectedSectionId((current) =>
          current || (data[0] ? String(data[0].id) : ''),
        );
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Không tải được danh sách lớp được phân công.',
          );
        }
      })
      .finally(() => {
        if (active) setIsLoadingSections(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const sectionId = Number(selectedSectionId);
    if (!Number.isSafeInteger(sectionId) || sectionId < 1) {
      setOverview(null);
      return;
    }

    let active = true;
    setIsLoadingOverview(true);
    setError(null);
    courseSectionsApi
      .getAttendanceOverview(sectionId)
      .then((data) => {
        if (active) setOverview(data);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setOverview(null);
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Không tải được thống kê chuyên cần của lớp.',
          );
        }
      })
      .finally(() => {
        if (active) setIsLoadingOverview(false);
      });
    return () => {
      active = false;
    };
  }, [selectedSectionId]);

  const filteredStudents = useMemo(() => {
    const normalized = search.trim().toLocaleLowerCase('vi');
    return (overview?.students ?? []).filter(
      (student) => {
        const matchesSearch =
          !normalized ||
          `${student.fullname} ${student.code}`
            .toLocaleLowerCase('vi')
            .includes(normalized);
        const matchesAlert =
          alertFilter === 'all' ||
          getAlertLevel(student.absentCount) === alertFilter;
        return matchesSearch && matchesAlert;
      },
    ).sort((first, second) => {
      const absenceDifference =
        absenceSort === 'desc'
          ? second.absentCount - first.absentCount
          : first.absentCount - second.absentCount;
      return (
        absenceDifference ||
        first.fullname.localeCompare(second.fullname, 'vi') ||
        first.code.localeCompare(second.code, 'vi')
      );
    });
  }, [overview, search, alertFilter, absenceSort]);

  const alertCounts = useMemo(() => {
    const counts: Record<Exclude<AlertFilter, 'all'>, number> = {
      red: 0,
      yellow: 0,
      normal: 0,
    };
    for (const student of overview?.students ?? []) {
      counts[getAlertLevel(student.absentCount)] += 1;
    }
    return counts;
  }, [overview]);

  const totals = useMemo(
    () =>
      (overview?.students ?? []).reduce(
        (total, student) => ({
          present: total.present + student.presentCount,
          late: total.late + student.lateCount,
          absent: total.absent + student.absentCount,
          excused: total.excused + student.excusedCount,
          records: total.records + student.totalRecords,
        }),
        { present: 0, late: 0, absent: 0, excused: 0, records: 0 },
      ),
    [overview],
  );
  const attendanceRate = totals.records
    ? Math.round(
        ((totals.present + totals.late + totals.excused) / totals.records) *
          100,
      )
    : 0;

  const donutItems = [
    { label: 'Có mặt', value: totals.present, color: '#16a34a' },
    { label: 'Đi trễ', value: totals.late, color: '#f59e0b' },
    { label: 'Vắng', value: totals.absent, color: '#e45b52' },
    ...(totals.excused > 0
      ? [{ label: 'Được miễn', value: totals.excused, color: '#64748b' }]
      : []),
  ];

  const sessionChartItems = useMemo(
    () =>
      (overview?.sessions ?? [])
        .filter(
          (session) =>
            session.isCompleted && session.status !== 'cancelled',
        )
        .slice()
        .sort(
          (first, second) =>
            new Date(first.openAt).getTime() -
            new Date(second.openAt).getTime(),
        )
        .map((session, index) => ({
          id: session.id,
          label: `B${index + 1}`,
          title: session.title,
          value: session.absentCount,
        })),
    [overview],
  );

  const pageCount = Math.max(
    1,
    Math.ceil(filteredStudents.length / ATTENDANCE_PAGE_SIZE),
  );
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * ATTENDANCE_PAGE_SIZE;
  const pageStudents = filteredStudents.slice(
    pageStart,
    pageStart + ATTENDANCE_PAGE_SIZE,
  );
  const pageNumbers: Array<number | 'ellipsis'> =
    pageCount <= 5
      ? Array.from({ length: pageCount }, (_, index) => index + 1)
      : currentPage <= 3
        ? [1, 2, 3, 'ellipsis', pageCount]
        : currentPage >= pageCount - 2
          ? [1, 'ellipsis', pageCount - 2, pageCount - 1, pageCount]
          : [
              1,
              'ellipsis',
              currentPage - 1,
              currentPage,
              currentPage + 1,
              'ellipsis',
              pageCount,
            ];

  const exportExcel = () => {
    if (!overview) return;
    const formatDateTimeVn = (value: string) =>
      new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(new Date(value));
    const summaryRows = overview.students.map((student, index) => {
      const absentSessions = student.absentSessions ?? [];
      const absentSummary = absentSessions
        .map(
          (session) =>
            `${session.title} (${formatDateTimeVn(session.openAt)})`,
        )
        .join('; ');
      const notesSummary = absentSessions
        .map((session) =>
          session.note?.trim()
            ? `${formatDateTimeVn(session.openAt)}: ${session.note.trim()}`
            : '',
        )
        .filter(Boolean)
        .join('; ');
      return {
        STT: index + 1,
        MSSV: student.code,
        'Họ và tên': student.fullname,
        Email: student.email ?? '',
        'Lớp': student.cohort ?? '',
        'Có mặt': student.presentCount,
        'Đi trễ': student.lateCount,
        'Vắng': student.absentCount,
        'Được miễn': student.excusedCount,
        'Tỷ lệ vắng (%)': student.absenceRate,
        'Tỷ lệ chuyên cần (%)': student.attendanceRate,
        'Cảnh báo':
          student.absentCount >= 3
            ? 'Đỏ'
            : student.absentCount >= 2
              ? 'Vàng'
              : 'Bình thường',
        'Các buổi vắng học': absentSummary,
        'Ghi chú': notesSummary,
      };
    });
    const detailRows = overview.students.flatMap((student) =>
      (student.absentSessions ?? []).map((session) => [
        student.code,
        student.fullname,
        student.email ?? '',
        student.cohort ?? '',
        session.title,
        formatDateTimeVn(session.openAt),
        session.periodLabel ?? 'Không gắn tiết học',
        session.note?.trim() ?? '',
      ]),
    );
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(summaryRows),
      'Chuyen can',
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        [
          'STT',
          'MSSV',
          'Họ và tên',
          'Email',
          'Lớp',
          'Buổi vắng học / Phiên',
          'Thời gian mở',
          'Tiết học',
          'Ghi chú',
        ],
        ...detailRows.map((row, index) => [index + 1, ...row]),
      ]),
      'Chi tiet vang',
    );
    XLSX.writeFile(
      workbook,
      `chuyen-can-${overview.section.code}-${overview.section.term.academicYear}-HK${overview.section.term.semester}.xlsx`,
    );
  };

  const selectedSection = sections.find(
    ({ id }) => String(id) === selectedSectionId,
  );
  const absenceFeedbackCandidates =
    overview && String(overview.section.id) === selectedSectionId
      ? overview.students.filter(
          ({ absentCount }) => getAlertLevel(absentCount) === 'red',
        )
      : [];
  const selectableAbsenceFeedbackRecipients = absenceFeedbackRecipients.filter(
    ({ hasVerifiedEmail }) => hasVerifiedEmail,
  );
  const absenceFeedbackRecipientPageCount = Math.max(
    1,
    Math.ceil(
      absenceFeedbackRecipients.length / ABSENCE_FEEDBACK_PAGE_SIZE,
    ),
  );
  const currentAbsenceFeedbackRecipientPage = Math.min(
    absenceFeedbackRecipientPage,
    absenceFeedbackRecipientPageCount,
  );
  const visibleAbsenceFeedbackRecipients = absenceFeedbackRecipients.slice(
    (currentAbsenceFeedbackRecipientPage - 1) *
      ABSENCE_FEEDBACK_PAGE_SIZE,
    currentAbsenceFeedbackRecipientPage * ABSENCE_FEEDBACK_PAGE_SIZE,
  );
  const allAbsenceFeedbackRecipientsSelected =
    selectableAbsenceFeedbackRecipients.length > 0 &&
    selectableAbsenceFeedbackRecipients.every(({ userId }) =>
      selectedAbsenceFeedbackUserIds.includes(userId),
    );

  const openAbsenceFeedbackDialog = async () => {
    if (
      !overview ||
      String(overview.section.id) !== selectedSectionId ||
      absenceFeedbackCandidates.length === 0
    ) {
      return;
    }

    setIsLoadingAbsenceFeedbackRecipients(true);
    setAbsenceFeedbackStatus(null);
    setAbsenceFeedbackRecipients([]);
    setSelectedAbsenceFeedbackUserIds([]);
    setAbsenceFeedbackRecipientPage(1);
    try {
      const recipients =
        await courseSectionsApi.listAbsenceFeedbackRecipients(
          overview.section.id,
        );
      setAbsenceFeedbackRecipients(recipients);
      setIsAbsenceFeedbackDialogOpen(true);
    } catch (loadError) {
      setAbsenceFeedbackStatus({
        type: 'error',
        message:
          loadError instanceof Error
            ? loadError.message
            : 'Không thể tải danh sách sinh viên đủ điều kiện gửi email.',
      });
    } finally {
      setIsLoadingAbsenceFeedbackRecipients(false);
    }
  };

  const sendAbsenceFeedback = async () => {
    const selectableRecipientIds = new Set(
      selectableAbsenceFeedbackRecipients.map(({ userId }) => userId),
    );
    const selectedUserIds = selectedAbsenceFeedbackUserIds.filter((userId) =>
      selectableRecipientIds.has(userId),
    );
    if (
      !overview ||
      String(overview.section.id) !== selectedSectionId ||
      selectedUserIds.length === 0
    ) {
      return;
    }

    setIsSendingAbsenceFeedback(true);
    setAbsenceFeedbackStatus(null);
    try {
      const result = await courseSectionsApi.sendAbsenceFeedback(
        overview.section.id,
        selectedUserIds,
      );
      setAbsenceFeedbackStatus({
        type: result.failedDeliveryCount > 0 ? 'error' : 'success',
        message:
          `Đủ điều kiện: ${result.eligibleStudentCount}; ` +
          `đã gửi: ${result.sentStudentEmailCount}; ` +
          `bỏ qua do email chưa xác minh: ${result.skippedStudentEmailCount}; ` +
          `đã gửi trước đó: ${result.alreadySentCount}; ` +
          `gửi lỗi: ${result.failedDeliveryCount}.`,
      });
      setIsAbsenceFeedbackDialogOpen(false);
      setSelectedAbsenceFeedbackUserIds([]);
    } catch (sendError) {
      setAbsenceFeedbackStatus({
        type: 'error',
        message:
          sendError instanceof Error
            ? sendError.message
            : 'Không thể gửi email phản hồi vắng học.',
      });
    } finally {
      setIsSendingAbsenceFeedback(false);
    }
  };

  return (
    <PageContainer className="overflow-y-auto bg-slate-50">
      <div className="mx-auto w-full max-w-[1500px] space-y-5 p-4 sm:p-6 xl:p-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
              Báo cáo giảng viên
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-950">
              Thống kê vắng học
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Chỉ tổng hợp lớp học phần bạn đang phụ trách; phiên bị hủy không
              tính vào số liệu.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-slate-600">
              Lớp học phần
              <select
                value={selectedSectionId}
                onChange={(event) => {
                  setSelectedSectionId(event.target.value);
                  setPage(1);
                  setAbsenceFeedbackStatus(null);
                  setIsAbsenceFeedbackDialogOpen(false);
                  setAbsenceFeedbackRecipients([]);
                  setSelectedAbsenceFeedbackUserIds([]);
                  setAbsenceFeedbackRecipientPage(1);
                }}
                disabled={
                  isLoadingSections ||
                  isLoadingAbsenceFeedbackRecipients ||
                  isSendingAbsenceFeedback ||
                  sections.length === 0
                }
                className="mt-1 block h-10 min-w-64 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                {sections.length === 0 && (
                  <option value="">
                    {isLoadingSections ? 'Đang tải lớp…' : 'Chưa có lớp được phân công'}
                  </option>
                )}
                {sections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.course.code} — {section.course.name} · {section.code} · {section.term.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={
                !overview ||
                isLoadingOverview ||
                isLoadingAbsenceFeedbackRecipients ||
                isSendingAbsenceFeedback ||
                absenceFeedbackCandidates.length === 0
              }
              onClick={() => void openAbsenceFeedbackDialog()}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-emerald-700 px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <MdEmail aria-hidden="true" className="h-4 w-4" />
              {isLoadingAbsenceFeedbackRecipients
                ? 'Đang tải người nhận…'
                : isSendingAbsenceFeedback
                ? 'Đang gửi Gmail…'
                : `Gửi Gmail (${absenceFeedbackCandidates.length})`}
            </button>
            <button
              type="button"
              onClick={exportExcel}
              disabled={!overview || isLoadingOverview}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <MdFileDownload aria-hidden="true" className="h-4 w-4" />
              Xuất Excel tổng hợp
            </button>
          </div>
        </header>

        {error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            {error}
          </p>
        )}
        {absenceFeedbackStatus && (
          <p
            role={absenceFeedbackStatus.type === 'error' ? 'alert' : 'status'}
            className={`rounded-lg border p-3 text-sm ${
              absenceFeedbackStatus.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
          >
            {absenceFeedbackStatus.message}
          </p>
        )}

        {isLoadingSections || isLoadingOverview ? (
          <div className="rounded-xl border border-slate-200 bg-white">
            <DataState variant="loading" title="Đang tải thống kê lớp…" />
          </div>
        ) : !selectedSection || !overview ? (
          <div className="rounded-xl border border-slate-200 bg-white">
            <DataState
              variant="empty"
              title="Chưa có dữ liệu lớp học phần"
              description="Liên hệ quản trị viên để được phân công lớp."
            />
          </div>
        ) : (
          <>
            <section
              aria-label="Tổng hợp chuyên cần"
              className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6"
            >
              {[
                {
                  label: 'SĨ SỐ ACTIVE',
                  value: formatCount(overview.students.length),
                  description: 'Sinh viên trong lớp',
                  accent: 'border-slate-300',
                  valueColor: 'text-slate-900',
                },
                {
                  label: 'BUỔI ĐÃ DẠY',
                  value: formatCount(overview.taughtSessionCount),
                  description: 'Phiên đã kết thúc',
                  accent: 'border-slate-300',
                  valueColor: 'text-slate-900',
                },
                {
                  label: 'LƯỢT CÓ MẶT',
                  value: formatCount(totals.present),
                  description: `trên ${formatCount(totals.records)} lượt`,
                  accent: 'border-emerald-500',
                  valueColor: 'text-emerald-700',
                },
                {
                  label: 'LƯỢT ĐI TRỄ',
                  value: formatCount(totals.late),
                  description: `trên ${formatCount(totals.records)} lượt`,
                  accent: 'border-amber-500',
                  valueColor: 'text-amber-700',
                },
                {
                  label: 'LƯỢT VẮNG',
                  value: formatCount(totals.absent),
                  description: `trên ${formatCount(totals.records)} lượt`,
                  accent: 'border-rose-500',
                  valueColor: 'text-rose-700',
                },
                {
                  label: 'CHUYÊN CẦN CHUNG',
                  value: `${attendanceRate}%`,
                  description: `${formatCount(
                    totals.present + totals.late + totals.excused,
                  )} / ${formatCount(totals.records)} lượt`,
                  accent: 'border-rose-500',
                  valueColor: 'text-rose-700',
                },
              ].map((item) => (
                <article
                  key={item.label}
                  className={`rounded-xl border border-slate-200 border-t-4 ${item.accent} bg-white p-4 shadow-sm`}
                >
                  <p className="ui-uppercase-label">
                    {item.label}
                  </p>
                  <p
                    className={`ui-kpi-value mt-1 ${item.valueColor}`}
                  >
                    {item.value}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {item.description}
                  </p>
                </article>
              ))}
            </section>

            <section
              aria-label="Biểu đồ chuyên cần"
              className="grid gap-4 xl:grid-cols-2"
            >
              <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-4">
                  <h2 className="font-semibold text-slate-900">
                    Tỷ lệ trạng thái điểm danh
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Phân phối kết quả trên tổng {formatCount(totals.records)} lượt điểm danh
                  </p>
                </div>
                <AttendanceDonutChart
                  items={donutItems}
                  total={totals.records}
                />
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-4">
                  <h2 className="font-semibold text-slate-900">
                    Lượt vắng theo buổi học
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Số lượt vắng ghi nhận qua {sessionChartItems.length} buổi học đã kết thúc
                  </p>
                </div>
                <AbsenceBySessionChart items={sessionChartItems} />
              </article>
            </section>

            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <header className="space-y-3 border-b border-slate-200 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold text-slate-900">
                    Bảng chuyên cần · {selectedSection.code}
                  </h2>
                  <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                    Vàng: ≥ 2 buổi vắng
                  </span>
                  <span className="rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 ring-1 ring-rose-200">
                    Đỏ: ≥ 3 buổi vắng
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      {
                        key: 'all' as const,
                        label: 'Tất cả',
                        count: overview.students.length,
                      },
                      {
                        key: 'red' as const,
                        label: 'Đỏ',
                        count: alertCounts.red,
                      },
                      {
                        key: 'yellow' as const,
                        label: 'Vàng',
                        count: alertCounts.yellow,
                      },
                      {
                        key: 'normal' as const,
                        label: 'Bình thường',
                        count: alertCounts.normal,
                      },
                    ].map((filter) => {
                      const isSelected = alertFilter === filter.key;
                      return (
                        <button
                          key={filter.key}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            setAlertFilter(filter.key);
                            setPage(1);
                          }}
                          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                            isSelected
                              ? 'border-emerald-700 bg-emerald-700 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50'
                          }`}
                        >
                          {filter.label} ({formatCount(filter.count)})
                        </button>
                      );
                    })}
                  </div>
                  <label className="relative block w-full sm:w-64">
                    <span className="sr-only">Tìm MSSV hoặc họ tên</span>
                    <MdSearch
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="search"
                      value={search}
                      onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                      }}
                      placeholder="Tìm MSSV hoặc họ tên..."
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                    />
                  </label>
                </div>
              </header>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1040px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-3">MSSV</th>
                      <th className="px-4 py-3">Họ tên</th>
                      <th className="px-4 py-3 text-center">Có mặt</th>
                      <th className="px-4 py-3 text-center">Đi trễ</th>
                      <th
                        aria-sort={
                          absenceSort === 'desc' ? 'descending' : 'ascending'
                        }
                        className="px-4 py-3 text-center"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setAbsenceSort((current) =>
                              current === 'desc' ? 'asc' : 'desc',
                            );
                            setPage(1);
                          }}
                          className="inline-flex items-center gap-1 font-semibold hover:text-emerald-800"
                          aria-label={`Sắp xếp theo số buổi vắng ${
                            absenceSort === 'desc' ? 'tăng dần' : 'giảm dần'
                          }`}
                        >
                          Vắng {absenceSort === 'desc' ? '↓' : '↑'}
                        </button>
                      </th>
                      <th className="px-4 py-3 text-center">Được miễn</th>
                      <th className="px-4 py-3">Tỷ lệ vắng</th>
                      <th className="px-4 py-3 text-center">Chuyên cần</th>
                      <th className="px-4 py-3">Cảnh báo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pageStudents.map((student) => {
                      const alertLevel = getAlertLevel(student.absentCount);
                      const progressColor =
                        alertLevel === 'red'
                          ? 'bg-rose-500'
                          : alertLevel === 'yellow'
                            ? 'bg-amber-500'
                            : 'bg-emerald-600';
                      return (
                        <tr key={student.id} className="hover:bg-slate-50/70">
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">
                            {student.code}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-800">
                            {student.fullname}
                          </td>
                          <td className="px-4 py-3 text-center tabular-nums">
                            {student.presentCount}
                          </td>
                          <td className="px-4 py-3 text-center tabular-nums">
                            {student.lateCount}
                          </td>
                          <td className="px-4 py-3 text-center font-semibold tabular-nums">
                            {student.absentCount}
                          </td>
                          <td className="px-4 py-3 text-center tabular-nums">
                            {student.excusedCount}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex min-w-36 items-center gap-2">
                              <span className="w-10 shrink-0 text-right tabular-nums">
                                {student.absenceRate}%
                              </span>
                              <div
                                role="meter"
                                aria-label={`Tỷ lệ vắng của ${student.fullname}`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={student.absenceRate}
                                className="h-1.5 min-w-12 flex-1 overflow-hidden rounded-full bg-slate-200"
                              >
                                <div
                                  className={`h-full rounded-full ${progressColor}`}
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.max(0, student.absenceRate),
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-center tabular-nums">
                            {student.attendanceRate}%
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${
                                alertLevel === 'red'
                                  ? 'bg-rose-100 text-rose-800'
                                  : alertLevel === 'yellow'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {alertLevel === 'red'
                                ? 'Đỏ · cần xử lý'
                                : alertLevel === 'yellow'
                                  ? 'Vàng · theo dõi'
                                  : 'Bình thường'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredStudents.length === 0 && (
                  <p className="p-6 text-center text-sm text-slate-500">
                    {overview.students.length === 0
                      ? 'Lớp chưa có sinh viên active.'
                      : 'Không có sinh viên phù hợp với tìm kiếm hoặc bộ lọc.'}
                  </p>
                )}
              </div>
              <footer className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
                <span>
                  Hiển thị{' '}
                  <strong className="text-slate-700">
                    {filteredStudents.length === 0 ? 0 : pageStart + 1}–
                    {Math.min(
                      pageStart + ATTENDANCE_PAGE_SIZE,
                      filteredStudents.length,
                    )}
                  </strong>{' '}
                  trên{' '}
                  <strong className="text-slate-700">
                    {formatCount(filteredStudents.length)}
                  </strong>{' '}
                  sinh viên
                </span>
                {pageCount > 1 && (
                  <nav
                    aria-label="Phân trang danh sách chuyên cần"
                    className="flex items-center justify-end gap-1"
                  >
                    <button
                      type="button"
                      onClick={() => setPage(currentPage - 1)}
                      disabled={currentPage === 1}
                      aria-label="Trang trước"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <MdChevronLeft aria-hidden="true" className="h-4 w-4" />
                    </button>
                    {pageNumbers.map((pageNumber, index) =>
                      pageNumber === 'ellipsis' ? (
                        <span
                          key={`ellipsis-${index}`}
                          aria-hidden="true"
                          className="px-1 text-slate-400"
                        >
                          …
                        </span>
                      ) : (
                        <button
                          key={pageNumber}
                          type="button"
                          onClick={() => setPage(pageNumber)}
                          aria-current={
                            currentPage === pageNumber ? 'page' : undefined
                          }
                          className={`h-8 min-w-8 rounded-md px-2 font-semibold transition ${
                            currentPage === pageNumber
                              ? 'bg-emerald-700 text-white'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-emerald-50'
                          }`}
                        >
                          {pageNumber}
                        </button>
                      ),
                    )}
                    <button
                      type="button"
                      onClick={() => setPage(currentPage + 1)}
                      disabled={currentPage === pageCount}
                      aria-label="Trang sau"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <MdChevronRight aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </nav>
                )}
              </footer>
            </section>
          </>
        )}
      </div>
      {isAbsenceFeedbackDialogOpen && (
        <div
          className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (
              !isSendingAbsenceFeedback &&
              event.target === event.currentTarget
            ) {
              setIsAbsenceFeedbackDialogOpen(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="absence-feedback-dialog-title"
            className="my-auto flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <header className="border-b border-slate-200 px-5 py-4">
              <h2
                id="absence-feedback-dialog-title"
                className="text-lg font-bold text-slate-900"
              >
                Chọn sinh viên nhận email
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Chỉ gửi cho sinh viên vắng từ 3 buổi và có email đã xác minh.
                Mỗi người nhận một email riêng.
              </p>
            </header>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={allAbsenceFeedbackRecipientsSelected}
                  disabled={
                    selectableAbsenceFeedbackRecipients.length === 0 ||
                    isSendingAbsenceFeedback
                  }
                  onChange={(event) => {
                    setSelectedAbsenceFeedbackUserIds(
                      event.target.checked
                        ? selectableAbsenceFeedbackRecipients.map(
                            ({ userId }) => userId,
                          )
                        : [],
                    );
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:cursor-not-allowed"
                />
                Chọn tất cả email đã xác minh (
                {selectableAbsenceFeedbackRecipients.length})
              </label>
              <span className="text-xs text-slate-500">
                Đã chọn {selectedAbsenceFeedbackUserIds.length} /{' '}
                {selectableAbsenceFeedbackRecipients.length} người nhận
              </span>
            </div>

            <div
              ref={absenceFeedbackRecipientsRef}
              className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-5 py-3"
            >
              {absenceFeedbackRecipients.length === 0 ? (
                <p className="rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-600">
                  Không còn sinh viên đủ điều kiện gửi email trong lớp này.
                </p>
              ) : (
                visibleAbsenceFeedbackRecipients.map((recipient) => (
                  <label
                    key={recipient.userId}
                    className={`flex items-center gap-3 rounded-lg border p-3 ${
                      recipient.hasVerifiedEmail
                        ? 'border-slate-200 hover:bg-emerald-50/50'
                        : 'border-slate-100 bg-slate-50 text-slate-500'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedAbsenceFeedbackUserIds.includes(
                        recipient.userId,
                      )}
                      disabled={
                        !recipient.hasVerifiedEmail ||
                        isSendingAbsenceFeedback
                      }
                      onChange={(event) => {
                        setSelectedAbsenceFeedbackUserIds((current) =>
                          event.target.checked
                            ? [...current, recipient.userId]
                            : current.filter(
                                (userId) => userId !== recipient.userId,
                              ),
                        );
                      }}
                      className="h-4 w-4 shrink-0 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:cursor-not-allowed"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-slate-900">
                        {recipient.fullname}
                        <span className="ml-2 font-mono text-xs font-normal text-slate-500">
                          {recipient.studentCode}
                        </span>
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">
                        Vắng {recipient.absentCount} buổi
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold ${
                        recipient.hasVerifiedEmail
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {recipient.hasVerifiedEmail
                        ? 'Email đã xác minh'
                        : 'Chưa xác minh email'}
                    </span>
                  </label>
                ))
              )}
            </div>

            {absenceFeedbackRecipientPageCount > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
                <span>
                  Hiển thị{' '}
                  {(currentAbsenceFeedbackRecipientPage - 1) *
                    ABSENCE_FEEDBACK_PAGE_SIZE +
                    1}
                  –
                  {Math.min(
                    currentAbsenceFeedbackRecipientPage *
                      ABSENCE_FEEDBACK_PAGE_SIZE,
                    absenceFeedbackRecipients.length,
                  )}{' '}
                  trên {absenceFeedbackRecipients.length} sinh viên
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAbsenceFeedbackRecipientPage((current) => current - 1);
                      absenceFeedbackRecipientsRef.current?.scrollTo({
                        top: 0,
                      });
                    }}
                    disabled={currentAbsenceFeedbackRecipientPage <= 1}
                    className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Trước
                  </button>
                  <span>
                    Trang {currentAbsenceFeedbackRecipientPage} /{' '}
                    {absenceFeedbackRecipientPageCount}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAbsenceFeedbackRecipientPage((current) => current + 1);
                      absenceFeedbackRecipientsRef.current?.scrollTo({
                        top: 0,
                      });
                    }}
                    disabled={
                      currentAbsenceFeedbackRecipientPage >=
                      absenceFeedbackRecipientPageCount
                    }
                    className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Sau
                  </button>
                </div>
              </div>
            )}

            <footer className="flex justify-end gap-2 border-t border-slate-200 px-5 py-4">
              <button
                type="button"
                onClick={() => setIsAbsenceFeedbackDialogOpen(false)}
                disabled={isSendingAbsenceFeedback}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => void sendAbsenceFeedback()}
                disabled={
                  selectedAbsenceFeedbackUserIds.length === 0 ||
                  isSendingAbsenceFeedback
                }
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <MdEmail aria-hidden="true" className="h-4 w-4" />
                {isSendingAbsenceFeedback
                  ? 'Đang gửi…'
                  : `Gửi Gmail (${selectedAbsenceFeedbackUserIds.length})`}
              </button>
            </footer>
          </section>
        </div>
      )}
    </PageContainer>
  );
};

export default OrganizerAbsenceStatisticsPage;
