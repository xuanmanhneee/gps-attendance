import { requestMetrics } from '../audit-log/request-audit';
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

import { randomUUID } from 'node:crypto';
import type {
  CorrectAttendanceDto,
  MySessionsDto,
} from './dto/attendance-query.dto';
import { issueQr } from './dynamic-qr.service';
import { Interval } from '@nestjs/schedule';
import type { IJobScheduler } from '#job-scheduler/job-scheduler.interface';
import { JOB_SCHEDULER } from '#job-scheduler/job-scheduler.token';
import { RedisService } from '#redis/redis.service';

import { DeviceTrustService } from '../device-trust/device-trust.service';
import { RecordsService } from '#records/records.service';
import { ILogger } from '#common/logging/logger.interface';
import type { ILoggerFactory } from '#common/logging/logger.factory';
import { LOGGER_FACTORY } from '#common/logging/logger.token';
import { UserFilterService } from '../users/user-filter.service';

import { AttendanceSession } from './attendance-session.model';
import type { IAttendanceSessionRepository } from './attendance-session.repository';
import { ATTENDANCE_SESSION_REPOSITORY } from './attendance-session.token';
import { CreateAttendanceSessionDto } from './dto/create-attendance-session.dto';
import { UpdateAttendanceSessionDto } from './dto/update-attendance-session.dto';
import {
  closedKeyFor,
  criteriaKeyFor,
  rosterInitializedKeyFor,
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
    private readonly devices?: DeviceTrustService,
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

  noticeState(userId: number) {
    return this.attendanceSessionRepository.noticeState(userId);
  }
  noticeDecisions(userId: number) {
    return this.attendanceSessionRepository.noticeDecisions(userId);
  }
  saveNotice(
    userId: number,
    id: number,
    version: string,
    kind: string,
    previous?: string,
  ) {
    return this.attendanceSessionRepository.saveNotice(
      userId,
      id,
      version,
      kind,
      previous,
    );
  }
  async readNotice(userId: number, id: number, version: string) {
    await this.attendanceSessionRepository.readNotice(userId, id, version);
    return { read: true };
  }
  places(ownerId: number) {
    return this.attendanceSessionRepository.places(ownerId);
  }
  async savePlace(
    ownerId: number,
    place: import('./dto/place.dto').PlaceDto,
    id?: number,
  ) {
    const saved = await this.attendanceSessionRepository.savePlace(
      ownerId,
      place,
      id,
    );
    if (!saved) throw notOwnerError();
    return saved;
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

    if (dto.seriesId) {
      const previous = await this.attendanceSessionRepository.occurrence(
        createdBy,
        dto.seriesId,
        openAt,
      );
      if (previous) return this.withComputedStatus(previous);
    }
    // 3. Ghi
    const session = await this.attendanceSessionRepository.create({
      seriesId: dto.seriesId,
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
    await this.attendanceSessionRepository.acknowledgeSchedule(session);
    if (isRosterInitDue(session)) {
      await this.initializeNow(session.id);
    }

    return this.withComputedStatus(session);
  }

  async update(
    sessionId: number,
    dto: UpdateAttendanceSessionDto,
    userId: number,
    pendingOnly = false,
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
    if (isEnded || (pendingOnly && session.status !== 'pending')) {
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
        openAt: dto.openAt ? openAt : undefined,
        closeAt: dto.closeAt ? closeAt : undefined,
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
      session,
    );

    if (dto.closeAt) {
      const reviewExpiresAt = new Date(
        closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS,
      );
      await Promise.all([
        this.schedule('flush', sessionId, reviewExpiresAt),
        this.reviewsService.updateSessionExpiry(sessionId, reviewExpiresAt),
      ]);
    }
    if (dto.openAt && !rosterLocked) {
      await this.schedule('init-roster', sessionId, new Date(initAt));
      if (initAt <= Date.now()) await this.initializeNow(sessionId);
    }

    if (dto.openAt || dto.closeAt) {
      await this.attendanceSessionRepository.acknowledgeSchedule(updated);
    }
    return this.withComputedStatus(updated);
  }

  private async ownedOpenSession(id: number, userId: number) {
    const session = await this.findById(id);
    if (!isOwner(session, userId)) throw notOwnerError();
    if (session.status !== 'open')
      throw new ConflictException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Phiên không mở',
      });
    return session;
  }

  async getQr(id: number, userId: number) {
    const session = await this.ownedOpenSession(id, userId);
    const qr = issueQr(id);
    return {
      ...qr,
      expiresAt: new Date(
        Math.min(session.closeAt.getTime(), Date.parse(qr.expiresAt)),
      ).toISOString(),
    };
  }

  async closeNow(id: number, userId: number) {
    const session = await this.ownedOpenSession(id, userId);
    const updated = await this.attendanceSessionRepository.update(
      id,
      { closeAt: new Date() },
      async () => {
        // Chặn lượt đã đọc giờ cũ nhưng chưa ghi Redis. Duyệt và hiệu chỉnh vẫn mở.
        await this.redisService.set(closedKeyFor(id), '1', {
          ttlSec: REVIEW_RESOLUTION_WINDOW_MS / 1000,
        });
      },
      session,
    );
    const expires = new Date(
      updated.closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS,
    );
    await this.schedule('flush', id, expires);
    await this.reviewsService.updateSessionExpiry(id, expires);
    await this.attendanceSessionRepository.acknowledgeSchedule(updated);
    return this.withComputedStatus(updated);
  }

  async correct(
    id: number,
    userId: number,
    actorId: number,
    dto: CorrectAttendanceDto,
  ) {
    const session = await this.findById(id);
    if (!isOwner(session, actorId)) throw notOwnerError();
    if (
      session.status !== 'closed' ||
      !(await this.recordsService.correct({
        sessionId: id,
        userId,
        actorId,
        status: dto.status,
        reason: dto.reason.trim(),
        key: randomUUID(),
        at: new Date().toISOString(),
      }))
    )
      throw new ConflictException({
        code: AttendanceSessionErrorCode.CORRECTION_LOCKED,
        message:
          'Chỉ hiệu chỉnh phiên đã đóng, có bản ghi và không đang ghi kết quả hoặc chờ duyệt',
      });
    return { status: dto.status };
  }

  isFlushed(id: number) {
    return this.attendanceSessionRepository.isFlushed(id);
  }

  async participantSessions(userId: number, query: MySessionsDto) {
    const now = new Date();
    const sessions = await this.attendanceSessionRepository.participantSessions(
      userId,
      query,
      now,
    );
    return sessions.map((s) => this.withComputedStatus(s));
  }

  async cancel(
    sessionId: number,
    userId: number,
    pendingOnly = false,
  ): Promise<AttendanceSession> {
    // 1. Load + giá trị dẫn xuất
    const session = await this.findById(sessionId);
    const isEnded =
      session.status === 'closed' || session.status === 'cancelled';

    // 2. Guards
    if (!isOwner(session, userId)) throw notOwnerError();
    if (isEnded || (pendingOnly && session.status !== 'pending')) {
      if (session.status === 'cancelled')
        await this.cleanupCancelled(sessionId);
      throw new ConflictException({
        code: AttendanceSessionErrorCode.CANCEL_INVALID_STATUS,
        message: `Không thể huỷ session ${sessionId} vì đang ở trạng thái "${session.status}"`,
      });
    }

    return this.cancelAndCleanup(sessionId, session);
  }

  private async cancelAndCleanup(
    sessionId: number,
    expected?: AttendanceSession,
  ): Promise<AttendanceSession> {
    const cancelled = await this.attendanceSessionRepository.update(
      sessionId,
      {
        status: 'cancelled',
      },
      undefined,
      expected,
    );
    try {
      await this.cleanupCancelled(sessionId);
    } catch (error) {
      // Nếu Redis mất kết nối, lịch flush cũ vẫn còn để dọn khi phục hồi.
      await this.schedule('flush', sessionId, new Date());
      throw error;
    }
    await this.attendanceSessionRepository.acknowledgeSchedule(cancelled);
    return cancelled;
  }

  private async cleanupCancelled(
    sessionId: number,
    runningJob?: 'init-roster' | 'flush',
  ): Promise<void> {
    this.devices?.release(sessionId);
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
    this.devices?.release(sessionId);
    if (result === 'cancelled') return this.cleanupCancelled(sessionId, 'flush');

    if (!session.finalizedAt) await this.attendanceSessionRepository.update(sessionId, {
      finalizedAt: new Date(),
    });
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

  async findById(
    id: number,
    includeRoster = false,
  ): Promise<AttendanceSession> {
    // Cache có thể còn lịch cũ nếu cả SET và DEL đều lỗi sau commit.
    const session = await this.attendanceSessionRepository.findById(
      id,
      includeRoster,
    );

    if (!session) {
      throw new NotFoundException({
        code: AttendanceSessionErrorCode.NOT_FOUND,
        message: `Không tìm thấy session id=${id}`,
      });
    }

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
    if (!isRosterInitDue(session)) {
      await this.schedule(
        'init-roster',
        sessionId,
        new Date(session.openAt.getTime() - ROSTER_INIT_BUFFER_MS),
      );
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
      if (await this.attendanceSessionRepository.isFlushed(sessionId)) return;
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
    let snapshot: unknown = state;
    if (!state || state === 'initializing') {
      const resolved = await this.userFilterService.resolveUserIds(criteria);
      // Bộ lọc lớn có thể chạy qua thời điểm đổi lịch hoặc hủy.
      const current =
        await this.attendanceSessionRepository.findById(sessionId);
      if (!current || current.status === 'cancelled') return;
      if (!isRosterInitDue(current)) {
        await this.schedule(
          'init-roster',
          sessionId,
          new Date(current.openAt.getTime() - ROSTER_INIT_BUFFER_MS),
        );
        return;
      }
      snapshot = await this.redisService.eval(LOCK_ROSTER_SCRIPT, keys, [
        rawCriteria,
        JSON.stringify(resolved),
      ]);
    }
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
    await this.recordsService.initializeForSession(sessionId, userIds);
    if (await this.redisService.eval(COMPLETE_ROSTER_SCRIPT, keys, [])) {
      try {
        await this.devices?.preload(sessionId, userIds);
      } catch {
        this.logger.warn(
          `Không nạp được thiết bị phiên ${sessionId}, kiểm tra trực tiếp PostgreSQL`,
        );
      }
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

  private overdueIds() {
    return this.attendanceSessionRepository.overdueIds(
      new Date(Date.now() - REVIEW_RESOLUTION_WINDOW_MS),
    );
  }

  @Interval(60_000)
  async reconcileOverdue() {
    for (const sessionId of await this.overdueIds()) {
      try {
        // Giữ lease và backoff hiện có. Handler đọc lại giờ đóng trước khi ghi.
        await this.jobScheduler.schedule(
          'attendance:flush',
          new Date(),
          { sessionId },
          'flush:' + sessionId,
          true,
        );
      } catch {
        this.logger.warn(
          'Không thể khôi phục flush phiên ' +
            sessionId +
            '. Kiểm tra Redis và đối soát danh sách.',
        );
      }
    }
  }

  async operations() {
    return {
      ...requestMetrics(),
      overdue: await this.overdueIds(),
      scheduler: await this.jobScheduler.metrics().catch(() => null),
    };
  }

  @Interval(15_000)
  async recoverSchedules(): Promise<void> {
    for (const session of await this.attendanceSessionRepository.pendingSchedules()) {
      const { id, openAt, closeAt } = session;
      try {
        if (session.status === 'cancelled') {
          await this.cleanupCancelled(id);
        } else {
          const expires = new Date(
            closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS,
          );
          await this.schedule('flush', id, expires);
          await this.reviewsService.updateSessionExpiry(id, expires);
          if (await this.redisService.get(criteriaKeyFor(id))) {
            await this.schedule(
              'init-roster',
              id,
              new Date(openAt.getTime() - ROSTER_INIT_BUFFER_MS),
            );
          }
        }
        await this.attendanceSessionRepository.acknowledgeSchedule(session);
      } catch (error) {
        this.logger.warn(`Chưa phục hồi lịch phiên ${id}: ${String(error)}`);
      }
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

    if (now >= session.openAt && now < session.closeAt) {
      status = 'open';
    } else if (now >= session.closeAt) {
      status = 'closed';
    }

    return {
      ...session,
      status,
    };
  }
}
