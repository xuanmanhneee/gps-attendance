import { createPrivateKey } from 'node:crypto';
import { auth, playintegrity } from 'googleapis/build/src/apis/playintegrity';

import type {
  IntegrityVerdict,
  IntegrityVerifier,
  IntegrityVerifyInput,
} from './integrity-verifier';

function serviceAccount() {
  try {
    const credentials = JSON.parse(
      process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON ?? '',
    ) as Record<string, unknown>;
    const { type, project_id, client_email, private_key } = credentials;
    if (
      type === 'service_account' &&
      typeof project_id === 'string' &&
      /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project_id) &&
      typeof client_email === 'string' &&
      /^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/.test(client_email) &&
      typeof private_key === 'string'
    ) {
      const key = private_key.replace(/\\n/g, '\n');
      if (createPrivateKey(key).asymmetricKeyType === 'rsa') {
        return new auth.JWT({
          email: client_email,
          key,
          scopes: ['https://www.googleapis.com/auth/playintegrity'],
        });
      }
    }
  } catch {
    // Lỗi JSON/PEM có thể chứa một phần khóa bí mật.
  }
  throw new Error(
    'GOOGLE_APPLICATION_CREDENTIALS_JSON thiếu hoặc không hợp lệ',
  );
}

export class PlayIntegrityVerifier implements IntegrityVerifier {
  readonly requiresChallenge = true;
  private readonly packageName =
    process.env.GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME?.trim() ?? '';
  private readonly client: ReturnType<typeof playintegrity>;

  constructor() {
    if (
      !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(
        this.packageName,
      )
    ) {
      throw new Error(
        'GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME thiếu hoặc không hợp lệ',
      );
    }
    this.client = playintegrity({ version: 'v1', auth: serviceAccount() });
  }

  async verify({
    platform,
    token,
    nonce,
  }: IntegrityVerifyInput): Promise<IntegrityVerdict> {
    if (!token?.trim()) return 'unavailable';
    if (platform !== 'android' || !nonce) return 'invalid';

    try {
      const { data } = await this.client.v1.decodeIntegrityToken(
        {
          packageName: this.packageName,
          requestBody: { integrityToken: token },
        },
        { timeout: 5000, retry: false },
      );
      const payload = data.tokenPayloadExternal;
      const details = payload?.requestDetails;
      if (
        details?.requestPackageName !== this.packageName ||
        !/^\d+$/.test(details.timestampMillis ?? '') ||
        (details.requestHash ?? details.nonce) !== nonce
      ) {
        return 'invalid';
      }

      const age = Date.now() - Number(details.timestampMillis);
      if (
        age < -30_000 ||
        age > 120_000 ||
        payload?.appIntegrity?.appRecognitionVerdict !== 'PLAY_RECOGNIZED' ||
        !payload.deviceIntegrity?.deviceRecognitionVerdict?.includes(
          'MEETS_DEVICE_INTEGRITY',
        ) ||
        payload.accountDetails?.appLicensingVerdict !== 'LICENSED'
      ) {
        return 'invalid';
      }
      return 'valid';
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response
        ?.status;
      return status === 400 ? 'invalid' : 'unavailable';
    }
  }
}
