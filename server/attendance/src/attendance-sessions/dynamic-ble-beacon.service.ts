import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import {
  BLE_IOS_UUID_PREFIX_HEX,
  BLE_SERVICE_UUID,
  type BleBeaconToken,
  type BleEvidence,
} from '@gps-attendance/shared';
import type { AttendanceSession } from './attendance-session.model';

const BLE_TOKEN_BYTES = 5;
const BLE_WINDOW_MS = 30_000;

export type BleEvidenceReason =
  | 'BLE_NOT_DETECTED'
  | 'BLE_UNAVAILABLE'
  | 'BLE_INVALID_TOKEN'
  | 'BLE_WRONG_FLOOR'
  | 'BLE_WEAK_SIGNAL'
  | 'BLE_SESSION_MISMATCH';

export interface BleAssessment {
  mode: 'DISABLED' | 'OPTIONAL' | 'REQUIRED';
  passed: boolean;
  status:
    | 'DISABLED'
    | 'NOT_DETECTED'
    | 'UNAVAILABLE'
    | 'UNCONFIGURED'
    | 'INVALID'
    | 'PASS';
  reason?: BleEvidenceReason;
  expectedFloor: number | null;
  detectedFloor: number | null;
  rssi: number | null;
  rssiThreshold: number;
  sessionShortIdValid: boolean | null;
  rollingTokenValid: boolean | null;
  scanDurationMs: number | null;
}

@Injectable()
export class DynamicBleBeaconService {
  issueToken(session: AttendanceSession, now = new Date()): BleBeaconToken {
    const floor = parseRoomFloor(session.room?.floor ?? null);
    if (floor === null) {
      throw new BadRequestException({
        code: 'BLE_FLOOR_NOT_CONFIGURED',
        message: 'Phòng học chưa có số tầng dạng số để phát tín hiệu BLE.',
      });
    }

    const sessionShortId = sessionShortIdHex(session.id);
    const timeWindow = Math.floor(now.getTime() / BLE_WINDOW_MS);
    const rollingToken = this.createRollingToken(
      session.id,
      floor,
      timeWindow,
    );
    const serviceDataHex = [
      sessionShortId,
      signedFloorHex(floor),
      rollingToken,
    ].join('');
    const iosServiceUuid = formatUuid(`${BLE_IOS_UUID_PREFIX_HEX}${serviceDataHex}`);
    const secondsIntoWindow = Math.floor(
      (now.getTime() % BLE_WINDOW_MS) / 1000,
    );

    return {
      serviceUuid: BLE_SERVICE_UUID,
      sessionShortId,
      floor,
      rollingToken,
      iosServiceUuid,
      expiresInSeconds: Math.max(1, 30 - secondsIntoWindow),
    };
  }

  assess(
    session: AttendanceSession,
    evidence: BleEvidence | undefined,
    now = new Date(),
  ): BleAssessment {
    const mode = session.bleVerificationMode ?? 'OPTIONAL';
    const expectedFloor = parseRoomFloor(session.room?.floor ?? null);
    const rssiThreshold = session.bleRssiThreshold ?? -75;
    const base: BleAssessment = {
      mode,
      passed: false,
      status: mode === 'DISABLED' ? 'DISABLED' : 'NOT_DETECTED',
      expectedFloor,
      detectedFloor: evidence?.floor ?? null,
      rssi: evidence?.rssi ?? null,
      rssiThreshold,
      sessionShortIdValid: null,
      rollingTokenValid: null,
      scanDurationMs: evidence?.scanDurationMs ?? null,
    };

    if (mode === 'DISABLED') return base;
    if (!evidence || !evidence.detected) {
      return { ...base, reason: 'BLE_NOT_DETECTED' };
    }
    if (!evidence.bluetoothEnabled) {
      return {
        ...base,
        status: 'UNAVAILABLE',
        reason: 'BLE_UNAVAILABLE',
      };
    }
    if (expectedFloor === null) {
      return { ...base, status: 'UNCONFIGURED' };
    }

    const sessionShortIdValid =
      typeof evidence.sessionShortId === 'string' &&
      evidence.sessionShortId.toLowerCase() ===
        sessionShortIdHex(session.id);
    const rollingTokenValid = this.verifyRollingToken(
      session.id,
      expectedFloor,
      evidence.rollingToken,
      now,
    );
    const common = {
      ...base,
      sessionShortIdValid,
      rollingTokenValid,
    };

    const detectedFloorIsValid = typeof evidence.floor === 'number';
    if (detectedFloorIsValid && evidence.floor !== expectedFloor) {
      return {
        ...common,
        status: 'INVALID',
        reason: 'BLE_WRONG_FLOOR',
      };
    }
    if (!sessionShortIdValid) {
      return {
        ...common,
        status: 'INVALID',
        reason: 'BLE_SESSION_MISMATCH',
      };
    }
    if (!rollingTokenValid || !detectedFloorIsValid) {
      return {
        ...common,
        status: 'INVALID',
        reason: 'BLE_INVALID_TOKEN',
      };
    }
    if (typeof evidence.rssi !== 'number' || evidence.rssi < rssiThreshold) {
      return {
        ...common,
        status: 'INVALID',
        reason: 'BLE_WEAK_SIGNAL',
      };
    }

    return { ...common, passed: true, status: 'PASS' };
  }

  private verifyRollingToken(
    sessionId: number,
    floor: number,
    token: string | undefined,
    now: Date,
  ): boolean {
    if (!token || !/^[0-9a-f]{10}$/i.test(token)) return false;
    const provided = Buffer.from(token, 'hex');
    const currentWindow = Math.floor(now.getTime() / BLE_WINDOW_MS);
    return [currentWindow, currentWindow - 1].some((window) => {
      const expected = Buffer.from(
        this.createRollingToken(sessionId, floor, window),
        'hex',
      );
      return timingSafeEqual(provided, expected);
    });
  }

  private createRollingToken(
    sessionId: number,
    floor: number,
    timeWindow: number,
  ): string {
    const secret = process.env.ATTENDANCE_QR_SECRET;
    if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
      throw new Error('ATTENDANCE_QR_SECRET must contain at least 32 bytes');
    }
    return createHmac('sha256', secret)
      .update(`${sessionId}:${floor}:${timeWindow}`)
      .digest()
      .subarray(0, BLE_TOKEN_BYTES)
      .toString('hex');
  }
}

export function parseRoomFloor(value: string | null): number | null {
  if (!value) return null;
  const normalized = value.trim();
  const match =
    /^(-?\d+)$/.exec(normalized) ??
    /^floor\s*(-?\d+)$/i.exec(normalized) ??
    /^tầng\s*(-?\d+)$/i.exec(normalized);
  if (!match) return null;
  const floor = Number(match[1]);
  return Number.isInteger(floor) && floor >= -5 && floor <= 120
    ? floor
    : null;
}

function sessionShortIdHex(sessionId: number): string {
  return (sessionId >>> 0).toString(16).padStart(8, '0').slice(-8);
}

function signedFloorHex(floor: number): string {
  return (floor & 0xff).toString(16).padStart(2, '0');
}

function formatUuid(hex: string): string {
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
