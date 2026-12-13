import type {
  CheckInIntegrityInput,
  DeviceIntegrity,
} from '@gps-attendance/shared';
import { serializeCheckInIntegrityInput } from '@gps-attendance/shared';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

import type { IntegrityProvider } from './integrity-provider';
import { unsupportedIntegrityProvider } from './unsupported-integrity.provider';

let provider: Promise<IntegrityProvider> | null = null;

function getProvider(): Promise<IntegrityProvider> {
  if (
    Platform.OS !== 'android' ||
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient
  ) {
    // shortcut: Expo Go sends no integrity token, use a development build to test native attestation.
    return Promise.resolve(unsupportedIntegrityProvider);
  }

  return (provider ??= import('./android-integrity.provider').then(
    ({ AndroidIntegrityProvider }) =>
      new AndroidIntegrityProvider(
        process.env.EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER,
      ),
  ));
}

/**
 * Tạo bằng chứng integrity gắn với dữ liệu điểm danh và nonce server cấp.
 * Không có nonce nghĩa là server đang tắt xác minh (INTEGRITY_MODE=off), nên
 * không gọi Play Integrity.
 *
 * `EXPO_PUBLIC_MOCK_INTEGRITY=true` trả token giả `mock:valid:<nonce>` để chạy
 * thử luồng challenge với server `INTEGRITY_MODE=mock`. Chỉ dùng dev; server
 * production từ chối chế độ mock.
 */
export async function getIntegrity(
  input: CheckInIntegrityInput,
): Promise<DeviceIntegrity> {
  if (!input.nonce) return { integrityToken: null };
  if (process.env.EXPO_PUBLIC_MOCK_INTEGRITY === 'true') {
    return { integrityToken: `mock:valid:${input.nonce}` };
  }

  const requestHash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    serializeCheckInIntegrityInput(input),
  );

  return { integrityToken: await (await getProvider()).getToken(requestHash) };
}

export type { IntegrityProvider } from './integrity-provider';
