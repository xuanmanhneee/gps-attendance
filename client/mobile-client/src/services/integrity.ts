import type {
  AttendanceIntegrityInput,
  CheckInMetrics,
  DeviceIntegrity,
} from '@gps-attendance/attendance-client';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import PlayIntegrity from 'react-native-google-play-integrity';
import { signDevice } from './device-proof';

let preparation: Promise<void> | null = null;

export async function prepareIntegrity() {
  if (process.env.EXPO_PUBLIC_MOCK_INTEGRITY === 'true') {
    return null;
  }

  if (preparation) {
    try {
      await preparation;
      return true;
    } catch {
      return null;
    }
  }
  const project = process.env.EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER;
  if (
    Platform.OS !== 'android' ||
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
    !project ||
    !/^\d+$/.test(project)
  ) {
    return null;
  }

  try {
    if (!(await PlayIntegrity.isPlayIntegrityAvailable())) {
      return null;
    }
    preparation ??= PlayIntegrity.prepareStandardIntegrityTokenProvider(
      project as `${number}`,
    );
    await preparation;
    return true;
  } catch {
    // Provider có thể hết hạn. Lần sau chuẩn bị lại, lần này chuyển duyệt.
    preparation = null;
    return null;
  }
}

export async function getIntegrity(
  input: AttendanceIntegrityInput,
  metrics: CheckInMetrics,
  publicKey?: string,
): Promise<DeviceIntegrity> {
  const { userId, nonce, device } = input;
  if (!nonce || !userId) throw new Error('Thiếu challenge chữ ký thiết bị');
  const start = performance.now();
  const [proof, integrityToken] = await Promise.all([
    signDevice(userId, nonce, device, input, publicKey).finally(() => {
      metrics.signatureMs += performance.now() - start;
    }),
    getIntegrityToken(nonce).finally(() => {
      metrics.integrityMs += performance.now() - start;
    }),
  ]);
  return { ...proof, integrityToken };
}

async function getIntegrityToken(nonce: string) {
  if (process.env.EXPO_PUBLIC_MOCK_INTEGRITY === 'true')
    return 'mock:valid:' + nonce;
  if (!(await prepareIntegrity())) return null;
  try {
    return await PlayIntegrity.requestStandardIntegrityToken(nonce);
  } catch {
    preparation = null;
    return null;
  }
}
