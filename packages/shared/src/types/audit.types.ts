export const AuditEntityType = {
  RISK_FLAG: 'RiskFlag',
  AUTH: 'Auth',
  ATTENDANCE_SESSION: 'AttendanceSession',
  REGISTERED_DEVICE: 'RegisteredDevice',
  ATTENDANCE_RECORD: 'AttendanceRecord',
} as const;

export const AuditAction = {
  RISK_UPDATED: 'RISK_UPDATED',
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILED: 'LOGIN_FAILED',
  LOGOUT: 'LOGOUT',
  DEVICE_REQUEST_SUBMITTED: 'DEVICE_REQUEST_SUBMITTED',
  DEVICE_REQUEST_APPROVED: 'DEVICE_REQUEST_APPROVED',
  DEVICE_REQUEST_REJECTED: 'DEVICE_REQUEST_REJECTED',
  DEVICE_REQUEST_CANCELLED: 'DEVICE_REQUEST_CANCELLED',
  DEVICE_REGISTERED: 'DEVICE_REGISTERED',
  DEVICE_FIRST_USE_TRUSTED: 'DEVICE_FIRST_USE_TRUSTED',
  DEVICE_SHARED: 'DEVICE_SHARED',
  CHECK_IN_VALID: 'CHECK_IN_VALID',
  CHECK_IN_ACTION_REQUIRED: 'CHECK_IN_ACTION_REQUIRED',
  CHECK_IN_REVIEW: 'CHECK_IN_REVIEW',
  CHECK_IN_REJECTED: 'CHECK_IN_REJECTED',
  DEVICE_TRUST_UPDATED: 'DEVICE_TRUST_UPDATED',
  DEVICE_REPLACED: 'DEVICE_REPLACED',
  DEVICE_RESET: 'DEVICE_RESET',
  RECORD_CORRECTED: 'RECORD_CORRECTED',
  REVIEW_RESOLVED: 'REVIEW_RESOLVED',
} as const;

export type AuditEntityType =
  (typeof AuditEntityType)[keyof typeof AuditEntityType];
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export interface ActivityItem {
  id: string;
  createdAt: string;
  action: AuditAction;
  actor: string | null;
  entityId: string;
  entityType: string;
  reason: string | null;
  device: string | null;
  integrity: string | null;
  play: {
    app?: string;
    device?: string[];
    license?: string;
    certMatch?: boolean;
    packageMatch?: boolean;
    challengeMatch?: boolean;
    error?: string;
    status?: number;
  } | null;
}

export interface ActivityPage {
  items: ActivityItem[];
  hasMore: boolean;
}
