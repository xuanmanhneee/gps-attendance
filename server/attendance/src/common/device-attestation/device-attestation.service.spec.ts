import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { EXPO_GO_DEMO_ATTESTATION_TOKEN } from '@gps-attendance/shared';
import { google } from 'googleapis';
import { DeviceAttestationService } from './device-attestation.service';

const encodeCborLength = (major: number, length: number): Buffer => {
  if (length < 24) return Buffer.from([(major << 5) | length]);
  if (length < 256) return Buffer.from([(major << 5) | 24, length]);
  const result = Buffer.alloc(3);
  result[0] = (major << 5) | 25;
  result.writeUInt16BE(length, 1);
  return result;
};

const encodeCborBytes = (value: Buffer) =>
  Buffer.concat([encodeCborLength(2, value.length), value]);

const encodeCborText = (value: string) => {
  const bytes = Buffer.from(value);
  return Buffer.concat([encodeCborLength(3, bytes.length), bytes]);
};

const encodeAssertion = (authenticatorData: Buffer, signature: Buffer) => {
  const entries = [
    [encodeCborText('authenticatorData'), encodeCborBytes(authenticatorData)],
    [encodeCborText('signature'), encodeCborBytes(signature)],
  ];
  return Buffer.concat([
    encodeCborLength(5, entries.length),
    ...entries.flat(),
  ]).toString('base64url');
};

