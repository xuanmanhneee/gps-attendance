import type { CourseSectionAttendanceMatrix } from '../api/course-sections.api';

const UTF8_BOM = '\uFEFF';

const enrollmentLabels = {
  active: 'Đang học',
  withdrawn: 'Đã rút',
  completed: 'Đã hoàn thành',
} as const;

const sessionScoreMap: Record<
  NonNullable<
    CourseSectionAttendanceMatrix['students'][number]['records'][number]['status']
  >,
  number
> = {
  present: 1,
  excused: 1,
  late: 0.5,
  absent: 0,
};

const formatDate = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));

// Chống CSV Formula Injection: thêm dấu nháy đơn trước ô bắt đầu bằng ký tự công thức.
export const sanitizeCsvCell = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined) return '';
  const text = String(value);
  const safeText =
    typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\r\n]/.test(safeText)) {
    return `"${safeText.replaceAll('"', '""')}"`;
  }
  return safeText;
};

/**
 * Tạo nội dung CSV (UTF-8 BOM) tương thích trực tiếp khi import vào Moodle Gradebook.
 * Quy đổi điểm chuyên cần: Có mặt = 1, Có phép = 1, Đi trễ = 0.5, Vắng = 0.
 */
export const buildSectionAttendanceMoodleCsv = (
  matrix: CourseSectionAttendanceMatrix,
): string => {
  const totalSessions = matrix.sessions.length;
  const header = [
    'ID number',
    'Full name',
    'Enrollment status',
    'Present',
    'Late',
    'Excused',
    'Absent',
    'Total sessions',
    'Attendance score (10)',
    'Attendance (%)',
    ...matrix.sessions.map(
      (session) => `${session.title} (${formatDate(session.openAt)})`,
    ),
  ];

  const rows = matrix.students.map((student) => {
    const recordBySession = new Map(
      student.records.map((record) => [record.sessionId, record.status]),
    );
    let presentCount = 0;
    let lateCount = 0;
    let excusedCount = 0;
    let absentCount = 0;
    let totalPoints = 0;

    const sessionValues = matrix.sessions.map((session) => {
      const status = recordBySession.get(session.id) ?? null;
      if (status === 'present') presentCount += 1;
      else if (status === 'late') lateCount += 1;
      else if (status === 'excused') excusedCount += 1;
      else if (status === 'absent') absentCount += 1;

      if (status === null) return '';
      const score = sessionScoreMap[status];
      totalPoints += score;
      return score;
    });

    const percent =
      totalSessions === 0
        ? 0
        : Math.round((totalPoints / totalSessions) * 10000) / 100;
    const scoreOutOf10 =
      totalSessions === 0
        ? 0
        : Math.round((totalPoints / totalSessions) * 1000) / 100;

    return [
      student.code,
      student.fullname,
      enrollmentLabels[student.enrollmentStatus],
      presentCount,
      lateCount,
      excusedCount,
      absentCount,
      totalSessions,
      scoreOutOf10,
      percent,
      ...sessionValues,
    ];
  });

  const csvBody = [header, ...rows]
    .map((row) => row.map(sanitizeCsvCell).join(','))
    .join('\r\n');

  return `${UTF8_BOM}${csvBody}\r\n`;
};

export const exportSectionAttendanceToMoodleCsv = (
  matrix: CourseSectionAttendanceMatrix,
): void => {
  const csv = buildSectionAttendanceMoodleCsv(matrix);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const termLabel = matrix.section.term.academicYear.replace(/[^\w-]/g, '_');
  const sectionLabel = matrix.section.code.replace(/[<>:"/\\|?*]/g, '_');
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `Moodle_Diem_Danh_${sectionLabel}_${termLabel}_HK${matrix.section.term.semester}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
};
