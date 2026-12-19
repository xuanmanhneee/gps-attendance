import type { IntegrationErrorCode } from '../error_codes/integration-error.codes';
// api-error-code.ts — gom tất cả lại
import { CommonErrorCode } from './common.codes';
import { AuthErrorCode } from './auth.codes';
import { AttendanceSessionErrorCode } from './attendance-session.codes';
import { UnitErrorCode } from './units.codes';
import { AttendanceReviewErrorCode } from './attendance-review.codes';
import type { DeviceTrustErrorCode } from '../error_codes/device-trust-error.codes';
import type { PermissionErrorCode } from '../error_codes/permission-error.codes';

import type {RiskErrorCode} from '../error_codes/risk-error.codes';
import type {AttendanceAnalyticsErrorCode} from '../error_codes/attendance-analytics-error.codes';
export type ApiErrorCode =
  | IntegrationErrorCode
  | PermissionErrorCode
  | AttendanceAnalyticsErrorCode
  | RiskErrorCode
  | DeviceTrustErrorCode
  | CommonErrorCode
  | AuthErrorCode
  | AttendanceSessionErrorCode
  | AttendanceReviewErrorCode
  | UnitErrorCode;
