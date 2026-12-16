import type {
  Device,
  DeviceRequest,
  DeviceListResponse,
  DeviceTrustStatus,
  MyDevice,
  RegisteredDeviceItem,
} from '@gps-attendance/shared';
import type {
  ListDevicesDto,
  ReplaceDeviceDto,
  UpdateDeviceTrustDto,
} from './dto/device-trust.dto';

export interface VerifiedKey {
  fingerprint: string;
  publicKey: string;
}

export interface DeviceReview {
  userId: number;
  sessionId: number;
  fingerprint: string;
  reviewId: string;
}

export type DeviceChange = (
  | { action: 'DEVICE_TRUST_UPDATED'; data: UpdateDeviceTrustDto }
  | { action: 'DEVICE_REPLACED'; data: ReplaceDeviceDto }
  | { action: 'DEVICE_RESET'; data: { note?: string } }
) & { review?: DeviceReview };

export interface RosterDevice {
  id: number;
  userId: number;
  deviceId: string;
  fingerprint: string | null;
  publicKey: string | null;
}
export interface IDeviceTrustRepository {
  recordSuccess(id: number, sessionId: number): Promise<void>;
  requests(
    userId?: number,
  ): Promise<Omit<DeviceRequest, 'fastCheckInSuspended'>[]>;
  submit(
    userId: number,
    key: VerifiedKey,
    device: Device,
    reason: string,
    previousId?: number,
  ): Promise<boolean>;
  decide(
    id: number,
    actorId: number,
    status: 'APPROVED' | 'REJECTED' | 'CANCELLED',
    note?: string,
  ): Promise<boolean>;
  trustedDevices(userIds: number[]): Promise<RosterDevice[]>;
  recordSeen(
    rows: { id: number; fingerprint: string; seen: number }[],
  ): Promise<void>;
  register(
    userId: number,
    device: Device,
    key: VerifiedKey,
  ): Promise<{
    id: number | null;
    ownedByOther?: boolean;
    trustStatus: DeviceTrustStatus;
    approved: boolean;
    eligible?: boolean;
  } | null>;
  mine(userId: number): Promise<MyDevice[]>;
  list(query: ListDevicesDto): Promise<DeviceListResponse>;
  change(
    id: number,
    actorId: number,
    change: DeviceChange,
  ): Promise<RegisteredDeviceItem | null | 'invalid'>;
}
