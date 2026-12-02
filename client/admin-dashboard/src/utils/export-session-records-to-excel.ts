import * as XLSX from 'xlsx';

import type {
  AttendanceSessionDetailResponse,
  AttendanceStatus,
} from '@gps-attendance/shared';

const statusLabels: Record<AttendanceStatus, string> = {
  present: 'Có mặt',
  late: 'Đi muộn',
  excused: 'Có phép',
  absent: 'Vắng',
};

const formatDateTime = (value: string) =>
  new Date(value).toLocaleString('vi-VN');

export const buildSessionRecordsWorkbook = (
  session: AttendanceSessionDetailResponse,
): XLSX.WorkBook => {
  const participants = session.participants ?? [];
  const counts = {
    present: participants.filter((item) => item.status === 'present').length,
    late: participants.filter((item) => item.status === 'late').length,
    excused: participants.filter((item) => item.status === 'excused').length,
    absent: participants.filter((item) => item.status === 'absent').length,
  };
  const attendedCount = counts.present + counts.late + counts.excused;
  const attendanceRate =
    participants.length === 0
      ? 0
      : Math.round((attendedCount / participants.length) * 100);
  const room = session.location?.room;
  const building = session.location?.building;
  const location = [
    room?.name,
    building?.name,
    `${session.latitude}, ${session.longitude}`,
  ]
    .filter(Boolean)
    .join(' / ');

  const summarySheet = XLSX.utils.aoa_to_sheet([
    ['Thông tin phiên', 'Giá trị'],
    ['Tên phiên', session.title],
    ['Giảng viên', session.lecturerName ?? '—'],
    ['Thời gian mở', formatDateTime(session.openAt)],
    ['Thời gian đóng', formatDateTime(session.closeAt)],
    ['Địa điểm', location],
    ['Tổng số sinh viên', participants.length],
    ['Có mặt', counts.present],
    ['Đi muộn', counts.late],
    ['Có phép', counts.excused],
    ['Vắng', counts.absent],
    ['Tỷ lệ chuyên cần (%)', attendanceRate],
  ]);
  const attemptByUserCode = new Map<
    string,
    NonNullable<AttendanceSessionDetailResponse['attempts']>[number]
  >();
  for (const attempt of session.attempts ?? []) {
    if (!attemptByUserCode.has(attempt.userCode)) {
      attemptByUserCode.set(attempt.userCode, attempt);
    }
  }
  const detailsSheet = XLSX.utils.aoa_to_sheet([
    [
      'STT',
      'Mã SV',
      'Họ tên',
      'Đơn vị',
      'Trạng thái',
      'Thời gian check-in',
      'Khoảng cách GPS (m)',
      'Thiết bị',
      'Ghi chú',
    ],
    ...participants.map((participant, index) => {
      const attempt = attemptByUserCode.get(participant.user.code);
      return [
        index + 1,
        participant.user.code,
        participant.user.fullname,
        participant.unitName ?? '',
        statusLabels[participant.status],
        participant.checkedInAt
          ? formatDateTime(participant.checkedInAt)
          : '',
        participant.distanceMeters ?? attempt?.distanceToCenter ?? '',
        participant.deviceId ?? attempt?.deviceId ?? '',
        participant.note ?? attempt?.reviewNote ?? '',
      ];
    }),
  ]);

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Tong_Hop_Phien');
  XLSX.utils.book_append_sheet(
    workbook,
    detailsSheet,
    'Danh_Sach_Diem_Danh',
  );
  return workbook;
};

export const exportSessionRecordsToExcel = (
  session: AttendanceSessionDetailResponse,
): void => {
  const workbook = buildSessionRecordsWorkbook(session);
  const date = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `Diem_Danh_Phien_${session.id}_${date}.xlsx`);
};
