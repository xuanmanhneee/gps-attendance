import type { CheckInRequest, CheckInResponse } from '@gps-attendance/shared';
import { attendanceCheckInApi } from '@/api';
import { isMockLocationForced } from './dev-mode';
import { getCurrentLocation } from './location';
import { buildDeviceInfo } from './device-info';
import { getIntegrity } from './integrity';
import { getToken } from './token';
import { Platform } from 'react-native';
import { AttendanceAPI } from '../api/attendance.api';

// Phần dữ liệu thiết bị, không phụ thuộc sessionId
export async function collectCheckInContext() {
  const [location, device, integrity] = await Promise.all([
    getCurrentLocation(),
    buildDeviceInfo(),
    getIntegrity(),
  ]);

  // Dev mode: ép cờ mock location để thử nhánh server từ chối
  // (REJECTED / MOCK_LOCATION) mà không cần app giả lập GPS.
  return {
    location: isMockLocationForced()
      ? { ...location, isMockLocation: true }
      : location,
    device,
    integrity,
  };
}

export async function buildCheckInPayload(sessionId: number): Promise<CheckInRequest> {
  const [location, device] = await Promise.all([
    getCurrentLocation(),
    buildDeviceInfo(),
  ]);
  const token = getToken();
  if (!token) throw new Error('Phiên đăng nhập đã hết hạn');

  let nonce: string | undefined;
  if (Platform.OS === 'android') {
    const challenge = await AttendanceAPI.requestAttestationChallenge(
      { sessionId, deviceId: device.deviceId },
      token,
    );
    if (!challenge.success) {
      throw new Error(challenge.message);
    }
    nonce = challenge.data.nonce;
  }

  const integrity = await getIntegrity(nonce);
  return {
    sessionId,
    location: isMockLocationForced()
      ? { ...location, isMockLocation: true }
      : location,
    device,
    integrity,
  };
}

export async function checkIn(sessionId: number): Promise<CheckInResponse> {
  return attendanceCheckInApi.checkIn(await buildCheckInPayload(sessionId));
}