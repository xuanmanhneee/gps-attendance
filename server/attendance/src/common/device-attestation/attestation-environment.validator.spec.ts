import { generateKeyPairSync } from 'node:crypto';

import { validateAttestationEnvironment } from './attestation-environment.validator';

describe('validateAttestationEnvironment', () => {
  it('reports missing provider configuration without including secret values', () => {
    const errors = validateAttestationEnvironment({
      GOOGLE_APPLICATION_CREDENTIALS_JSON: 'sensitive-test-value',
      APPLE_APP_ATTEST_ROOT_CA_PEM: 'another-sensitive-value',
    });

    expect(errors).toEqual(
      expect.arrayContaining([
        'GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME is missing or invalid',
        'APPLE_APP_ATTEST_APP_ID is missing or invalid',
        'APPLE_APP_ATTEST_ROOT_CA_PEM must contain one PEM certificate',
      ]),
    );
    expect(errors.join('\n')).not.toContain('sensitive-test-value');
    expect(errors.join('\n')).not.toContain('another-sensitive-value');
  });

  it('accepts structurally valid Google service-account credentials', () => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: {
        type: 'pkcs8',
        format: 'pem',
      },
      publicKeyEncoding: {
        type: 'spki',
        format: 'pem',
      },
    });
    const credentials = JSON.stringify({
      type: 'service_account',
      project_id: 'gps-attendance-stage',
      client_email: 'attendance@gps-attendance-stage.iam.gserviceaccount.com',
      private_key: privateKey,
    });
    const errors = validateAttestationEnvironment({
      GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME: 'com.example.attendance',
      GOOGLE_APPLICATION_CREDENTIALS_JSON: credentials,
      APPLE_APP_ATTEST_APP_ID: 'ABCDE12345.com.example.attendance',
      APPLE_APP_ATTEST_ENVIRONMENT: 'development',
      APPLE_APP_ATTEST_ROOT_CA_PEM: 'invalid-certificate',
    });

    expect(errors).not.toContain(
      'GOOGLE_APPLICATION_CREDENTIALS_JSON is not valid JSON',
    );
    expect(errors).not.toContain(
      'Google service account private_key is not a valid PEM key',
    );
    expect(errors).toContain(
      'APPLE_APP_ATTEST_ROOT_CA_PEM must contain one PEM certificate',
    );
  });
});
