export const AuditEntityType = {
  REGISTERED_DEVICE: 'RegisteredDevice',
  ATTENDANCE_RECORD: 'AttendanceRecord',
} as const;

export const AuditAction = {
  DEVICE_TRUST_UPDATED: 'DEVICE_TRUST_UPDATED',
  DEVICE_REPLACED: 'DEVICE_REPLACED',
  DEVICE_RESET: 'DEVICE_RESET',
  REVIEW_RESOLVED: 'REVIEW_RESOLVED',
} as const;

export type AuditEntityType =
  (typeof AuditEntityType)[keyof typeof AuditEntityType];
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];
