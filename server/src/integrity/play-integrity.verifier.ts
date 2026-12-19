import { createPrivateKey } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { track } from '../audit-log/request-activity';
import type { ActivityItem } from '@gps-attendance/shared';
import { auth, playintegrity } from 'googleapis/build/src/apis/playintegrity';

import type {
  IntegrityVerdict,
  IntegrityVerifier,
  IntegrityVerifyInput,
} from './integrity-verifier';

const MAX_TOKEN_AGE_MS = 2 * 60_000;
const MAX_FUTURE_SKEW_MS = 30_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export function isTrustedPlayIntegrityVerdict(
  value: unknown,
  expectedPackageName: string,
  expectedRequestHash: string,
  nowMs = Date.now(),
): boolean {
  if (!isRecord(value) || !isRecord(value.tokenPayloadExternal)) return false;

  const payload = value.tokenPayloadExternal;
  const request = payload.requestDetails;
  const app = payload.appIntegrity;
  const device = payload.deviceIntegrity;
  if (!isRecord(request) || !isRecord(app) || !isRecord(device)) return false;

  const timestampMs = Number(request.timestampMillis);
  const deviceVerdicts = device.deviceRecognitionVerdict;

  return (
    request.requestPackageName === expectedPackageName &&
    request.requestHash === expectedRequestHash &&
    Number.isFinite(timestampMs) &&
    timestampMs >= nowMs - MAX_TOKEN_AGE_MS &&
    timestampMs <= nowMs + MAX_FUTURE_SKEW_MS &&
    app.appRecognitionVerdict === 'PLAY_RECOGNIZED' &&
    app.packageName === expectedPackageName &&
    Array.isArray(deviceVerdicts) &&
    deviceVerdicts.includes('MEETS_DEVICE_INTEGRITY')
  );
}

function serviceAccount() {
  if (
    !process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON &&
    process.env.GOOGLE_APPLICATION_CREDENTIALS
  )
    return new auth.GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/playintegrity'],
    });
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
    process.env.GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME?.trim() ||
    process.env.PLAY_INTEGRITY_PACKAGE_NAME?.trim() ||
    '';
  private readonly integrationPackageName =
    process.env.GOOGLE_PLAY_INTEGRITY_INTEGRATION_PACKAGE_NAME?.trim() ||
    this.packageName;
  private readonly client: ReturnType<typeof playintegrity>;
  private readonly sideloadDigest?: string;

  constructor() {
    const validPackage = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
    if (!validPackage.test(this.packageName)) {
      throw new Error(
        'GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME thiếu hoặc không hợp lệ',
      );
    }
    if (!validPackage.test(this.integrationPackageName)) {
      throw new Error(
        'GOOGLE_PLAY_INTEGRITY_INTEGRATION_PACKAGE_NAME không hợp lệ',
      );
    }
    const policy = process.env.PLAY_INTEGRITY_POLICY ?? 'strict';
    if (policy === 'sideload') {
      const env = process.env.NODE_ENV;
      if (env !== 'development' && env !== 'test') {
        throw new Error(
          'PLAY_INTEGRITY_POLICY=sideload chỉ dùng ở development hoặc test',
        );
      }
      const hex = process.env.PLAY_INTEGRITY_CERT_SHA256?.trim() ?? '';
      if (!/^[a-fA-F0-9]{64}$/.test(hex)) {
        throw new Error('PLAY_INTEGRITY_CERT_SHA256 phải gồm 64 ký tự hex');
      }
      this.sideloadDigest = Buffer.from(hex, 'hex').toString('base64url');
    } else if (policy !== 'strict') {
      throw new Error('PLAY_INTEGRITY_POLICY không hợp lệ (strict | sideload)');
    }
    this.client = playintegrity({ version: 'v1', auth: serviceAccount() });
  }

  async verify({
    integration,
    sessionId,
    platform,
    token,
    nonce,
    requestHash,
  }: IntegrityVerifyInput): Promise<IntegrityVerdict> {
    const packageName = integration
      ? this.integrationPackageName
      : this.packageName;
    const trace = (result: NonNullable<ActivityItem['play']>) => {
      track({ play: result });
      if (this.sideloadDigest && process.env.NODE_ENV === 'development') {
        Logger.log(JSON.stringify({ sessionId, ...result }), 'PlayIntegrity');
      }
    };
    if (!token?.trim()) {
      trace({ error: 'NO_TOKEN' });
      return 'unavailable';
    }
    if (platform !== 'android' || !nonce) return 'invalid';

    try {
      const { data } = await this.client.v1.decodeIntegrityToken(
        {
          packageName,
          requestBody: { integrityToken: token },
        },
        { timeout: 5000, retry: false },
      );
      const payload = data.tokenPayloadExternal;
      const details = payload?.requestDetails;
      const app = payload?.appIntegrity;
      const certs = app?.certificateSha256Digest;
      const certMatch =
        !!this.sideloadDigest &&
        Array.isArray(certs) &&
        certs.length === 1 &&
        (certs[0] === this.sideloadDigest ||
          certs[0] === this.sideloadDigest + '=');
      trace({
        app: app?.appRecognitionVerdict ?? undefined,
        device: payload?.deviceIntegrity?.deviceRecognitionVerdict ?? undefined,
        license: payload?.accountDetails?.appLicensingVerdict ?? undefined,
        challengeMatch:
          (details?.requestHash ?? details?.nonce) === (requestHash ?? nonce),
        packageMatch: app?.packageName === packageName,
        certMatch: this.sideloadDigest ? certMatch : undefined,
      });
      if (
        details?.requestPackageName !== packageName ||
        !/^\d+$/.test(details.timestampMillis ?? '') ||
        (details.requestHash ?? details.nonce) !== (requestHash ?? nonce)
      ) {
        return 'invalid';
      }

      const age = Date.now() - Number(details.timestampMillis);
      if (age < -30_000 || age > 120_000) return 'invalid';
      const labels = payload?.deviceIntegrity?.deviceRecognitionVerdict;
      const trusted = labels?.includes('MEETS_DEVICE_INTEGRITY');
      track({
        badDevice:
          !!payload?.deviceIntegrity &&
          !trusted &&
          app?.appRecognitionVerdict !== 'UNEVALUATED',
        badCertificate:
          !!this.sideloadDigest &&
          app?.packageName === packageName &&
          !!certs?.length &&
          !certMatch,
      });
      if (!trusted) return 'invalid';

      if (this.sideloadDigest) {
        if (
          (app?.appRecognitionVerdict !== 'UNRECOGNIZED_VERSION' &&
            app?.appRecognitionVerdict !== 'PLAY_RECOGNIZED') ||
          app.packageName !== packageName ||
          !certMatch
        ) {
          return 'invalid';
        }
        return 'valid';
      }
      if (
        requestHash &&
        !isTrustedPlayIntegrityVerdict(data, packageName, requestHash)
      )
        return 'invalid';
      return app?.appRecognitionVerdict === 'PLAY_RECOGNIZED' &&
        payload?.accountDetails?.appLicensingVerdict === 'LICENSED'
        ? 'valid'
        : 'invalid';
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response
        ?.status;
      trace({ error: 'DECODE_FAILED', status });
      return status === 400 ? 'invalid' : 'unavailable';
    }
  }
}
