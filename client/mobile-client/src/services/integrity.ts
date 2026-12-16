import {
  EXPO_GO_DEMO_ATTESTATION_TOKEN,
  type DeviceIntegrity,
} from '@gps-attendance/shared';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

let providerPreparation: Promise<void> | null = null;

interface PlayIntegrityApi {
  isPlayIntegrityAvailable: () => Promise<boolean>;
  prepareStandardIntegrityTokenProvider: (
    cloudProjectNumber?: `${number}`,
  ) => Promise<void>;
  requestStandardIntegrityToken: (requestHash: string) => Promise<string>;
}

function isPlayIntegrityApi(value: unknown): value is PlayIntegrityApi {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'isPlayIntegrityAvailable') === 'function' &&
    typeof Reflect.get(value, 'prepareStandardIntegrityTokenProvider') ===
      'function' &&
    typeof Reflect.get(value, 'requestStandardIntegrityToken') === 'function'
  );
}

export interface DeviceSecurityCheckResult {
  isRealDevice: boolean;
  isRooted: boolean;
  isSafe: boolean;
  reasons: string[];
}

/**
 * Quét an toàn thiết bị ngoại tuyến (Offline Device Security Checks):
 * - Kiểm tra máy thật vs máy ảo/mô phỏng (Device.isDevice)
 * - Kiểm tra thiết bị đã bị can thiệp root/jailbreak chưa (Device.isRootedExperimentalAsync)
 */
export async function checkDeviceSecurity(): Promise<DeviceSecurityCheckResult> {
  const isRealDevice = Device.isDevice ?? true;
  let isRooted = false;

  try {
    if (typeof Device.isRootedExperimentalAsync === 'function') {
      isRooted = await Device.isRootedExperimentalAsync();
    }
  } catch (error) {
    console.warn('Unable to evaluate root detection:', error);
    isRooted = false;
  }

  const reasons: string[] = [];
  if (!isRealDevice) {
    reasons.push('Thiết bị đang chạy trên máy ảo / giả lập (Emulator).');
  }
  if (isRooted) {
    reasons.push('Thiết bị đã bị can thiệp quyền hệ thống (Root / Jailbreak).');
  }

  return {
    isRealDevice,
    isRooted,
    isSafe: isRealDevice && !isRooted,
    reasons,
  };
}

/** Requests an Android Standard Play Integrity token bound to the server nonce. */
export async function getIntegrity(nonce?: string): Promise<DeviceIntegrity> {
  if (Platform.OS !== 'android' || !nonce) {
    return { integrityToken: null, ...(nonce ? { nonce } : {}) };
  }

  const isExpoGo =
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
  if (__DEV__ && isExpoGo) {
    return { integrityToken: EXPO_GO_DEMO_ATTESTATION_TOKEN, nonce };
  }

  const integrityModule = await import('react-native-google-play-integrity');
  const integrityApi = Reflect.get(integrityModule, 'default');
  if (!isPlayIntegrityApi(integrityApi)) {
    throw new Error(
      isExpoGo
        ? 'Play Integrity is unavailable in this Expo Go runtime. Use Expo Go in development mode for the demo fallback, or use a custom development build.'
        : 'Play Integrity native module is unavailable. Use a custom development build that includes the module.',
    );
  }

  const projectNumber = process.env.EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER;
  if (!projectNumber || !/^\d+$/.test(projectNumber)) {
    throw new Error(
      'EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER must be configured for Android attestation',
    );
  }
  if (!(await integrityApi.isPlayIntegrityAvailable())) {
    throw new Error('Google Play Integrity is unavailable on this device');
  }

  if (!providerPreparation) {
    providerPreparation = integrityApi.prepareStandardIntegrityTokenProvider(
      projectNumber as `${number}`,
    ).catch((error: unknown) => {
      providerPreparation = null;
      throw error;
    });
  }

  await providerPreparation;
  const integrityToken =
    await integrityApi.requestStandardIntegrityToken(nonce);
  return { integrityToken, nonce };
}

export async function isAppleAppAttestSupported(): Promise<boolean> {
  const appAttest = await import('../../modules/apple-app-attest');
  return appAttest.isSupported();
}

export async function generateAppleAppAttestKey(): Promise<string> {
  const appAttest = await import('../../modules/apple-app-attest');
  return appAttest.generateKey();
}

export async function attestAppleAppAttestKey(
  keyId: string,
  nonce: string,
): Promise<string> {
  const appAttest = await import('../../modules/apple-app-attest');
  return appAttest.attestKey(keyId, nonce);
}

export async function generateAppleAppAttestAssertion(
  keyId: string,
  nonce: string,
): Promise<string> {
  const appAttest = await import('../../modules/apple-app-attest');
  return appAttest.generateAssertion(keyId, nonce);
}
