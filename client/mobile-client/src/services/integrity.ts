import type {
  AttendanceIntegrityInput,
  DeviceIntegrity,
} from '@gps-attendance/attendance-client';

/**
 * Giai đoạn 1 (Expo Go): chưa có nguồn thật nên trả null.
 * Giai đoạn 2: thay ruột bằng Play Integrity (Android) / App Attest (iOS).
 *
 * Để chạy thử luồng challenge với server `INTEGRITY_MODE=mock`, đặt
 * `EXPO_PUBLIC_MOCK_INTEGRITY=true`: app trả token giả `mock:valid:<nonce>`.
 * Chỉ dùng dev; server production từ chối chế độ mock.
 */
export async function getIntegrity(
  input: AttendanceIntegrityInput,
): Promise<DeviceIntegrity> {
  if (process.env.EXPO_PUBLIC_MOCK_INTEGRITY === 'true' && input.nonce) {
    return { integrityToken: `mock:valid:${input.nonce}` };
  }
  return { integrityToken: null };
}
