// api-error-code.ts — gom tất cả lại
import { CommonErrorCode } from './common.codes';
import { AuthErrorCode } from './auth.codes';
import { AttendanceSessionErrorCode } from './attendance-session.codes';
import { UnitErrorCode } from './units.codes';
import { AttendanceReviewErrorCode } from './attendance-review.codes';
import type { DeviceTrustErrorCode } from '../error_codes/device-trust-error.codes';

export type ApiErrorCode =
  | DeviceTrustErrorCode
  | CommonErrorCode
  | AuthErrorCode
  | AttendanceSessionErrorCode
  | AttendanceReviewErrorCode
  | UnitErrorCode;
