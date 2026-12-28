import type {
  CheckInRequest,
  CheckInResponse,
  DeviceIntegrity,
  Location,
} from '@gps-attendance/shared';
import { attendanceCheckInApi } from '@/api';
import { isMockLocationForced } from './dev-mode';
import { getCurrentLocation } from './location';
import { buildDeviceInfo } from './device-info';
import { getToken } from './token';
import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { AttendanceAPI } from '../api/attendance.api';
import * as SecureStore from 'expo-secure-store';
import {
  attestAppleAppAttestKey,
  generateAppleAppAttestAssertion,
  generateAppleAppAttestKey,
  getIntegrity,
  isAppleAppAttestSupported,
} from './integrity';

const APP_ATTEST_KEY_ID = 'gps-attendance.app-attest-key-id';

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

export async function buildCheckInPayload(
  sessionId: number,
  locationOverride?: Location,
  tokenOverride?: string,
): Promise<CheckInRequest> {
  const [location, device] = await Promise.all([
    locationOverride ?? getCurrentLocation(),
    buildDeviceInfo(),
  ]);
  const token = tokenOverride ?? getToken();
  if (!token) throw new Error('Phiên đăng nhập đã hết hạn');

  let integrity: DeviceIntegrity;
  if (Platform.OS === 'ios') {
    if (!(await isAppleAppAttestSupported())) {
      throw new Error('Apple App Attest requires a supported physical iOS device');
    }

    const requestChallenge = async () => {
      const response = await AttendanceAPI.requestAttestationChallenge(
        { sessionId, deviceId: device.deviceId },
        token,
      );
      if (!response.success) throw new Error(response.message);
      return response.data;
    };

    let challenge = await requestChallenge();
    let keyId = await SecureStore.getItemAsync(APP_ATTEST_KEY_ID);
    if (!keyId) {
      keyId = await generateAppleAppAttestKey();
      const attestationObject = await attestAppleAppAttestKey(
        keyId,
        challenge.nonce,
      );
      const registration = await AttendanceAPI.registerAppleAppAttest(
        {
          sessionId,
          deviceId: device.deviceId,
          model: device.model,
          keyId,
          attestationObject,
          nonce: challenge.nonce,
        },
        token,
      );
      if (!registration.success) throw new Error(registration.message);
      await SecureStore.setItemAsync(APP_ATTEST_KEY_ID, keyId);
      challenge = await requestChallenge();
    }

    integrity = {
      integrityToken: null,
      nonce: challenge.nonce,
      appAttestKeyId: keyId,
      appAttestAssertion: await generateAppleAppAttestAssertion(
        keyId,
        challenge.nonce,
      ),
    };
  } else {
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
    integrity = await getIntegrity(nonce);
  }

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
  return attendanceCheckInApi.checkIn(
    await buildCheckInPayload(sessionId),
    Crypto.randomUUID(),
  );
}