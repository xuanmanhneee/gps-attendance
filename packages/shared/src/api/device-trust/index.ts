export * from '../response/error_codes/device-trust-error.codes';

export const DeviceTrustStatus = {
  UNVERIFIED: 'UNVERIFIED',
  TRUSTED: 'TRUSTED',
  BLOCKED: 'BLOCKED',
} as const;

export type DeviceTrustStatus =
  (typeof DeviceTrustStatus)[keyof typeof DeviceTrustStatus];

export interface RegisteredDeviceItem {
  id: number;
  userId: number;
  userCode: string;
  userFullname: string;
  deviceId: string;
  platform: string;
  model: string | null;
  trustStatus: DeviceTrustStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  blockedAt: string | null;
}

export interface DeviceListResponse {
  items: RegisteredDeviceItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ReplaceDevicePayload {
  newDeviceId?: string;
  newPlatform?: 'android' | 'ios';
  newModel?: string;
  trustStatus?: DeviceTrustStatus;
  note?: string;
}
