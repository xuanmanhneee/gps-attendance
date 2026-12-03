import { requireNativeModule } from 'expo-modules-core';

interface AppleAppAttestNativeModule {
  isSupported(): boolean;
  generateKey(): Promise<string>;
  attestKey(keyId: string, nonce: string): Promise<string>;
  generateAssertion(keyId: string, nonce: string): Promise<string>;
}

const nativeModule = () =>
  requireNativeModule<AppleAppAttestNativeModule>(
    'GpsAttendanceAppleAppAttest',
  );

export const isSupported = () => nativeModule().isSupported();
export const generateKey = () => nativeModule().generateKey();
export const attestKey = (keyId: string, nonce: string) =>
  nativeModule().attestKey(keyId, nonce);
export const generateAssertion = (keyId: string, nonce: string) =>
  nativeModule().generateAssertion(keyId, nonce);
