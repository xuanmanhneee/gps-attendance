import { Inject, Injectable } from '@nestjs/common';
import { verifyDeviceProof } from '../../device-trust/device-proof';
import type { Device, DeviceIntegrity, Location } from '@gps-attendance/shared';

import { AttendanceValidationSignals } from '../../check-in-validation/attendance-validation.types';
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
      fingerprint: string;
      registeredDeviceId: number;
      signals: AttendanceValidationSignals;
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
    userId: number;
    sessionId: number;
    device: Device;
    integrity: DeviceIntegrity;
    location: Location;
  }): Promise<CollectSignalsResult> {
    const { userId, sessionId, device, integrity } = input;
    let verdict: AttendanceValidationSignals['integrity'] = 'skipped';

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
      (await this.deviceCheck.evaluate({ sessionId, deviceId: fingerprint }))
        .isDuplicate
    ) {
      return { ok: false, reason: 'DUPLICATE_DEVICE' };
    }

    if (this.verifier.requiresChallenge) {
      verdict = await this.verifier.verify({
        platform: device.platform,
        token: integrity.integrityToken,
        nonce: integrity.nonce,
        userId,
        sessionId,
      });
    }
    track({ integrity: verdict });
    if (verdict === 'invalid') return { ok: false, reason: 'INTEGRITY_FAILED' };
    // Điểm danh có chữ ký cũng đăng ký lại nếu lúc đăng nhập bị mất mạng.
    const registered = await this.devices.register(
      userId,
      device,
      key,
      sessionId,
    );
    if (!registered) return { ok: false, reason: 'INVALID_DEVICE_PROOF' };
    const { trustStatus, id: registeredDeviceId } = registered;
    if (trustStatus === 'BLOCKED')
      return { ok: false, reason: 'DEVICE_BLOCKED' };
    const deviceShared = await this.deviceHistory.isSharedWithOtherUser(
      fingerprint,
      userId,
    );
    track({ shared: deviceShared });
    return {
      ok: true,
      fingerprint,
      registeredDeviceId,
      signals: { integrity: verdict, deviceShared, trustStatus },
    };
  }

  issueChallenge(userId: number, sessionId: number): Promise<string> {
    return this.challenges.issue(userId, sessionId);
  }

  remember(deviceId: string, userId: number): Promise<void> {
    return this.deviceHistory.remember(deviceId, userId);
  }
}
