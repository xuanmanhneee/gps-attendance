import {
  attendanceBucket,
  attendanceSummary,
  type AttendanceSessionDetailResponse,
} from '@gps-attendance/shared';
import * as XLSX from 'xlsx';

const labels = {
  present: 'Có mặt',
  absent: 'Vắng',
  late: 'Đi muộn',
  excused: 'Có phép',
  pending: 'Chờ duyệt',
  unmarked: 'Chưa điểm danh',
};

export function sessionWorkbook(session: AttendanceSessionDetailResponse) {
  const workbook = XLSX.utils.book_new();
  const summary = attendanceSummary(session.participants);
  const percent = (value: number | null) =>
    value === null ? '—' : (value * 100).toFixed(1) + '%';
  const overview = XLSX.utils.aoa_to_sheet([
    ['Phiên', session.title],
    ['Mã phiên', session.id],
    ['Số liệu', session.provisional ? 'Tạm tính' : 'Đã chốt'],
    ['Mở', new Date(session.openAt).toLocaleString('vi-VN')],
    ['Đóng', new Date(session.closeAt).toLocaleString('vi-VN')],
    ['Tổng', summary.total],
    ...Object.entries(labels).map(([key, label]) => [
      label,
      summary[key as keyof typeof labels],
    ]),
    ['Tham dự', percent(summary.attendanceRate)],
    ['Hoàn thành', percent(summary.completionRate)],
  ]);
  overview['!cols'] = [{ wch: 24 }, { wch: 44 }];
  const rows = XLSX.utils.aoa_to_sheet([
    ['Mã', 'Họ tên', 'Kết quả', 'Giờ điểm danh', 'Cập nhật'],
    ...session.participants.map((row) => [
      row.user.code,
      row.user.fullname,
      labels[attendanceBucket(row)],
      row.checkedInAt ? new Date(row.checkedInAt).toLocaleString('vi-VN') : '',
      new Date(row.updatedAt).toLocaleString('vi-VN'),
    ]),
  ]);
  rows['!cols'] = [16, 34, 24, 24, 24].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(workbook, overview, 'Tổng hợp');
  XLSX.utils.book_append_sheet(workbook, rows, 'Danh sách');
  return workbook;
}
export function exportSession(session: AttendanceSessionDetailResponse) {
  XLSX.writeFile(sessionWorkbook(session), `diem-danh-${session.id}.xlsx`);
}
