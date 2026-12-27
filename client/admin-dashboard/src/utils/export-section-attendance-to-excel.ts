import * as XLSX from 'xlsx';
import type { CourseSectionAttendanceMatrix } from '../api/course-sections.api';

const attendanceLabels: Record<
  NonNullable<
    CourseSectionAttendanceMatrix['students'][number]['records'][number]['status']
  >,
  string
> = {
  present: 'Có mặt',
  late: 'Đi trễ',
  absent: 'Vắng',
  excused: 'Có phép',
};

const enrollmentLabels = {
  active: 'Đang học',
  withdrawn: 'Đã rút',
  completed: 'Đã hoàn thành',
} as const;

const formatDate = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));

export const buildSectionAttendanceWorkbook = (
  matrix: CourseSectionAttendanceMatrix,
): XLSX.WorkBook => {
  const summary = XLSX.utils.aoa_to_sheet([
    ['Báo cáo điểm danh học kỳ', ''],
    [
      'Học phần',
      `${matrix.section.course.code} · ${matrix.section.course.name}`,
    ],
    ['Lớp học phần', matrix.section.code],
    ['Học kỳ', matrix.section.term.name],
    ['Năm học', matrix.section.term.academicYear],
    ['Tổng sinh viên ghi danh', matrix.students.length],
    ['Số buổi đã kết thúc', matrix.sessions.length],
    [
      'Ghi chú',
      '— nghĩa là không có bản ghi điểm danh cho sinh viên ở buổi đó.',
    ],
  ]);
  const attendance = XLSX.utils.aoa_to_sheet([
    [
      'STT',
      'Mã sinh viên',
      'Họ và tên',
      'Trạng thái ghi danh',
      ...matrix.sessions.map(
        (session) => `${session.title} (${formatDate(session.openAt)})`,
      ),
    ],
    ...matrix.students.map((student, index) => [
      index + 1,
      student.code,
      student.fullname,
      enrollmentLabels[student.enrollmentStatus],
      ...student.records.map((record) =>
        record.status ? attendanceLabels[record.status] : '—',
      ),
    ]),
  ]);
  summary['!cols'] = [{ wch: 28 }, { wch: 48 }];
  attendance['!cols'] = [
    { wch: 6 },
    { wch: 18 },
    { wch: 30 },
    { wch: 22 },
    ...matrix.sessions.map(() => ({ wch: 26 })),
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, summary, 'Tong_Hop');
  XLSX.utils.book_append_sheet(workbook, attendance, 'Ma_Tran_Diem_Danh');
  return workbook;
};

export const exportSectionAttendanceToExcel = (
  matrix: CourseSectionAttendanceMatrix,
) => {
  const workbook = buildSectionAttendanceWorkbook(matrix);
  const termLabel = matrix.section.term.academicYear.replace(/[^\w-]/g, '_');
  const sectionLabel = matrix.section.code.replace(/[<>:"/\\|?*]/g, '_');
  XLSX.writeFile(
    workbook,
    `Diem_Danh_${sectionLabel}_${termLabel}_HK${matrix.section.term.semester}.xlsx`,
  );
};
