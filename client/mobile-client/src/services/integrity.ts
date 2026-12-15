import type {
  AttendanceIntegrityInput,
  DeviceIntegrity,
} from '@gps-attendance/attendance-client';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import PlayIntegrity from 'react-native-google-play-integrity';
import { signDevice } from './device-proof';

let preparation: Promise<void> | null = null;

async function getIntegrityToken(nonce: string): Promise<string | null> {
  if (process.env.EXPO_PUBLIC_MOCK_INTEGRITY === 'true') {
    return `mock:valid:${nonce}`;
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
    return await PlayIntegrity.requestStandardIntegrityToken(nonce);
  } catch {
    // Provider có thể hết hạn. Lần sau chuẩn bị lại, lần này chuyển duyệt.
    preparation = null;
    return null;
  }
}

export async function getIntegrity(
  input: AttendanceIntegrityInput,
): Promise<DeviceIntegrity> {
  const { userId, nonce, device } = input;
  if (!nonce || !userId) throw new Error('Thiếu challenge chữ ký thiết bị');
  const proof = await signDevice(userId, nonce, device, input);
  return { ...proof, integrityToken: await getIntegrityToken(nonce) };
}
