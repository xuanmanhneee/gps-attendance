import { requireOptionalNativeModule } from 'expo';
import type {
  AttendanceIntegrityInput,
  DeviceIntegrity,
} from '@gps-attendance/attendance-client';
import {
  deviceProofMessage,
  serializeCheckInIntegrityInput,
} from '@gps-attendance/shared';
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

const key = requireOptionalNativeModule<{
  publicKey(): Promise<string>;
  sign(message: string): Promise<string>;
}>('AttendanceKey');

export class DeviceKeyUnavailable extends Error {}

export async function getIntegrity(
  input: AttendanceIntegrityInput,
): Promise<DeviceIntegrity> {
  if (!key) throw new DeviceKeyUnavailable();
  const { userId, nonce, device } = input;
  const publicKey = await key.publicKey();
  const signature = await key.sign(
    deviceProofMessage(userId, nonce, device, publicKey, input),
  );
  const integrityToken =
    process.env.EXPO_PUBLIC_MOCK_INTEGRITY === 'true'
      ? `mock:valid:${nonce}`
      : await (
          await getProvider()
        ).getToken(
          await Crypto.digestStringAsync(
            Crypto.CryptoDigestAlgorithm.SHA256,
            serializeCheckInIntegrityInput(input),
          ),
        );
  return { publicKey, signature, nonce, integrityToken };
}

export type { IntegrityProvider } from './integrity-provider';
