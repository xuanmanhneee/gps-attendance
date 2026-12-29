export const MOBILE_UNKNOWN_REASON_FALLBACK =
  'Lượt điểm danh cần được kiểm tra bổ sung theo quy tắc an toàn của phiên.';

export const MOBILE_ATTENDANCE_REASON_LABELS: Record<string, string> = {
  TOO_MANY_ATTEMPTS:
    'Bạn đã vượt quá 3 lần thử cho phiên điểm danh này. Không thể tiếp tục điểm danh phiên này.',
  LOW_CONFIDENCE_SCORE:
    'Độ tin cậy của thông tin xác thực chưa đủ để điểm danh.',
  LOW_LOCATION_ACCURACY:
    'Sai số GPS lớn nên vị trí chưa chắc chắn nằm gọn trong phạm vi lớp. Điểm danh đã ghi nhận, giảng viên có thể xem xét.',
  UNCERTAIN_BOUNDARY:
    'Vị trí đang ở vùng biên phạm vi lớp học. Yêu cầu đã được ghi nhận để giảng viên xem xét.',
  NEAR_LECTURER: 'Vị trí gần giảng viên — thuận lợi cho việc duyệt nhanh.',
  FAR_FROM_LECTURER: 'Vị trí cách xa vị trí đối chiếu của giảng viên.',
  NO_LECTURER_LOCATION: 'Chưa có GPS đối chiếu từ giảng viên trong phiên này.',
  INVALID_LOCATION_TIMESTAMP:
    'Thời điểm lấy tọa độ GPS đã quá cũ hoặc lệch giờ thiết bị. Hãy làm mới vị trí rồi thử lại.',
  INDOOR_QR_VERIFIED: 'Đã xác minh bằng mã QR động trong phòng học.',
  MOCK_LOCATION:
    'Hệ thống phát hiện vị trí giả mạo. Vui lòng tắt vị trí giả hoặc dùng GPS thật.',
  DUPLICATE_DEVICE: 'Thiết bị này đã được dùng để điểm danh cho buổi học này.',
  DEVICE_UNVERIFIED: 'Thiết bị chưa được quản trị viên xác minh tin cậy.',
  DEVICE_BLOCKED:
    'Thiết bị đã bị quản trị viên chặn. Vui lòng liên hệ hỗ trợ.',
  DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT:
    'Thiết bị này đang được gắn với tài khoản sinh viên khác. Vui lòng liên hệ quản trị viên.',
  ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN:
    'Tài khoản này đã gắn với điện thoại khác. Quản trị viên cần đặt lại hoặc thay thế thiết bị trước khi bạn dùng điện thoại mới.',
  OUT_OF_RANGE:
    'Vị trí nằm ngoài phạm vi điểm danh ngay cả khi đã tính đến sai số GPS.',
  DEVICE_ATTESTATION_FAILED: 'Không xác minh được attestation của thiết bị.',
  DEVICE_ATTESTATION_WAIVED_BY_ADMIN:
    'Admin đã duyệt thiết bị; lỗi attestation được miễn cho lượt này.',
  EXPO_GO_DEMO_ATTESTATION_BYPASSED:
    'Đang chạy trên môi trường thử nghiệm Expo Go (bỏ qua attestation thật).',
  DEVICE_ATTESTATION_UNSUPPORTED:
    'Thiết bị hoặc bản ứng dụng chưa hỗ trợ xác thực attestation.',
  IMPOSSIBLE_TRAVEL:
    'Phát hiện khoảng cách di chuyển bất thường giữa 2 lần điểm danh liên tiếp. Yêu cầu đã chuyển sang chế độ xem xét.',
};

const warnedMobileUnknownReasons = new Set<string>();

/**
 * Chuyển mã lý do từ API thành câu giải thích tiếng Việt thân thiện trên Mobile.
 * Không lộ chuỗi SCREAMING_SNAKE_CASE thô khi gặp mã mới chưa được bổ sung bản dịch.
 */
export function resolveMobileAttendanceReasonLabel(
  reason: string,
  warn: (message: string) => void = (msg) => console.warn(msg),
): string {
  const mapped = MOBILE_ATTENDANCE_REASON_LABELS[reason];
  if (mapped) return mapped;

  const isDev = typeof __DEV__ !== 'undefined' && __DEV__ === true;
  if (isDev && !warnedMobileUnknownReasons.has(reason)) {
    warnedMobileUnknownReasons.add(reason);
    warn(`[attendance-reason-labels] Chưa có bản dịch mobile cho mã: ${reason}`);
  }
  return MOBILE_UNKNOWN_REASON_FALLBACK;
}
