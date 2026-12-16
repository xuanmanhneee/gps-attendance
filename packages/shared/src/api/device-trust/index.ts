export * from './proof';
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
  fingerprint: string | null;
  platform: string;
  model: string | null;
  trustStatus: DeviceTrustStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  blockedAt: string | null;
}

export type MyDevice = Pick<
  RegisteredDeviceItem,
  'id' | 'deviceId' | 'fingerprint' | 'trustStatus' | 'model' | 'platform'
> & { successCount: number; approved: boolean; fastCheckInSuspended?: boolean };

export interface DeviceRequest {
  id: number;
  userCode: string;
  userFullname: string;
  target: Pick<MyDevice, 'id' | 'model' | 'fingerprint' | 'platform'>;
  previous: DeviceRequest['target'] | null;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  decisionNote: string | null;
  createdAt: string;
  fastCheckInSuspended: boolean;
}

export interface DeviceRegistrationResponse {
  id: number | null;
  ownedByOther?: boolean;
  approved?: boolean;
  fingerprint: string;
  trustStatus: DeviceTrustStatus;
}

export interface DeviceListResponse {
  items: RegisteredDeviceItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ReplaceDevicePayload {
  newDeviceId: string;
  trustStatus?: DeviceTrustStatus;
  note?: string;
}
