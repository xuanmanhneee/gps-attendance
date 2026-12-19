import { authorize, requireReview } from '../permissions/policy';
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
  type DeviceRequest,
} from '@gps-attendance/shared';
import { suspensionKey } from '../check-in/signals/device-history.service';
import { Interval } from '@nestjs/schedule';
import { RedisService } from '../redis/redis.service';
import type { RosterDevice } from './device-trust.repository';
import { DEVICE_TRUST_REPOSITORY } from './device-trust.repository.token';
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
    authorize(
      sessionId === undefined ? 'device.register' : 'attendance.checkin',
      userId,
    );
    const row =
      sessionId && process.env.ATTENDANCE_DEVICE_CACHE === 'single-process'
        ? this.cache.get(sessionId)?.get(userId)
        : undefined;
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
          return {
            id: row.id,
            trustStatus: 'TRUSTED' as const,
            approved: true,
            eligible: true,
          };
      } catch {
        // PostgreSQL kiểm tra lại liên kết và ghi thời điểm ngay.
      }
    }
    return this.repository.register(userId, device, key);
  }

  recordSuccess(id: number, sessionId: number) {
    return this.repository.recordSuccess(id, sessionId);
  }

  async requests(userId?: number): Promise<DeviceRequest[]> {
    authorize(
      'device.request.read',
      userId,
      userId === undefined ? 'all' : 'own',
    );
    const rows = await this.repository.requests(userId);
    return Promise.all(
      rows.map(async (row) => ({
        ...row,
        fastCheckInSuspended: await this.suspended(row.target.fingerprint),
      })),
    );
  }

  private checkRequest(ok: boolean) {
    if (!ok)
      throw new ConflictException({
        code: DeviceTrustErrorCode.REQUEST_CONFLICT,
        message: 'Yêu cầu đã thay đổi, bị trùng hoặc thiết bị không hợp lệ',
      });
    return { ok: true };
  }

  async submit(
    userId: number,
    key: VerifiedKey,
    device: Device,
    reason: string,
    previousId?: number,
  ) {
    authorize('device.request.create', userId);
    return this.checkRequest(
      await this.withInvalidation(() =>
        this.repository.submit(userId, key, device, reason.trim(), previousId),
      ),
    );
  }

  async decide(
    id: number,
    actorId: number,
    status: 'APPROVED' | 'REJECTED' | 'CANCELLED',
    note?: string,
  ) {
    authorize(
      status === 'CANCELLED'
        ? 'device.request.cancel'
        : 'device.request.decide',
      actorId,
    );
    const work = () =>
      this.repository.decide(id, actorId, status, note?.trim());
    return this.checkRequest(await this.withInvalidation(work));
  }

  private async suspended(fp: string | null) {
    return !!(fp && (await this.redis?.exists(suspensionKey(fp))));
  }

  async mine(userId: number) {
    authorize('device.read', userId, 'own');
    const devices = await this.repository.mine(userId);
    return Promise.all(
      devices.map(async (row) => ({
        ...row,
        fastCheckInSuspended: await this.suspended(row.fingerprint),
      })),
    );
  }

  trustFromReview(id: number, actorId: number, review: DeviceReview) {
    requireReview(review.sessionId, review.userId, actorId, true);
    return this.change(id, actorId, {
      action: AuditAction.DEVICE_TRUST_UPDATED,
      data: { trustStatus: 'TRUSTED' },
      review,
    });
  }

  listDevices(query: ListDevicesDto) {
    authorize('device.read', undefined, 'all');
    return this.repository.list(query);
  }

  updateTrust(id: number, actorId: number, data: UpdateDeviceTrustDto) {
    authorize('device.trust', actorId);
    return this.change(id, actorId, {
      action: AuditAction.DEVICE_TRUST_UPDATED,
      data,
    });
  }

  replaceDevice(id: number, actorId: number, data: ReplaceDeviceDto) {
    authorize('device.replace', actorId);
    return this.change(id, actorId, {
      action: AuditAction.DEVICE_REPLACED,
      data,
    });
  }

  async resetDevice(id: number, actorId: number, note?: string) {
    authorize('device.reset', actorId);
    const device = await this.change(id, actorId, {
      action: AuditAction.DEVICE_RESET,
      data: { note },
    });
    return { id, userCode: device.userCode, userFullname: device.userFullname };
  }

  private async withInvalidation<T>(work: () => Promise<T>) {
    this.writing++;
    this.revision++;
    this.cache.clear();
    try {
      return await work();
    } finally {
      this.writing--;
    }
  }
  private async change(id: number, actorId: number, change: DeviceChange) {
    const result = await this.withInvalidation(() =>
      this.repository.change(id, actorId, change),
    );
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
