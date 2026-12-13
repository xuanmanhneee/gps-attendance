import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { serializeCheckInIntegrityInput } from '@gps-attendance/shared';
import type { Device, DeviceIntegrity, Location } from '@gps-attendance/shared';

import { AttendanceValidationSignals } from '../../attendance-validation/attendance-validation.types';
import {
  INTEGRITY_VERIFIER,
  type IntegrityVerifier,
} from '../../integrity/integrity-verifier';
import { DeviceCheck } from '../checks/device.check';
import { ChallengeService } from './challenge.service';
import { DeviceHistoryService } from './device-history.service';

export type CollectSignalsResult =
  | { ok: true; signals: AttendanceValidationSignals }
  | { ok: false; reason: 'INVALID_CHALLENGE' | 'DUPLICATE_DEVICE' };

/** Gom các tín hiệu cần I/O trước khi chạy `AttendanceValidationService`. */
@Injectable()
export class CheckInSignalsService {
  constructor(
    @Inject(INTEGRITY_VERIFIER) private readonly verifier: IntegrityVerifier,
    private readonly challenges: ChallengeService,
    private readonly deviceHistory: DeviceHistoryService,
    private readonly deviceCheck: DeviceCheck,
  ) {}

  get requiresChallenge(): boolean {
    return this.verifier.requiresChallenge;
  }

  async collect(input: {
    userId: number;
    sessionId: number;
    location: Location;
    device: Device;
    integrity: DeviceIntegrity;
  }): Promise<CollectSignalsResult> {
    const { userId, sessionId, location, device, integrity } = input;
    let verdict: AttendanceValidationSignals['integrity'] = 'skipped';

    // Thiết bị đã được người khác dùng để điểm danh trong CHÍNH phiên này là
    // bằng chứng mạnh nhất (cùng lúc, cùng máy) nên từ chối cứng, và kiểm tra
    // trước để không tiêu thụ nonce. Nếu chính user này đã giữ thiết bị thì
    // record đã `present` và check-in đã bị chặn từ trước.
    if (
      (
        await this.deviceCheck.evaluate({
          sessionId,
          deviceId: device.deviceId,
        })
      ).isDuplicate
    ) {
      return { ok: false, reason: 'DUPLICATE_DEVICE' };
    }

    if (this.verifier.requiresChallenge) {
      // Nonce bị tiêu thụ dù bằng chứng sai: client phải xin challenge mới.
      const nonceOk = await this.challenges.consume(
        integrity.nonce,
        userId,
        sessionId,
      );
      if (!nonceOk) return { ok: false, reason: 'INVALID_CHALLENGE' };

      const nonce = integrity.nonce as string;
      verdict = await this.verifier.verify({
        token: integrity.integrityToken,
        nonce,
        requestHash: createHash('sha256')
          .update(
            serializeCheckInIntegrityInput({
              sessionId,
              location,
              device,
              nonce,
            }),
          )
          .digest('hex'),
        userId,
        sessionId,
      });
    }

    const deviceShared = await this.deviceHistory.isSharedWithOtherUser(
      device.deviceId,
      userId,
    );
    return { ok: true, signals: { integrity: verdict, deviceShared } };
  }

  issueChallenge(userId: number, sessionId: number): Promise<string> {
    return this.challenges.issue(userId, sessionId);
  }

  remember(deviceId: string, userId: number): Promise<void> {
    return this.deviceHistory.remember(deviceId, userId);
  }
}
