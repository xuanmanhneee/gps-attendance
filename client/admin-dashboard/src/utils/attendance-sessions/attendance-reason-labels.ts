export const UNKNOWN_ATTENDANCE_REASON_FALLBACK =
  'Yêu cầu cần được kiểm tra bổ sung theo quy tắc bảo mật của phiên.';

export const ADMIN_ATTENDANCE_REASON_LABELS: Record<string, string> = {
  OUT_OF_RANGE: 'Vượt quá bán kính cho phép',
  MOCK_LOCATION: 'Sử dụng ứng dụng giả lập GPS',
  DUPLICATE_DEVICE: 'Thiết bị đã điểm danh cho sinh viên khác',
  TOO_MANY_ATTEMPTS: 'Đã vượt quá số lần thử cho phép (3 lần)',
  LOW_CONFIDENCE_SCORE: 'Độ tin cậy vị trí thấp',
  LOW_LOCATION_ACCURACY:
    'Sai số GPS lớn, vị trí chưa chắc chắn nằm gọn trong phạm vi',
  UNCERTAIN_BOUNDARY: 'Vị trí ở vùng biên Geofence',
  NEAR_LECTURER: '🎯 Ở gần giảng viên (Khuyến nghị duyệt)',
  FAR_FROM_LECTURER: '⚠️ Ở xa vị trí giảng viên',
  NO_LECTURER_LOCATION: 'Chưa có GPS đối chiếu từ giảng viên',
  INDOOR_QR_VERIFIED: 'Đã xác minh bằng mã QR động trong lớp',
  DEVICE_UNVERIFIED: 'Thiết bị chưa được admin xác minh',
  DEVICE_BLOCKED: 'Thiết bị đã bị admin chặn',
  DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT:
    'Thiết bị đã gắn với tài khoản sinh viên khác',
  ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN:
    'Tài khoản đã gắn máy khác, cần admin duyệt đổi thiết bị',
  DEVICE_ATTESTATION_FAILED: 'Attestation thiết bị không hợp lệ',
  DEVICE_ATTESTATION_WAIVED_BY_ADMIN:
    'Admin đã miễn attestation cho thiết bị đã tin cậy',
  EXPO_GO_DEMO_ATTESTATION_BYPASSED:
    'Chế độ thử nghiệm Expo Go (bỏ qua attestation thật)',
  DEVICE_ATTESTATION_UNSUPPORTED:
    'Thiết bị hoặc bản build không hỗ trợ attestation',
  INVALID_LOCATION_TIMESTAMP: 'Thời gian GPS quá cũ hoặc lệch giờ thiết bị',
  IMPOSSIBLE_TRAVEL: 'Khoảng cách di chuyển bất thường giữa 2 lần điểm danh',
  BLE_REQUIRED: 'Phiên này yêu cầu tín hiệu BLE',
  BLE_NOT_DETECTED: 'Không phát hiện beacon BLE',
  BLE_UNAVAILABLE: 'Bluetooth không khả dụng',
  BLE_INVALID_TOKEN: 'Token beacon BLE không hợp lệ hoặc đã hết hạn',
  BLE_WRONG_FLOOR: 'Beacon ở sai tầng',
  BLE_WEAK_SIGNAL: 'Tín hiệu BLE dưới ngưỡng',
  BLE_SESSION_MISMATCH: 'Beacon không thuộc phiên điểm danh',
  BLE_VERIFIED: 'Đã xác minh beacon của đúng phiên',
};

const warnedUnknownReasons = new Set<string>();

function isDevEnvironment(): boolean {
  const meta = import.meta as { env?: { DEV?: boolean } } | undefined;
  return meta?.env?.DEV === true;
}

/**
 * Chuyển mã reason từ backend thành nhãn tiếng Việt thân thiện.
 * Không trả chuỗi SCREAMING_SNAKE_CASE thô ra UI khi gặp mã lạ;
 * ở môi trường dev chỉ cảnh báo một lần mỗi mã để dễ bổ sung bản dịch.
 */
export function formatAdminAttendanceReason(
  reason: string,
  warn: (message: string) => void = (msg) => console.warn(msg),
): string {
  const mapped = ADMIN_ATTENDANCE_REASON_LABELS[reason];
  if (mapped) return mapped;

  if (isDevEnvironment() && !warnedUnknownReasons.has(reason)) {
    warnedUnknownReasons.add(reason);
    warn(`[attendance-reason-labels] Chưa có nhãn tiếng Việt cho mã: ${reason}`);
  }
  return UNKNOWN_ATTENDANCE_REASON_FALLBACK;
}

export interface GroupableAttempt {
  id: number;
  userCode: string;
  userFullname: string;
}

export interface GroupableParticipant<TStatus extends string = string> {
  user: { code: string };
  status: TStatus;
}

export interface GroupedStudentAttempts<
  TAttempt extends GroupableAttempt,
  TStatus extends string = string,
> {
  key: string;
  userCode: string;
  userFullname: string;
  recordStatus: TStatus | null;
  attempts: TAttempt[];
}

/**
 * Gom nhóm danh sách attempt theo (sessionId, userCode) kèm trạng thái cuối từ AttendanceRecord
 * để giảng viên đối chiếu ngay lượt thử/REVIEW với bản ghi hiện hành.
 */
export function groupAttemptsByStudent<
  TAttempt extends GroupableAttempt,
  TStatus extends string = string,
>(
  sessionId: number,
  attempts: TAttempt[],
  participants: GroupableParticipant<TStatus>[],
): GroupedStudentAttempts<TAttempt, TStatus>[] {
  const participantByCode = new Map(
    participants.map((participant) => [participant.user.code, participant]),
  );
  const grouped = new Map<string, GroupedStudentAttempts<TAttempt, TStatus>>();

  for (const attempt of attempts) {
    const key = `${sessionId}:${attempt.userCode}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.attempts.push(attempt);
    } else {
      grouped.set(key, {
        key,
        userCode: attempt.userCode,
        userFullname: attempt.userFullname,
        recordStatus: participantByCode.get(attempt.userCode)?.status ?? null,
        attempts: [attempt],
      });
    }
  }

  return Array.from(grouped.values());
}
