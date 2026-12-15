import { Inject, Injectable } from '@nestjs/common';
import type { Device, DeviceIntegrity } from '@gps-attendance/shared';

import { AttendanceValidationSignals } from '../../check-in-validation/attendance-validation.types';
import {
  INTEGRITY_VERIFIER,
  type IntegrityVerifier,
} from '../../integrity/integrity-verifier';
import { DeviceTrustService } from '../../device-trust/device-trust.service';
import { DeviceCheck } from '../checks/device.check';
import { ChallengeService } from './challenge.service';
import { DeviceHistoryService } from './device-history.service';

export type CollectSignalsResult =
  | { ok: true; signals: AttendanceValidationSignals }
  | { ok: false; reason: 'INVALID_CHALLENGE' | 'DUPLICATE_DEVICE' | 'DEVICE_BLOCKED' };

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

  get requiresChallenge(): boolean {
    return this.verifier.requiresChallenge;
  }

  async collect(input: {
    userId: number;
    sessionId: number;
    device: Device;
    integrity: DeviceIntegrity;
  }): Promise<CollectSignalsResult> {
    const { userId, sessionId, device, integrity } = input;
    let verdict: AttendanceValidationSignals['integrity'] = 'skipped';

    // Thiết bị đã được người khác dùng để điểm danh trong CHÍNH phiên này là
    // bằng chứng mạnh nhất (cùng lúc, cùng máy) nên từ chối cứng, và kiểm tra
    // trước để không tiêu thụ nonce. Nếu chính user này đã giữ thiết bị thì
    // record đã `present` và check-in đã bị chặn từ trước.
    if ((await this.deviceCheck.evaluate({ sessionId, deviceId: device.deviceId })).isDuplicate) {
      return { ok: false, reason: 'DUPLICATE_DEVICE' };
    }

    const trustStatus = await this.devices.register(userId, device);
    if (trustStatus === 'BLOCKED') {
      return { ok: false, reason: 'DEVICE_BLOCKED' };
    }

    if (this.verifier.requiresChallenge) {
      // Nonce bị tiêu thụ dù bằng chứng sai: client phải xin challenge mới.
      const nonceOk = await this.challenges.consume(
        integrity.nonce,
        userId,
        sessionId,
      );
      if (!nonceOk) return { ok: false, reason: 'INVALID_CHALLENGE' };

      verdict = await this.verifier.verify({
        token: integrity.integrityToken,
        nonce: integrity.nonce as string,
        userId,
        sessionId,
      });
    }

    const deviceShared = await this.deviceHistory.isSharedWithOtherUser(
      device.deviceId,
      userId,
    );
    return { ok: true, signals: { integrity: verdict, deviceShared, trustStatus } };
  }

  issueChallenge(userId: number, sessionId: number): Promise<string> {
    return this.challenges.issue(userId, sessionId);
  }

  remember(deviceId: string, userId: number): Promise<void> {
    return this.deviceHistory.remember(deviceId, userId);
  }
}
