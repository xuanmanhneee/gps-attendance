import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { serializeCheckInIntegrityInput } from '@gps-attendance/shared';
import { verifyDeviceProof } from '../../device-trust/device-proof';
import type { Device, DeviceIntegrity, Location } from '@gps-attendance/shared';

import { CheckInValidationSignals } from '../../check-in-validation/check-in-validation.types';
import {
  INTEGRITY_VERIFIER,
  type IntegrityVerifier,
} from '../../integrity/integrity-verifier';
import { DeviceTrustService } from '../../device-trust/device-trust.service';
import { DeviceCheck } from '../checks/device.check';
import { track } from '../../audit-log/request-activity';
import { ChallengeService } from './challenge.service';
import { DeviceHistoryService } from './device-history.service';

export type CollectSignalsResult =
  | {
      ok: true;
      approved: boolean;
      fingerprint: string;
      registeredDeviceId: number | null;
      signals: CheckInValidationSignals;
    }
  | {
      ok: false;
      reason:
        | 'INTEGRITY_FAILED'
        | 'INVALID_DEVICE_PROOF'
        | 'INVALID_CHALLENGE'
        | 'DUPLICATE_DEVICE'
        | 'DEVICE_BLOCKED';
    };

/** Gom các tín hiệu cần I/O trước khi chạy `CheckInValidationService`. */
@Injectable()
export class CheckInSignalsService {
  constructor(
    @Inject(INTEGRITY_VERIFIER) private readonly verifier: IntegrityVerifier,
    private readonly challenges: ChallengeService,
    private readonly deviceHistory: DeviceHistoryService,
    private readonly deviceCheck: DeviceCheck,
    private readonly devices: DeviceTrustService,
  ) {}

  async collect(input: {
    integration?: boolean;
    score: number;
    userId: number;
    sessionId: number;
    device: Device;
    integrity: DeviceIntegrity;
    location: Location;
  }): Promise<CollectSignalsResult> {
    const { userId, sessionId, location, device, integrity } = input;
    let verdict: CheckInValidationSignals['integrity'] = 'skipped';

    if (
      !integrity.nonce ||
      !(await this.challenges.consume(integrity.nonce, userId, sessionId))
    ) {
      return { ok: false, reason: 'INVALID_CHALLENGE' };
    }
    const key = verifyDeviceProof(userId, device, integrity, input);
    if (!key) return { ok: false, reason: 'INVALID_DEVICE_PROOF' };
    const { fingerprint } = key;
    track({ device: fingerprint.slice(0, 16) });
    if (
      (
        await this.deviceCheck.evaluate({
          sessionId,
          userId,
          deviceId: fingerprint,
        })
      ).isDuplicate
    ) {
      await this.suspend(fingerprint);
      return { ok: false, reason: 'DUPLICATE_DEVICE' };
    }

    if (this.verifier.requiresChallenge) {
      verdict = await this.verifier.verify({
        platform: device.platform,
        token: integrity.integrityToken,
        nonce: integrity.nonce,
        integration: input.integration,
        requestHash: input.integration
          ? createHash('sha256')
              .update(
                serializeCheckInIntegrityInput({
                  sessionId,
                  location,
                  device,
                  nonce: integrity.nonce,
                }),
              )
              .digest('hex')
          : undefined,
        userId,
        sessionId,
      });
    }
    track({ integrity: verdict });
    if (verdict === 'invalid') return { ok: false, reason: 'INTEGRITY_FAILED' };
    // Điểm danh có chữ ký cũng đăng ký lại nếu lúc đăng nhập bị mất mạng.
    const suspended = await this.deviceHistory
      .suspended(fingerprint)
      .catch(() => true);
    const lowRisk =
      !suspended && Number.isFinite(input.score) && input.score < 20;
    const registered = await this.devices.register(
      userId,
      device,
      key,
      lowRisk ? sessionId : undefined,
    );
    if (!registered) return { ok: false, reason: 'INVALID_DEVICE_PROOF' };
    const { trustStatus, id: registeredDeviceId } = registered;
    if (trustStatus === 'BLOCKED')
      return { ok: false, reason: 'DEVICE_BLOCKED' };
    return {
      ok: true,
      approved: registered.approved,
      fingerprint,
      registeredDeviceId,
      signals: {
        integrity: verdict,
        deviceShared: false,
        trustStatus,
        cleanDevice:
          lowRisk &&
          registeredDeviceId !== null &&
          trustStatus === 'TRUSTED' &&
          registered.approved &&
          registered.eligible === true,
      },
    };
  }

  suspend(fingerprint: string) {
    return this.deviceHistory.suspend(fingerprint);
  }

  issueChallenge(userId: number, sessionId: number): Promise<string> {
    return this.challenges.issue(userId, sessionId);
  }
}
