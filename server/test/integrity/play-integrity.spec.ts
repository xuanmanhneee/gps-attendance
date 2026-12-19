import { generateKeyPairSync } from 'node:crypto';
import { Logger } from '@nestjs/common';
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
    delete process.env.PLAY_INTEGRITY_POLICY;
    delete process.env.GOOGLE_PLAY_INTEGRITY_INTEGRATION_PACKAGE_NAME;
    delete process.env.PLAY_INTEGRITY_CERT_SHA256;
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

  it('kiểm tra đúng package của từng đường điểm danh', async () => {
    const partner = 'com.example.partner';
    process.env.GOOGLE_PLAY_INTEGRITY_INTEGRATION_PACKAGE_NAME = partner;
    verifier = createIntegrityVerifier();
    for (const integration of [true, false]) {
      const expected = integration ? partner : packageName;
      for (const requestPackageName of [partner, packageName]) {
        decode.mockResolvedValueOnce({
          data: {
            tokenPayloadExternal: {
              requestDetails: {
                requestPackageName,
                requestHash: input.nonce,
                timestampMillis: String(Date.now()),
              },
              appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED' },
              deviceIntegrity: {
                deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'],
              },
              accountDetails: { appLicensingVerdict: 'LICENSED' },
            },
          },
        });
        await expect(verifier.verify({ ...input, integration })).resolves.toBe(
          requestPackageName === expected ? 'valid' : 'invalid',
        );
        expect(decode).toHaveBeenLastCalledWith(
          expect.objectContaining({ packageName: expected }),
          expect.anything(),
        );
      }
    }
  });

  it('chặn sideload ngoài dev/test, thiếu hoặc sai cấu hình', () => {
    process.env.PLAY_INTEGRITY_POLICY = 'typo';
    expect(createIntegrityVerifier).toThrow('PLAY_INTEGRITY_POLICY');
    process.env.PLAY_INTEGRITY_POLICY = 'sideload';
    expect(createIntegrityVerifier).toThrow('PLAY_INTEGRITY_CERT_SHA256');
    process.env.PLAY_INTEGRITY_CERT_SHA256 = 'xx'.repeat(32);
    expect(createIntegrityVerifier).toThrow('PLAY_INTEGRITY_CERT_SHA256');
    process.env.PLAY_INTEGRITY_CERT_SHA256 = 'ab'.repeat(32);
    process.env.NODE_ENV = 'production';
    expect(createIntegrityVerifier).toThrow('sideload');
  });

  it('chỉ ghi kết quả sideload khi phát triển, không ghi token hay challenge', async () => {
    const log = jest.spyOn(Logger, 'log').mockImplementation(() => {});
    process.env.NODE_ENV = 'development';
    await verifier.verify({ ...input, token: null });
    expect(log).not.toHaveBeenCalled();
    process.env.PLAY_INTEGRITY_POLICY = 'sideload';
    process.env.PLAY_INTEGRITY_CERT_SHA256 = 'ab'.repeat(32);
    verifier = createIntegrityVerifier();
    decode.mockResolvedValueOnce({
      data: {
        tokenPayloadExternal: {
          requestDetails: { nonce: input.nonce },
          appIntegrity: { appRecognitionVerdict: 'UNEVALUATED' },
        },
      },
    });
    await verifier.verify(input);
    expect(JSON.parse(log.mock.calls[0][0])).toEqual({
      sessionId: 2,
      app: 'UNEVALUATED',
      challengeMatch: true,
      packageMatch: false,
      certMatch: false,
    });
  });

  it('sideload kiểm tra chứng chỉ, package, nonce và thiết bị dù không có giấy phép Play', async () => {
    const digest = Buffer.alloc(32, 255);
    const app = {
      appRecognitionVerdict: 'UNRECOGNIZED_VERSION',
      packageName,
      certificateSha256Digest: [digest.toString('base64url')],
    };
    const requestDetails = {
      requestPackageName: packageName,
      requestHash: input.nonce,
      timestampMillis: String(Date.now()),
    };
    const verify = (changes = {}) => {
      decode.mockResolvedValueOnce({
        data: {
          tokenPayloadExternal: {
            requestDetails,
            appIntegrity: app,
            deviceIntegrity: {
              deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'],
            },
            accountDetails: { appLicensingVerdict: 'UNLICENSED' },
            ...changes,
          },
        },
      });
      return verifier.verify(input);
    };
    await expect(verify()).resolves.toBe('invalid');
    process.env.PLAY_INTEGRITY_POLICY = 'sideload';
    process.env.PLAY_INTEGRITY_CERT_SHA256 = digest.toString('hex');
    verifier = createIntegrityVerifier();
    await expect(verify()).resolves.toBe('valid');
    await expect(
      verify({
        appIntegrity: {
          ...app,
          certificateSha256Digest: [app.certificateSha256Digest[0] + '='],
        },
      }),
    ).resolves.toBe('valid');
    for (const change of [
      { packageName: 'com.other.app' },
      { appRecognitionVerdict: 'UNEVALUATED' },
      { certificateSha256Digest: undefined },
      { certificateSha256Digest: [Buffer.alloc(32).toString('base64url')] },
    ]) {
      await expect(
        verify({ appIntegrity: { ...app, ...change } }),
      ).resolves.toBe('invalid');
    }
    await expect(verify({ deviceIntegrity: {} })).resolves.toBe('invalid');
    await expect(
      verify({ requestDetails: { ...requestDetails, requestHash: 'other' } }),
    ).resolves.toBe('invalid');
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
