import {
  Location,
  Device,
  AttendanceValidationStatus,
  AttendanceValidationReason,
} from '@gps-attendance/shared';

import type { IntegrityVerdict } from '../integrity/integrity-verifier';

import { AttendanceSession } from '../sessions/attendance-session.model';

// -----------------------------------------------------------------------------
// Common
// -----------------------------------------------------------------------------

export type Coefficient = number;

// -----------------------------------------------------------------------------
// Validation input
// -----------------------------------------------------------------------------

export interface AttendanceValidationInput {
  qrVerified?: boolean;
  // Server-resolved data
  session: AttendanceSession;
  userId: number;
  checkedInAt: Date;

  // Client payload
  location: Location;
  device: Device;

  // Tín hiệu server đã thu thập trước (cần I/O nên không tính trong validate)
  signals: AttendanceValidationSignals;
}

export interface AttendanceValidationSignals {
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

export interface AttendanceValidationValid {
  status: 'VALID';
}

export interface AttendanceValidationReview {
  gpsCandidate?: true;
  status: 'REVIEW';
  reasons: [AttendanceValidationReason, ...AttendanceValidationReason[]]; // ít nhất 1 phần tử
}

export interface AttendanceValidationRejected {
  status: 'REJECTED';
  reasons: [AttendanceValidationReason, ...AttendanceValidationReason[]];
}

export type AttendanceValidationResult =
  | AttendanceValidationValid
  | AttendanceValidationReview
  | AttendanceValidationRejected;
