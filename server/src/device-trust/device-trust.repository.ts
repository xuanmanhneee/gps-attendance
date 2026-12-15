import type {
  Device,
  DeviceListResponse,
  DeviceTrustStatus,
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

export interface IDeviceTrustRepository {
  register(
    userId: number,
    device: Device,
    key: VerifiedKey,
  ): Promise<{ id: number; trustStatus: DeviceTrustStatus } | null>;
  mine(
    userId: number,
  ): Promise<
    Pick<
      RegisteredDeviceItem,
      'id' | 'deviceId' | 'fingerprint' | 'trustStatus'
    >[]
  >;
  list(query: ListDevicesDto): Promise<DeviceListResponse>;
  change(
    id: number,
    actorId: number,
    change: DeviceChange,
  ): Promise<RegisteredDeviceItem | null | 'invalid'>;
}
