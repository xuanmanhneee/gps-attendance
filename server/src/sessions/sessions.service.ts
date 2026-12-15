import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AttendanceSessionErrorCode,
  SessionStatus,
  UserFilterCriteria,
  isValidUserFilterCriteria,
} from '@gps-attendance/shared';

import { IJobScheduler } from '#job-scheduler/job-scheduler.interface';
import { JOB_SCHEDULER } from '#job-scheduler/job-scheduler.token';
import { RedisService } from '#redis/redis.service';

import { RecordsService } from '#records/records.service';
import { ILogger } from '#common/logging/logger.interface';
import { ILoggerFactory } from '#common/logging/logger.factory';
import { LOGGER_FACTORY } from '#common/logging/logger.token';
import { UserFilterService } from '../users/user-filter.service';

import { AttendanceSession } from './attendance-session.model';
import { IAttendanceSessionRepository } from './attendance-session.repository';
import { ATTENDANCE_SESSION_REPOSITORY } from './attendance-session.token';
import { CreateAttendanceSessionDto } from './dto/create-attendance-session.dto';
import { UpdateAttendanceSessionDto } from './dto/update-attendance-session.dto';
import {
  criteriaKeyFor,
  rosterInitializedKeyFor,
  sessionCacheKeyFor,
} from './attendance-session-keys';
import { REVIEW_RESOLUTION_WINDOW_MS } from '../reviews/attendance-review.constants';
import { ReviewsService } from '../reviews/reviews.service';

const ROSTER_INIT_BUFFER_MS = 5 * 60 * 1000;

// Trong lúc ghi theo lô, cờ giữ danh sách ID đã chốt. Hai lần resolve
// đồng thời phải cùng dùng danh sách được lưu đầu tiên, kể cả sau retry.
const LOCK_ROSTER_SCRIPT = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return nil end
  local saved = redis.call('GET', KEYS[2])
  if saved and saved ~= 'initializing' then return saved end
  redis.call('SET', KEYS[2], ARGV[2])
  return ARGV[2]
`;

const COMPLETE_ROSTER_SCRIPT = `
  if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
  redis.call('SET', KEYS[2], '1')
  return redis.call('DEL', KEYS[1])
`;

const UPDATE_CRITERIA_SCRIPT = `
  if redis.call('EXISTS', KEYS[2]) == 1 or redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
  redis.call('SET', KEYS[1], ARGV[1])
  return 1
