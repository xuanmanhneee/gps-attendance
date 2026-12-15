import type {
  AttendanceIntegrityInput,
  DeviceIntegrity,
} from '@gps-attendance/attendance-client';

import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import PlayIntegrity from 'react-native-google-play-integrity';

let preparation: Promise<void> | null = null;

export async function getIntegrity({
  nonce,
}: AttendanceIntegrityInput): Promise<DeviceIntegrity> {
  if (!nonce) return { integrityToken: null };
  if (process.env.EXPO_PUBLIC_MOCK_INTEGRITY === 'true') {
    return { integrityToken: `mock:valid:${nonce}` };
  }

  const project = process.env.EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER;
  if (
    Platform.OS !== 'android' ||
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
    !project ||
    !/^\d+$/.test(project)
  ) {
    return { integrityToken: null };
  }

  try {
    if (!(await PlayIntegrity.isPlayIntegrityAvailable())) {
      return { integrityToken: null };
    }
    preparation ??= PlayIntegrity.prepareStandardIntegrityTokenProvider(
      project as `${number}`,
    );
    await preparation;
    return {
      integrityToken: await PlayIntegrity.requestStandardIntegrityToken(nonce),
    };
  } catch {
    // Provider có thể hết hạn. Lần sau chuẩn bị lại, lần này chuyển duyệt.
    preparation = null;
    return { integrityToken: null };
  }
}
