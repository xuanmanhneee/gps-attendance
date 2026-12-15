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

export type DeviceChange =
  | { action: 'DEVICE_TRUST_UPDATED'; data: UpdateDeviceTrustDto }
  | { action: 'DEVICE_REPLACED'; data: ReplaceDeviceDto }
  | { action: 'DEVICE_RESET'; data: { note?: string } };

export interface IDeviceTrustRepository {
  register(userId: number, device: Device): Promise<DeviceTrustStatus>;
  list(query: ListDevicesDto): Promise<DeviceListResponse>;
  change(
    id: number,
    actorId: number,
    change: DeviceChange,
  ): Promise<RegisteredDeviceItem | null>;
}