`;

// Session được đọc ở mọi request check-in. Cache trong Redis để cú check-in
// đồng loạt không dồn hết vào PostgreSQL. Mọi thao tác ghi session đều ghi đè
// cache (write-through), TTL chỉ là lưới an toàn nếu ghi cache thất bại.
const SESSION_CACHE_TTL_SECONDS = 60 * 60;

/** true nếu đã tới (hoặc qua) thời điểm khởi tạo roster */
const isRosterInitDue = (session: AttendanceSession): boolean =>
  Date.now() >= session.openAt.getTime() - ROSTER_INIT_BUFFER_MS;

const isOwner = (session: AttendanceSession, userId: number): boolean =>
  session.createdBy === userId;

const notOwnerError = () =>
  new ForbiddenException({
    code: AttendanceSessionErrorCode.FORBIDDEN,
    message: 'Chỉ giảng viên tạo session này mới được thao tác',
  });

const criteriaLockedError = () =>
  new ConflictException({
    code: AttendanceSessionErrorCode.CRITERIA_LOCKED,
    message: 'Roster đã khởi tạo, không thể sửa criteria.',
  });

@Injectable()
export class SessionsService {
  private readonly logger: ILogger;

  constructor(
    @Inject(ATTENDANCE_SESSION_REPOSITORY)
    private readonly attendanceSessionRepository: IAttendanceSessionRepository,
    private readonly userFilterService: UserFilterService,
    private readonly recordsService: RecordsService,
    private readonly reviewsService: ReviewsService,
    private readonly redisService: RedisService,

    @Inject(JOB_SCHEDULER)
    private readonly jobScheduler: IJobScheduler,

    @Inject(LOGGER_FACTORY)
    loggerFactory: ILoggerFactory,
  ) {
    this.logger = loggerFactory.create(SessionsService.name);
  }

  onModuleInit() {
    this.jobScheduler.onJob<{ sessionId: number }>(
      'attendance:init-roster',
      async (payload) => this.initializeRoster(payload.sessionId),
    );
    this.jobScheduler.onJob<{ sessionId: number }>(
      'attendance:flush',
      ({ sessionId }) => this.flushIfDue(sessionId),
    );
  }

  async create(
    dto: CreateAttendanceSessionDto,
    createdBy: number,
  ): Promise<AttendanceSession> {
    // 1. Giá trị dẫn xuất
    const openAt = new Date(dto.openAt);
    const closeAt = new Date(dto.closeAt);
    const initAt = new Date(openAt.getTime() - ROSTER_INIT_BUFFER_MS);

    // 2. Guards (rẻ trước, tốn I/O sau)
    if (openAt >= closeAt || closeAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Khoảng thời gian không hợp lệ.',
      });
    }
    if (!isValidUserFilterCriteria(dto.participantCriteria)) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_CRITERIA,
        message: 'participantCriteria không hợp lệ',
      });
    }
    await this.userFilterService.assertTagsOwnedBy(
      dto.participantCriteria,
      createdBy,
    );

    // 3. Ghi
    const session = await this.attendanceSessionRepository.create({
      title: dto.title,
      latitude: dto.latitude,
      longitude: dto.longitude,
      radius: dto.radius,
      openAt,
      closeAt,
      createdBy,
    });
    // Phải có đủ dữ liệu phục hồi trước khi ghi lô roster đầu tiên.
    try {
      await this.redisService.set(
        criteriaKeyFor(session.id),
        JSON.stringify(dto.participantCriteria),
      );
      await this.schedule(
        'flush',
        session.id,
        new Date(session.closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS),
      );
      await this.schedule('init-roster', session.id, initAt);
    } catch (error) {
      await this.cancelAndCleanup(session.id);
      throw error;
    }
    await this.cacheSession(session);
    if (isRosterInitDue(session)) {
      await this.initializeNow(session.id);
    }

    return this.withComputedStatus(session);
  }

  async update(
    sessionId: number,
    dto: UpdateAttendanceSessionDto,
    userId: number,
  ): Promise<AttendanceSession> {
    // 1. Load + giá trị dẫn xuất
    const session = await this.findById(sessionId);

    const openAt = dto.openAt ? new Date(dto.openAt) : session.openAt;
    const closeAt = dto.closeAt ? new Date(dto.closeAt) : session.closeAt;
    const isEnded =
      session.status === 'closed' || session.status === 'cancelled';
    const isOpen = session.status === 'open';
    const touchesLockedField = Object.entries(dto).some(
      ([key, value]) => key !== 'closeAt' && value !== undefined,
    );
    const initAt = openAt.getTime() - ROSTER_INIT_BUFFER_MS;

    // 2. Guards (rẻ trước, tốn I/O sau)
    if (!isOwner(session, userId)) throw notOwnerError();
    if (isEnded) {
      throw new ConflictException({
        code: AttendanceSessionErrorCode.UPDATE_INVALID_STATUS,
        message: `Không thể sửa session đang ở trạng thái "${session.status}"`,
      });
    }
    if (isOpen && touchesLockedField) {
      throw new ConflictException({
        code: AttendanceSessionErrorCode.UPDATE_FIELD_LOCKED,
        message: 'Session đang mở chỉ được sửa thời gian đóng.',
      });
    }
    const rosterLocked =
      isRosterInitDue(session) ||
      (Boolean(dto.participantCriteria || dto.openAt) &&
        (await this.redisService.get(rosterInitializedKeyFor(sessionId))) !==
          null);
    if (dto.participantCriteria && rosterLocked) throw criteriaLockedError();
    if (
      dto.participantCriteria &&
      !isValidUserFilterCriteria(dto.participantCriteria)
    ) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_CRITERIA,
        message: 'participantCriteria không hợp lệ',
      });
    }
    if (openAt >= closeAt || closeAt <= new Date()) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Khoảng thời gian không hợp lệ.',
      });
    }
    if (dto.participantCriteria) {
      await this.userFilterService.assertTagsOwnedBy(
        dto.participantCriteria,
        userId,
      );
    }

    // 3. Ghi
    // Nếu init vừa chốt roster, lỗi từ Lua phải rollback cả PATCH.
    const updated = await this.attendanceSessionRepository.update(
      sessionId,
      {
        title: dto.title,
        latitude: dto.latitude,
        longitude: dto.longitude,
        radius: dto.radius,
        openAt,
        closeAt,
      },
      dto.participantCriteria
        ? async () => {
            const saved = await this.redisService.eval(
              UPDATE_CRITERIA_SCRIPT,
              [criteriaKeyFor(sessionId), rosterInitializedKeyFor(sessionId)],
              [JSON.stringify(dto.participantCriteria)],
            );
            if (!saved) throw criteriaLockedError();
          }
        : undefined,
    );
    await this.cacheSession(updated);

    if (dto.closeAt) {
      const reviewExpiresAt = new Date(
        closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS,
      );
      await Promise.all([
        this.schedule('flush', sessionId, reviewExpiresAt),
        this.reviewsService.updateSessionExpiry(
          sessionId,
          reviewExpiresAt,
        ),
      ]);
    }
    if (dto.openAt && !rosterLocked) {
      await this.schedule('init-roster', sessionId, new Date(initAt));
      if (initAt <= Date.now()) await this.initializeNow(sessionId);
    }

    return this.withComputedStatus(updated);
  }

  async cancel(sessionId: number, userId: number): Promise<AttendanceSession> {
    // 1. Load + giá trị dẫn xuất
    const session = await this.findById(sessionId);
    const isEnded =
      session.status === 'closed' || session.status === 'cancelled';

    // 2. Guards
    if (!isOwner(session, userId)) throw notOwnerError();
    if (isEnded) {
      if (session.status === 'cancelled')
        await this.cleanupCancelled(sessionId);
      throw new ConflictException({
        code: AttendanceSessionErrorCode.CANCEL_INVALID_STATUS,
        message: `Không thể huỷ session ${sessionId} vì đang ở trạng thái "${session.status}"`,
      });
    }

    return this.cancelAndCleanup(sessionId);
  }

  private async cancelAndCleanup(
    sessionId: number,
  ): Promise<AttendanceSession> {
    const cancelled = await this.attendanceSessionRepository.update(sessionId, {
      status: 'cancelled',
    });
    await this.cacheSession(cancelled);
    try {
      await this.cleanupCancelled(sessionId);
    } catch (error) {
      // Nếu Redis mất kết nối, lịch flush cũ vẫn còn để dọn khi phục hồi.
      await this.schedule('flush', sessionId, new Date());
      throw error;
    }
    return cancelled;
  }

  private async cleanupCancelled(
    sessionId: number,
    runningJob?: 'init-roster' | 'flush',
  ): Promise<void> {
    // Ngắt các lô init đang chạy trước khi xóa buffer, kể cả khi chưa mở.
    await this.redisService.del(criteriaKeyFor(sessionId));
    await Promise.all([
      this.recordsService.clearSessionBuffer(sessionId),
      this.reviewsService.clearSession(sessionId),
    ]);
    // Chỉ gỡ lịch sau khi dọn xong. Scheduler tự ACK job đang chạy.
    if (runningJob !== 'init-roster')
      await this.jobScheduler.cancel(`init-roster:${sessionId}`);
    if (runningJob !== 'flush')
      await this.jobScheduler.cancel(`flush:${sessionId}`);
  }

  private async flushIfDue(sessionId: number): Promise<void> {
    // Job có thể đã được claim trước khi hủy hoặc đổi lịch. Bỏ qua cache.
    const session = await this.attendanceSessionRepository.findById(sessionId);
    if (!session || session.status === 'cancelled') {
      await this.cleanupCancelled(sessionId, 'flush');
      return;
    }
    const flushAt = new Date(
      session.closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS,
    );
    if (Date.now() < flushAt.getTime()) {
      await this.schedule('flush', sessionId, flushAt);
      return;
    }
    const result = await this.recordsService.flushSessionToDb(sessionId);
    if (result === 'cancelled') return this.cleanupCancelled(sessionId, 'flush');

    const finalized = await this.attendanceSessionRepository.update(sessionId, {
      finalizedAt: new Date(),
    });
    await this.cacheSession(finalized);
  }

  // null = roster đã khởi tạo hoặc session đã huỷ, không còn criteria
  async getCriteria(
    sessionId: number,
    userId: number,
  ): Promise<UserFilterCriteria | null> {
    const session = await this.findById(sessionId);

    if (!isOwner(session, userId)) throw notOwnerError();

    return this.getPendingCriteria(sessionId);
  }

  // Criteria chỉ tồn tại trước khi roster được khởi tạo xong.
  async getPendingCriteria(
    sessionId: number,
  ): Promise<UserFilterCriteria | null> {
    if (
      (await this.redisService.get(rosterInitializedKeyFor(sessionId))) === '1'
    ) {
      return null;
    }
    const raw = await this.redisService.get(criteriaKeyFor(sessionId));
    return raw ? (JSON.parse(raw) as UserFilterCriteria) : null;
  }

  async findAll(): Promise<AttendanceSession[]> {
    const sessions = await this.attendanceSessionRepository.findAll();

    return sessions.map((session) => this.withComputedStatus(session));
  }

  async findById(id: number): Promise<AttendanceSession> {
    const cached = await this.getCachedSession(id);
    if (cached) return this.withComputedStatus(cached);

    const session = await this.attendanceSessionRepository.findById(id);

    if (!session) {
      throw new NotFoundException({
        code: AttendanceSessionErrorCode.NOT_FOUND,
        message: `Không tìm thấy session id=${id}`,
      });
    }

    // NX: nếu một thao tác ghi vừa cập nhật cache trong lúc đang đọc DB thì
    // không ghi đè bằng bản cũ hơn.
    await this.trySetCache(session, true);

    return this.withComputedStatus(session);
  }

  async findByIds(ids: number[]): Promise<AttendanceSession[]> {
    const sessions = await this.attendanceSessionRepository.findByIds(ids);
    return sessions.map((session) => this.withComputedStatus(session));
  }

  async findByUser(userId: number): Promise<AttendanceSession[]> {
    const records = await this.recordsService.findByUser(userId);
    const sessionIds = records.map((r) => r.sessionId);

    if (sessionIds.length === 0) return [];

    const sessions =
      await this.attendanceSessionRepository.findByIds(sessionIds);

    return sessions.map((session) => this.withComputedStatus(session));
  }

  async findByCreator(createdBy: number): Promise<AttendanceSession[]> {
    const sessions =
      await this.attendanceSessionRepository.findByCreator(createdBy);

    return sessions.map((session) => this.withComputedStatus(session));
  }

  private async schedule(
    name: 'init-roster' | 'flush',
    sessionId: number,
    at: Date,
  ) {
    // Scheduler thay thế nguyên tử theo id, không cần hủy lịch cũ trước.
    await this.jobScheduler.schedule(
      `attendance:${name}`,
      at,
      { sessionId },
      `${name}:${sessionId}`,
    );
  }

  private async initializeNow(sessionId: number): Promise<void> {
    await this.initializeRoster(sessionId);
    if (
      (await this.redisService.get(rosterInitializedKeyFor(sessionId))) !== '1'
    ) {
      throw new Error(`Init roster session ${sessionId}: chưa hoàn tất`);
    }
    await this.jobScheduler.cancel(`init-roster:${sessionId}`);
  }

  private async initializeRoster(sessionId: number): Promise<void> {
    const session = await this.attendanceSessionRepository.findById(sessionId);
    if (!session || session.status === 'cancelled') {
      await this.cleanupCancelled(sessionId, 'init-roster');
      return;
    }
    const rawCriteria = await this.redisService.get(criteriaKeyFor(sessionId));
    const state = await this.redisService.get(
      rosterInitializedKeyFor(sessionId),
    );
    if (state === '1') {
      if (rawCriteria) await this.redisService.del(criteriaKeyFor(sessionId));
      await this.scheduleFlushIfClosed(sessionId);
      return;
    }

    if (!rawCriteria) {
      throw new Error(
        `Init roster session ${sessionId}: không tìm thấy criteria trong Redis`,
      );
    }

    const criteria: unknown = JSON.parse(rawCriteria);

    if (!isValidUserFilterCriteria(criteria)) {
      throw new Error(
        `Init roster session ${sessionId}: criteria trong Redis không hợp lệ`,
      );
    }

    const keys = [
      criteriaKeyFor(sessionId),
      rosterInitializedKeyFor(sessionId),
    ];
    const snapshot =
      state && state !== 'initializing'
        ? state
        : await this.redisService.eval(LOCK_ROSTER_SCRIPT, keys, [
            rawCriteria,
            JSON.stringify(
              await this.userFilterService.resolveUserIds(criteria),
            ),
          ]);
    if (typeof snapshot !== 'string') {
      if (!(await this.redisService.get(criteriaKeyFor(sessionId)))) return;
      throw new Error(`Init roster session ${sessionId}: criteria đã thay đổi`);
    }
    const userIds: unknown = JSON.parse(snapshot);
    if (
      !Array.isArray(userIds) ||
      !userIds.every((id: unknown): id is number => Number.isSafeInteger(id))
    ) {
      throw new Error(
        `Init roster session ${sessionId}: danh sách ID không hợp lệ`,
      );
    }
    await this.recordsService.initializeForSession(
      sessionId,
      userIds,
    );
    if (await this.redisService.eval(COMPLETE_ROSTER_SCRIPT, keys, [])) {
      await this.scheduleFlushIfClosed(sessionId);
    }
  }

  private async scheduleFlushIfClosed(sessionId: number): Promise<void> {
    const session = await this.findById(sessionId);
    if (session.status === 'closed') {
      const flushAt = new Date(
        Math.max(
          Date.now(),
          session.closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS,
        ),
      );
      await this.schedule('flush', sessionId, flushAt);
    }
  }

  private async cacheSession(session: AttendanceSession): Promise<void> {
    if (await this.trySetCache(session, false)) return;

    // Không ghi được bản mới thì xoá bản cũ để lần đọc sau lấy lại từ DB.
    try {
      await this.redisService.del(sessionCacheKeyFor(session.id));
    } catch (error) {
      this.logger.error(
        `Không xoá được cache session ${session.id}; cache có thể cũ tối đa ${SESSION_CACHE_TTL_SECONDS}s`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async trySetCache(
    session: AttendanceSession,
    ifNotExists: boolean,
  ): Promise<boolean> {
    try {
      await this.redisService.set(
        sessionCacheKeyFor(session.id),
        JSON.stringify(session),
        { ttlSec: SESSION_CACHE_TTL_SECONDS, ifNotExists },
      );
      return true;
    } catch (error) {
      this.logger.warn(
        `Không ghi được cache session ${session.id}: ${(error as Error).message}`,
      );
      return false;
    }
  }

  // Lỗi Redis hoặc dữ liệu cache hỏng không được làm hỏng request: rơi về DB.
  private async getCachedSession(
    id: number,
  ): Promise<AttendanceSession | null> {
    let raw: string | null;
    try {
      raw = await this.redisService.get(sessionCacheKeyFor(id));
    } catch (error) {
      this.logger.warn(
        `Không đọc được cache session ${id}: ${(error as Error).message}`,
      );
      return null;
    }
    if (!raw) return null;

    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const session: AttendanceSession = {
        ...(parsed as unknown as AttendanceSession),
        openAt: new Date(parsed.openAt as string),
        closeAt: new Date(parsed.closeAt as string),
        createdAt: new Date(parsed.createdAt as string),
        updatedAt: new Date(parsed.updatedAt as string),
        finalizedAt: parsed.finalizedAt
          ? new Date(parsed.finalizedAt as string)
          : null,
      };
      if (
        session.id !== id ||
        Number.isNaN(session.openAt.getTime()) ||
        Number.isNaN(session.closeAt.getTime())
      ) {
        throw new Error('dữ liệu không khớp');
      }
      return session;
    } catch (error) {
      this.logger.warn(
        `Cache session ${id} không hợp lệ, đọc lại từ DB: ${(error as Error).message}`,
      );
      return null;
    }
  }

  private withComputedStatus(session: AttendanceSession): AttendanceSession {
    // 'cancelled' là stored state (sự kiện rời rạc do giảng viên set), phải
    // kiểm tra và giữ nguyên TRƯỚC khi tính theo giờ — nếu không, session đã
    // huỷ nhưng qua closeAt sẽ bị tính đè thành 'closed', mất thông tin huỷ.
    if (session.status === 'cancelled') {
      return session;
    }

    const now = new Date();

    let status: SessionStatus = 'pending';

    if (now >= session.openAt && now <= session.closeAt) {
      status = 'open';
    } else if (now > session.closeAt) {
      status = 'closed';
    }

    return {
      ...session,
      status,
    };
  }
}
