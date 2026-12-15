export const DeviceTrustErrorCode = {
  NOT_FOUND: 'DEVICE_TRUST_NOT_FOUND',
} as const;

export type DeviceTrustErrorCode =
  (typeof DeviceTrustErrorCode)[keyof typeof DeviceTrustErrorCode];
