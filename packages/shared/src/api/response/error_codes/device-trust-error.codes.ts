export const DeviceTrustErrorCode = {
  DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT:
    'DEVICE_TRUST_DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT',
  ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN:
    'DEVICE_TRUST_ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN',
} as const;

export type DeviceTrustErrorCode =
  (typeof DeviceTrustErrorCode)[keyof typeof DeviceTrustErrorCode];
