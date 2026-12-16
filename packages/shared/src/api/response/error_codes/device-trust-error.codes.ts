export const DeviceTrustErrorCode = {
  REQUEST_CONFLICT: 'DEVICE_TRUST_REQUEST_CONFLICT',
  INVALID_PROOF: 'DEVICE_TRUST_INVALID_PROOF',
  INVALID_CHANGE: 'DEVICE_TRUST_INVALID_CHANGE',
  NOT_FOUND: 'DEVICE_TRUST_NOT_FOUND',
} as const;

export type DeviceTrustErrorCode =
  (typeof DeviceTrustErrorCode)[keyof typeof DeviceTrustErrorCode];
