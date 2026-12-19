import {
  Location,
  Device,
  AttendanceValidationStatus,
  AttendanceValidationReason,
} from '@gps-attendance/shared';

import type { IntegrityVerdict } from '../integrity/integrity-verifier';

import { AttendanceSession } from '../sessions/session.model';

// -----------------------------------------------------------------------------
// Common
// -----------------------------------------------------------------------------

export type Coefficient = number;

// -----------------------------------------------------------------------------
// Validation input
// -----------------------------------------------------------------------------

export interface CheckInValidationInput {
  qrVerified?: boolean;
  // Server-resolved data
  session: AttendanceSession;
  userId: number;
  checkedInAt: Date;

  // Client payload
  location: Location;
  device: Device;

  // Tín hiệu server đã thu thập trước (cần I/O nên không tính trong validate)
  signals: CheckInValidationSignals;
}

export interface CheckInValidationSignals {
  cleanDevice?: boolean;
  integrity: IntegrityVerdict;
  /** Thiết bị từng được tài khoản khác dùng để điểm danh. */
  deviceShared: boolean;
  trustStatus: 'UNVERIFIED' | 'TRUSTED';
}

// -----------------------------------------------------------------------------
// Check results
// -----------------------------------------------------------------------------

export interface AccuracyCheckResult {
  isSuspicious: boolean;
}

export interface MockLocationCheckResult {
  coefficient: Coefficient;
}

export interface LocationCheckResult {
  coefficient: Coefficient;
  distance: number;
}

export interface LocationTimestampCheckResult {
  isValid: boolean;
  ageMs: number;
}

// -----------------------------------------------------------------------------
// Validation result
// -----------------------------------------------------------------------------

export interface CheckInValidationValid {
  status: 'VALID';
}

export interface CheckInValidationReview {
  gpsCandidate?: true;
  status: 'REVIEW';
  reasons: [AttendanceValidationReason, ...AttendanceValidationReason[]]; // ít nhất 1 phần tử
}

export interface CheckInValidationRejected {
  status: 'REJECTED';
  reasons: [AttendanceValidationReason, ...AttendanceValidationReason[]];
}

export type CheckInValidationResult =
  | CheckInValidationValid
  | CheckInValidationReview
  | CheckInValidationRejected;
