import { generateKeyPairSync } from 'node:crypto';
import { playintegrity_v1 } from 'googleapis/build/src/apis/playintegrity';

import { createIntegrityVerifier } from '../../src/integrity/integrity.module';
import type { IntegrityVerifier } from '../../src/integrity/integrity-verifier';

describe('Play Integrity', () => {
  const original = process.env;
  const packageName = 'com.example.attendance';
  const input = {
    platform: 'android' as const,
    token: 'token',
    nonce: 'once',
    userId: 1,
    sessionId: 2,
  };
  const key = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  }).privateKey.export({ format: 'pem', type: 'pkcs8' });
  const decode = jest.fn();
  let verifier: IntegrityVerifier;

  beforeEach(() => {
    process.env = {
      ...original,
      INTEGRITY_MODE: 'play',
      GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME: packageName,
      GOOGLE_APPLICATION_CREDENTIALS_JSON: JSON.stringify({
        type: 'service_account',
        project_id: 'example-project',
        client_email: 'test@example-project.iam.gserviceaccount.com',
        private_key: key,
      }),
    };
    jest
      .spyOn(playintegrity_v1.Resource$V1.prototype, 'decodeIntegrityToken')
      .mockImplementation(decode);
    verifier = createIntegrityVerifier();
  });

  afterEach(() => {
    process.env = original;
    jest.restoreAllMocks();
    decode.mockReset();
  });

  it('từ chối cấu hình thiếu package hoặc sai khóa', () => {
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON = '{}';
    expect(createIntegrityVerifier).toThrow(
      'GOOGLE_APPLICATION_CREDENTIALS_JSON',
    );
    delete process.env.GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME;
    expect(createIntegrityVerifier).toThrow(
      'GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME',
    );
  });

  it('kiểm tra challenge, thời gian, ứng dụng, thiết bị và giấy phép', async () => {
    const requestDetails = {
      requestPackageName: packageName,
      requestHash: input.nonce,
      timestampMillis: String(Date.now()),
    };
    const valid = {
      requestDetails,
      appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED' },
      deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
      accountDetails: { appLicensingVerdict: 'LICENSED' },
    };
    const verify = (tokenPayloadExternal: unknown) => {
      decode.mockResolvedValueOnce({ data: { tokenPayloadExternal } });
      return verifier.verify(input);
    };
    expect(verifier.requiresChallenge).toBe(true);
    await expect(verify(valid)).resolves.toBe('valid');
    expect(decode).toHaveBeenCalledWith(
      { packageName, requestBody: { integrityToken: input.token } },
      expect.anything(),
    );
    for (const change of [
      { requestHash: 'other' },
      { requestPackageName: 'com.other.app' },
      { timestampMillis: String(Date.now() - 121000) },
      { timestampMillis: String(Date.now() + 60000) },
      { timestampMillis: 'bad' },
    ]) {
      await expect(
        verify({ ...valid, requestDetails: { ...requestDetails, ...change } }),
      ).resolves.toBe('invalid');
    }
    for (const field of ['appIntegrity', 'deviceIntegrity', 'accountDetails']) {
      await expect(verify({ ...valid, [field]: {} })).resolves.toBe('invalid');
    }
    await expect(verify(null)).resolves.toBe('invalid');
  });

  it('phân biệt thiếu token, sai token và lỗi dịch vụ', async () => {
    await expect(verifier.verify({ ...input, token: null })).resolves.toBe(
      'unavailable',
    );
    await expect(verifier.verify({ ...input, platform: 'ios' })).resolves.toBe(
      'invalid',
    );
    expect(decode).not.toHaveBeenCalled();
    decode.mockRejectedValueOnce({ response: { status: 400 } });
    await expect(verifier.verify(input)).resolves.toBe('invalid');
    decode.mockRejectedValueOnce({ response: { status: 503 } });
    await expect(verifier.verify(input)).resolves.toBe('unavailable');
  });
});