describe('DeviceAttestationService', () => {
  const service = new DeviceAttestationService();
  const originalPackageName = process.env.GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME;
  const originalCredentials = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  const originalNodeEnv = process.env.NODE_ENV;
  const originalLoadTestMode = process.env.LOAD_TEST_MODE;
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalAppleAppId = process.env.APPLE_APP_ATTEST_APP_ID;
  const originalAppleRoot = process.env.APPLE_APP_ATTEST_ROOT_CA_PEM;
  const originalExpoGoDemoBypass =
    process.env.ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS;
  const playIntegrity = jest.spyOn(google, 'playintegrity');

  beforeEach(() => {
    delete process.env.GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
    delete process.env.ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS;
  });

  afterAll(() => {
    if (originalPackageName === undefined) {
      delete process.env.GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME;
    } else {
      process.env.GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME = originalPackageName;
    }
    if (originalCredentials === undefined) {
      delete process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
    } else {
      process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON = originalCredentials;
    }
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    if (originalLoadTestMode === undefined) {
      delete process.env.LOAD_TEST_MODE;
    } else {
      process.env.LOAD_TEST_MODE = originalLoadTestMode;
    }
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
    if (originalAppleAppId === undefined) {
      delete process.env.APPLE_APP_ATTEST_APP_ID;
    } else {
      process.env.APPLE_APP_ATTEST_APP_ID = originalAppleAppId;
    }
    if (originalAppleRoot === undefined) {
      delete process.env.APPLE_APP_ATTEST_ROOT_CA_PEM;
    } else {
      process.env.APPLE_APP_ATTEST_ROOT_CA_PEM = originalAppleRoot;
    }
    if (originalExpoGoDemoBypass === undefined) {
      delete process.env.ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS;
    } else {
      process.env.ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS =
        originalExpoGoDemoBypass;
    }
    playIntegrity.mockRestore();
  });

  it('marks Expo Go demo attestation as bypassed only when explicitly enabled in development', async () => {
    process.env.NODE_ENV = 'development';
    process.env.ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS = 'true';

    await expect(
      service.verify(
        'android',
        EXPO_GO_DEMO_ATTESTATION_TOKEN,
        'server-issued-challenge',
      ),
    ).resolves.toEqual({
      isValid: false,
      verdict: 'EXPO_GO_DEMO_ATTESTATION_BYPASSED',
      reasons: ['EXPO_GO_DEMO_ATTESTATION_BYPASSED'],
    });
  });

  it('does not accept the Expo Go demo marker when the bypass is disabled', async () => {
    process.env.NODE_ENV = 'development';

    await expect(
      service.verify(
        'android',
        EXPO_GO_DEMO_ATTESTATION_TOKEN,
        'server-issued-challenge',
      ),
    ).resolves.toMatchObject({
      isValid: false,
      verdict: 'PROVIDER_NOT_CONFIGURED',
    });
  });

  it('does not trust client-asserted Android integrity without a configured provider', async () => {
    await expect(
      service.verify(
        'android',
        JSON.stringify({
          deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'],
          securityChecks: { offlineAttestation: true },
        }),
        'expected-nonce',
      ),
    ).resolves.toEqual({
      isValid: false,
      verdict: 'PROVIDER_NOT_CONFIGURED',
      reasons: ['PLATFORM_ATTESTATION_VERIFICATION_NOT_CONFIGURED'],
    });
  });

  it('does not trust an iOS token without an App Attest proof', async () => {
    await expect(service.verify('ios', 'client-asserted-token', 'nonce')).resolves.toEqual({
      isValid: false,
      verdict: 'APP_ATTEST_PROOF_MISSING',
      reasons: ['APP_ATTEST_PROOF_MISSING'],
    });
  });

  it('verifies a signed App Attest assertion and enforces its monotonic counter', async () => {
    process.env.APPLE_APP_ATTEST_APP_ID = 'TEAMID.com.example.attendance';
    const nonce = 'server-issued-challenge';
    const { privateKey, publicKey } = generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    const authenticatorData = Buffer.alloc(37);
    const appIdHash = createHash('sha256')
      .update(process.env.APPLE_APP_ATTEST_APP_ID)
      .digest();
    appIdHash.copy(authenticatorData, 0);
    authenticatorData.writeUInt32BE(9, 33);
    const clientDataHash = createHash('sha256').update(nonce).digest();
    const signature = sign(
      'sha256',
      Buffer.concat([authenticatorData, clientDataHash]),
      privateKey,
    );
    const assertion = encodeAssertion(authenticatorData, signature);
    const publicKeyPem = publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString();

    await expect(
      service.verify('ios', null, nonce, {
        keyId: 'app-attest-key',
        assertion,
        registeredKeyId: 'app-attest-key',
        registeredPublicKeyPem: publicKeyPem,
        registeredCounter: 8,
      }),
    ).resolves.toMatchObject({
      isValid: true,
      verdict: 'APP_ATTEST_VERIFIED',
      keyId: 'app-attest-key',
      counter: 9,
    });

    await expect(
      service.verify('ios', null, nonce, {
        keyId: 'app-attest-key',
        assertion,
        registeredKeyId: 'app-attest-key',
        registeredPublicKeyPem: publicKeyPem,
        registeredCounter: 9,
      }),
    ).resolves.toMatchObject({
      isValid: false,
      verdict: 'ASSERTION_COUNTER_OR_APP_ID_INVALID',
    });
  });

  it('rejects App Attest registration if the Apple trust root is not configured', async () => {
    delete process.env.APPLE_APP_ATTEST_APP_ID;
    delete process.env.APPLE_APP_ATTEST_ROOT_CA_PEM;

    await expect(
      service.verify('ios', null, 'nonce', {
        keyId: 'app-attest-key',
        attestationObject: Buffer.from('not-cbor').toString('base64url'),
      }),
    ).resolves.toMatchObject({
      isValid: false,
      verdict: 'PROVIDER_NOT_CONFIGURED',
    });
  });

  it('accepts a fresh, recognized Play Integrity token from Google', async () => {
    process.env.GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME = 'com.example.attendance';
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON = JSON.stringify({
      type: 'service_account',
      project_id: 'test-project',
      client_email: 'test@example.invalid',
      private_key: 'test-only-private-key',
    });

    const decodeIntegrityToken = jest.fn().mockResolvedValue({
      data: {
        tokenPayloadExternal: {
          requestDetails: {
            requestPackageName: 'com.example.attendance',
            timestampMillis: String(Date.now()),
            requestHash: 'nonce-1',
          },
          appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED' },
          deviceIntegrity: {
            deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'],
          },
          accountDetails: { appLicensingVerdict: 'LICENSED' },
        },
      },
    });
    playIntegrity.mockReturnValue({
      v1: { decodeIntegrityToken },
    } as never);

    await expect(
      service.verify('android', 'google-issued-token', 'nonce-1'),
    ).resolves.toEqual({
      isValid: true,
      verdict: 'PLAY_INTEGRITY_VERIFIED',
      reasons: [],
    });
    expect(decodeIntegrityToken).toHaveBeenCalledWith({
      packageName: 'com.example.attendance',
      requestBody: { integrityToken: 'google-issued-token' },
    });
  });

  it('rejects a Google token whose request hash does not match the issued nonce', async () => {
    process.env.GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME = 'com.example.attendance';
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON = JSON.stringify({
      type: 'service_account',
      project_id: 'test-project',
      client_email: 'test@example.invalid',
      private_key: 'test-only-private-key',
    });
    playIntegrity.mockReturnValue({
      v1: {
        decodeIntegrityToken: jest.fn().mockResolvedValue({
          data: {
            tokenPayloadExternal: {
              requestDetails: {
                requestPackageName: 'com.example.attendance',
                timestampMillis: String(Date.now()),
                requestHash: 'another-nonce',
              },
            },
          },
        }),
      },
    } as never);

    await expect(
      service.verify('android', 'google-issued-token', 'expected-nonce'),
    ).resolves.toEqual({
      isValid: false,
      verdict: 'ATTESTATION_NONCE_MISMATCH',
      reasons: ['ATTESTATION_NONCE_MISMATCH'],
    });
  });

  it('accepts the fixed load-test token only for the isolated load-test database', async () => {
    process.env.NODE_ENV = 'test';
    process.env.LOAD_TEST_MODE = 'true';
    process.env.DATABASE_URL =
      'postgresql://perf:perf@postgres:5432/gps_attendance_loadtest';

    await expect(
      service.verify('android', 'gps-attendance-loadtest-attestation'),
    ).resolves.toEqual({
      isValid: true,
      verdict: 'LOAD_TEST_VERIFIED',
      reasons: [],
    });

    process.env.DATABASE_URL =
      'postgresql://perf:perf@postgres:5432/not_the_loadtest_database';
    await expect(
      service.verify('android', 'gps-attendance-loadtest-attestation'),
    ).resolves.toMatchObject({ isValid: false });
    delete process.env.LOAD_TEST_MODE;
  });
});
