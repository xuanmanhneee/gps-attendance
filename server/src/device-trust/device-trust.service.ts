import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditAction,
  DeviceTrustErrorCode,
  type Device,
} from '@gps-attendance/shared';
import { DEVICE_TRUST_REPOSITORY } from './device-trust.repository.token';
import { RecordsService } from '../records/records.service';
import type {
  DeviceChange,
  VerifiedKey,
  DeviceReview,
  IDeviceTrustRepository,
} from './device-trust.repository';
import type {
  ListDevicesDto,
  ReplaceDeviceDto,
  UpdateDeviceTrustDto,
} from './dto/device-trust.dto';

@Injectable()
export class DeviceTrustService {
  constructor(
    @Inject(DEVICE_TRUST_REPOSITORY)
    private readonly repository: IDeviceTrustRepository,
    private readonly records: RecordsService,
  ) {}

  register(userId: number, device: Device, key: VerifiedKey) {
    return this.repository.register(userId, device, key);
  }

  async warnSharedLogin(userId: number, fingerprint: string) {
    const sessions = await this.records.bufferedSessionIds(userId);
    if (!sessions.length) return false;
    const linked = new Map<number, number[]>();
    for (const ownerId of await this.repository.linkedUsers(
      userId,
      fingerprint,
    )) {
      const roster = new Set(await this.records.bufferedSessionIds(ownerId));
      const common = sessions.filter((id) => roster.has(id));
      if (common.length) linked.set(ownerId, common);
    }
    return this.repository.warnSharedLogin(
      userId,
      fingerprint,
      sessions,
      linked,
    );
  }

  mine(userId: number) {
    return this.repository.mine(userId);
  }

  trustFromReview(id: number, actorId: number, review: DeviceReview) {
    return this.change(id, actorId, {
      action: AuditAction.DEVICE_TRUST_UPDATED,
      data: { trustStatus: 'TRUSTED' },
      review,
    });
  }

  listDevices(query: ListDevicesDto) {
    return this.repository.list(query);
  }

  updateTrust(id: number, actorId: number, data: UpdateDeviceTrustDto) {
    return this.change(id, actorId, {
      action: AuditAction.DEVICE_TRUST_UPDATED,
      data,
    });
  }

  replaceDevice(id: number, actorId: number, data: ReplaceDeviceDto) {
    return this.change(id, actorId, {
      action: AuditAction.DEVICE_REPLACED,
      data,
    });
  }

  async resetDevice(id: number, actorId: number, note?: string) {
    const device = await this.change(id, actorId, {
      action: AuditAction.DEVICE_RESET,
      data: { note },
    });
    return { id, userCode: device.userCode, userFullname: device.userFullname };
  }

  private async change(id: number, actorId: number, change: DeviceChange) {
    const result = await this.repository.change(id, actorId, change);
    if (result === 'invalid') {
      throw new ConflictException({
        code: DeviceTrustErrorCode.INVALID_CHANGE,
        message: 'Thiết bị chưa đăng ký khóa hoặc đã thay đổi trạng thái',
      });
    }
    if (!result) {
      throw new NotFoundException({
        code: DeviceTrustErrorCode.NOT_FOUND,
        message: 'Không tìm thấy thiết bị đã đăng ký',
      });
    }
    return result;
  }
}
