import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AuditAction,
  DeviceTrustErrorCode,
  type Device,
} from '@gps-attendance/shared';
import { Interval } from '@nestjs/schedule';
import { RedisService } from '../redis/redis.service';
import type { RosterDevice } from './device-trust.repository';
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

const seenKey = 'attendance:device-last-seen';

@Injectable()
export class DeviceTrustService {
  constructor(
    @Inject(DEVICE_TRUST_REPOSITORY)
    private readonly repository: IDeviceTrustRepository,
    private readonly records: RecordsService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  // shortcut: chỉ dùng với một tiến trình ghi quyền, cần đồng bộ thu hồi trước khi chạy nhiều replica.
  private readonly cache = new Map<number, Map<number, RosterDevice>>();
  private revision = 0;
  private writing = 0;

  async preload(sessionId: number, userIds: number[]) {
    if (
      process.env.ATTENDANCE_DEVICE_CACHE !== 'single-process' ||
      this.writing ||
      !userIds.length
    )
      return;
    const revision = this.revision;
    const rows = await this.repository.trustedDevices(userIds);
    if (revision !== this.revision) return;
    this.cache.set(sessionId, new Map(rows.map((row) => [row.userId, row])));
  }

  release(sessionId: number) {
    this.revision++;
    this.cache.delete(sessionId);
  }

  // 1.000 thiết bị mỗi 5 giây để hàng đợi theo kịp tải 100 lượt/giây.
  @Interval(5_000)
  async flushSeen() {
    if (!this.redis) return;
    const batch = await this.redis.eval(
      "return redis.call('ZRANGE',KEYS[1],0,999,'WITHSCORES')",
      [seenKey],
      [],
    );
    if (!Array.isArray(batch) || !batch.length) return;
    const rows: { id: number; fingerprint: string; seen: number }[] = [];
    for (let i = 0; i < batch.length; i += 2) {
      const [id, fingerprint] = String(batch[i]).split(':');
      rows.push({ id: Number(id), fingerprint, seen: Number(batch[i + 1]) });
    }
    await this.repository.recordSeen(rows);
    await this.redis.eval(
      `
      for i=1,#ARGV,2 do
        if redis.call('ZSCORE',KEYS[1],ARGV[i])==ARGV[i+1] then redis.call('ZREM',KEYS[1],ARGV[i]) end
      end
      return 1
    `,
      [seenKey],
      batch.map(String),
    );
  }

  async register(
    userId: number,
    device: Device,
    key: VerifiedKey,
    sessionId?: number,
  ) {
    const row = sessionId ? this.cache.get(sessionId)?.get(userId) : undefined;
    if (
      row &&
      this.redis &&
      row.deviceId === device.deviceId &&
      row.fingerprint === key.fingerprint &&
      row.publicKey === key.publicKey
    ) {
      const revision = this.revision;
      try {
        await this.redis.eval(
          "return redis.call('ZADD',KEYS[1],'GT',ARGV[1],ARGV[2])",
          [seenKey],
          [String(Date.now()), `${row.id}:${row.fingerprint}`],
        );
        if (this.revision === revision)
          return { id: row.id, trustStatus: 'TRUSTED' as const };
      } catch {
        // PostgreSQL kiểm tra lại liên kết và ghi thời điểm ngay.
      }
    }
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
    this.writing++;
    this.revision++;
    this.cache.clear();
    let result;
    try {
      result = await this.repository.change(id, actorId, change);
    } finally {
      this.writing--;
    }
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
