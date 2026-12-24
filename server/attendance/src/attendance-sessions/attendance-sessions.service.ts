import {
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  AttendanceSessionErrorCode,
  type AttendanceStatus,
  SessionStatus,
} from '@gps-attendance/shared';

import { AttendanceRecordsService } from '../attendance-record/attendance-records.service';
import { PrismaService } from '../common/database/prisma.service';
import { UserFilterService } from '../users/user-filter.service';
import {
  AttendanceSession,
  CreateIntegrationAttendanceSessionInput,
} from './attendance-session.model';
import { IAttendanceSessionRepository } from './attendance-session.repository';
import { ATTENDANCE_SESSION_REPOSITORY } from './attendance-session.token';
import { CreateAttendanceSessionDto } from './dto/create-attendance-session.dto';
import { UpdateAttendanceSessionDto } from './dto/update-attendance-session.dto';
import { JOB_SCHEDULER } from '../job-scheduler/job-scheduler.token';
import { IJobScheduler } from '../job-scheduler/job-scheduler.interface';
import { REVIEW_RESOLUTION_WINDOW_MS } from '../attendance-record/attendance-review.constants';
import { PolicyLoaderService } from '../common/policy/policy-loader.service';
import { RedisService } from '../redis/redis.service';
import { RedisCacheService } from '../redis/redis-cache.service';
import {
  attendanceSessionCacheKey,
  lecturerVerificationCacheKey,
  checkInDatabaseReadCountKey,
  NO_LECTURER_VERIFICATION,
  parseLecturerVerification,
  serializeLecturerVerification,
} from './attendance-session-cache';
import {
  criteriaKeyFor,
  rosterInitializedKeyFor,
} from './attendance-session-keys';
import type { UserFilterCriteria } from '@gps-attendance/shared';
import {
  DEVICE_TRUST_CACHE_TTL_SECONDS,
  deviceBindingCacheKey,
  deviceTrustCacheKey,
  deviceTrustWarmCacheKey,
} from '../device-trust/device-trust-cache';
import { parseRoomFloor } from './dynamic-ble-beacon.service';

const SESSION_FLUSH_JOB = 'attendance-session.flush';
const SESSION_PREWARM_JOB = 'attendance-session.prewarm';
const SESSION_PREWARM_LEAD_MS = 5 * 60_000;
const sessionFlushJobId = (sessionId: number) =>
  `attendance-session:flush:${sessionId}`;
const sessionPrewarmJobId = (sessionId: number) =>
  `attendance-session:prewarm:${sessionId}`;

const UPDATE_LATEST_LECTURER_VERIFICATION_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then
  redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[3])
  return 1
end
if not string.find(raw, '|', 1, true) then
  redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[3])
  return 1
end
local currentVerifiedAt = string.match(raw, '[^|]+$')
if currentVerifiedAt == '-' or ARGV[2] > currentVerifiedAt then
  redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[3])
  return 1
end
return 0
`;

const VIETNAM_UTC_OFFSET = '+07:00';
const TIME_ZONE_SUFFIX_PATTERN = /(?:Z|[+-]\d{2}:\d{2})$/i;

/**
 * Parse chuỗi ngày giờ từ API. Nếu client gửi chuỗi thiếu offset (ví dụ
 * `2026-12-22T18:00`), diễn giải theo giờ Việt Nam (UTC+7) thay vì UTC mặc
 * định của container để tránh lệch +7 giờ.
 */
function parseSessionDateTime(value: string): Date {
  const normalized = TIME_ZONE_SUFFIX_PATTERN.test(value)
    ? value
    : `${value.length === 16 ? `${value}:00` : value}${VIETNAM_UTC_OFFSET}`;
  return new Date(normalized);
}

@Injectable()
export class AttendanceSessionsService implements OnModuleInit {
  private readonly logger = new Logger(AttendanceSessionsService.name);

  constructor(
    @Inject(ATTENDANCE_SESSION_REPOSITORY)
    private readonly attendanceSessionRepository: IAttendanceSessionRepository,
    private readonly attendanceRecordsService: AttendanceRecordsService,
    private readonly prisma: PrismaService,
    @Inject(JOB_SCHEDULER)
    private readonly jobScheduler: IJobScheduler,
    private readonly userFilterService: UserFilterService,
    @Optional() private readonly redisService?: RedisService,
    @Optional() private readonly policyLoaderService?: PolicyLoaderService,
    @Optional() private readonly redisCacheService?: RedisCacheService,
  ) {}

  private get cacheStore(): RedisCacheService | RedisService | undefined {
    return this.redisCacheService ?? this.redisService;
  }

  onModuleInit(): void {
    this.jobScheduler.onJob<{ sessionId: number }>(
      SESSION_PREWARM_JOB,
      ({ sessionId }) => this.prewarmSessionContext(sessionId),
    );
  }

  async create(
    dto: CreateAttendanceSessionDto,
    createdBy: number,
    creatorRole: string,
  ): Promise<AttendanceSession> {
    const openAt = parseSessionDateTime(dto.openAt);
    const closeAt = parseSessionDateTime(dto.closeAt);
    if (closeAt <= openAt) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Thời gian đóng session phải sau thời gian mở',
      });
    }

    const resolved = await this.resolveSessionContext(
      dto,
      createdBy,
      creatorRole,
    );
    const bleVerificationMode = dto.bleVerificationMode ?? 'OPTIONAL';
    if (
      bleVerificationMode === 'REQUIRED' &&
      parseRoomFloor(resolved.roomFloor) === null
    ) {
      throw new BadRequestException({
        code: 'BLE_FLOOR_NOT_CONFIGURED',
        message:
          'Chế độ BLE bắt buộc cần phòng có số tầng từ -5 đến 120 dạng số.',
      });
    }
    const userIds = await this.userFilterService.resolveUserIds(
      dto.participantCriteria,
      resolved.userIds,
    );
    if (
      dto.participantCriteria?.cohortFilter?.include?.length &&
      userIds.length === 0
    ) {
      throw new BadRequestException(
        'Không tìm thấy sinh viên trong các lớp hành chính đã chọn.',
      );
    }
    const session = await this.attendanceSessionRepository.createWithRecords(
      {
        title: dto.title,
        participantCriteria: dto.participantCriteria ?? null,
        latitude: resolved.latitude,
        longitude: resolved.longitude,
        radius: resolved.radius,
        gpsAccuracyThreshold: resolved.gpsAccuracyThreshold,
        lecturerValidationRadius: resolved.lecturerValidationRadius,
        buildingId: resolved.buildingId,
        roomId: resolved.roomId,
        timetableSlotId: resolved.timetableSlotId,
        courseSectionId: resolved.courseSectionId,
        locationSource: resolved.locationSource,
        bleVerificationMode,
        bleRssiThreshold: dto.bleRssiThreshold ?? -75,
        openAt,
        closeAt,
        createdBy,
      },
      userIds,
    );

    return this.completeCreation(session, userIds);
  }

  async createIntegrationSession(
    input: CreateIntegrationAttendanceSessionInput,
  ): Promise<AttendanceSession> {
    if (input.closeAt <= input.openAt) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Thời gian đóng session phải sau thời gian mở',
      });
    }

    const session = await this.attendanceSessionRepository.createWithRecords(
      {
        title: input.title,
        latitude: input.latitude,
        longitude: input.longitude,
        radius: input.radius,
        openAt: input.openAt,
        closeAt: input.closeAt,
        createdBy: input.createdBy,
        integrationClientId: input.integrationClientId,
        externalId: input.externalId,
        locationSource: 'MANUAL',
      },
      input.userIds,
    );

    return this.completeCreation(session, input.userIds);
  }

  private async completeCreation(
    session: AttendanceSession,
    userIds: number[],
  ): Promise<AttendanceSession> {
    await this.attendanceRecordsService.initializeBufferForSession(
      session.id,
      userIds,
    );
    await this.jobScheduler.schedule(
      SESSION_PREWARM_JOB,
      new Date(
        Math.max(
          Date.now(),
          session.openAt.getTime() - SESSION_PREWARM_LEAD_MS,
        ),
      ),
      { sessionId: session.id },
      sessionPrewarmJobId(session.id),
    );
    await this.jobScheduler.schedule(
      SESSION_FLUSH_JOB,
      new Date(
        session.closeAt.getTime() +
          (this.policyLoaderService?.policy.reviewResolution.windowMs ??
            REVIEW_RESOLUTION_WINDOW_MS),
      ),
      { sessionId: session.id },
      sessionFlushJobId(session.id),
    );
    const result = this.withComputedStatus(session);
    await this.cacheSession(result, userIds);
    return result;
  }

  private async resolveSessionContext(
    dto: CreateAttendanceSessionDto,
    createdBy: number,
    creatorRole: string,
  ): Promise<{
    latitude: number;
    longitude: number;
    radius: number;
    gpsAccuracyThreshold: number | null;
    lecturerValidationRadius: number | null;
    buildingId: number | null;
    roomId: number | null;
    timetableSlotId: number | null;
    courseSectionId: number | null;
    locationSource: 'MANUAL' | 'BUILDING_REGISTRY';
    roomFloor: string | null;
    userIds: number[];
  }> {
    if (dto.courseSectionId !== undefined) {
      const section = await this.prisma.courseSection.findUnique({
        where: { id: dto.courseSectionId },
        include: {
          room: { include: { registryBuilding: true } },
          timetable: {
            include: { room: { include: { registryBuilding: true } } },
          },
          enrollments: {
            where: { status: 'active' },
            select: { userId: true },
          },
          lecturers: { select: { userId: true } },
        },
      });

      if (!section) {
        throw new NotFoundException('Không tìm thấy lớp học phần');
      }
      if (
        creatorRole !== 'admin' &&
        section.lecturerId !== createdBy &&
        !section.lecturers.some(({ userId }) => userId === createdBy)
      ) {
        throw new ForbiddenException(
          'Bạn không được phân công giảng dạy lớp học phần này',
        );
      }

      if (
        section.enrollments.length === 0 &&
        !dto.participantCriteria?.cohortFilter?.include?.length
      ) {
        throw new BadRequestException(
          'Lớp học phần chưa có sinh viên ghi danh active; hãy nhập roster trước khi tạo phiên.',
        );
      }
      if (section.timetable.length === 0) {
        throw new BadRequestException(
          'Lớp học phần chưa có thời khóa biểu; hãy khai báo ca học trước khi tạo phiên.',
        );
      }
      if (dto.timetableSlotId === undefined) {
        throw new BadRequestException(
          'Lớp có thời khóa biểu; cần chọn ca học cụ thể',
        );
      }

      const slot =
        dto.timetableSlotId === undefined
          ? undefined
          : section.timetable.find((item) => item.id === dto.timetableSlotId);
      if (dto.timetableSlotId !== undefined && !slot) {
        throw new BadRequestException(
          'Thời khóa biểu không thuộc lớp học phần đã chọn',
        );
      }
      if (slot) {
        const openAt = parseSessionDateTime(dto.openAt);
        const localDateParts = new Intl.DateTimeFormat('en-US', {
          timeZone: 'Asia/Ho_Chi_Minh',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).formatToParts(openAt);
        const localDatePart = (type: 'year' | 'month' | 'day') =>
          localDateParts.find((part) => part.type === type)?.value ?? '';
        const selectedLocalDate = `${localDatePart('year')}-${localDatePart('month')}-${localDatePart('day')}`;
        if (slot.scheduledDate) {
          if (
            selectedLocalDate !== slot.scheduledDate.toISOString().slice(0, 10)
          ) {
            throw new BadRequestException(
              'Ngày mở session không khớp ngày cụ thể của ca học đã chọn',
            );
          }
        } else {
          const localWeekday = new Intl.DateTimeFormat('en-US', {
            weekday: 'short',
            timeZone: 'Asia/Ho_Chi_Minh',
          }).format(openAt);
          const weekdayToNumber: Record<string, number> = {
            Mon: 1,
            Tue: 2,
            Wed: 3,
            Thu: 4,
            Fri: 5,
            Sat: 6,
            Sun: 7,
          };
          if (weekdayToNumber[localWeekday] !== slot.dayOfWeek) {
            throw new BadRequestException(
              'Ngày mở session không khớp ngày của ca học đã chọn',
            );
          }
        }
      }

      const room = slot?.room ?? section.room;
      const building = room?.registryBuilding;
      if (!room || room.status !== 'ACTIVE' || !building) {
        throw new BadRequestException(
          'Phòng học chưa được liên kết với Building trong Location Registry',
        );
      }
      if (building.type !== 'BUILDING' || building.status !== 'ACTIVE') {
        throw new BadRequestException(
          'Địa điểm của phòng không phải tòa nhà đang hoạt động',
        );
      }
      if (
        !building.verified ||
        building.geofenceRadius === null ||
        building.gpsAccuracyThreshold === null
      ) {
        throw new BadRequestException(
          'Building chưa được hiệu chuẩn GPS; chưa thể tạo session',
        );
      }

      return {
        latitude: Number(building.latitude),
        longitude: Number(building.longitude),
        radius: Number(building.geofenceRadius),
        gpsAccuracyThreshold: Number(building.gpsAccuracyThreshold),
        lecturerValidationRadius:
          building.lecturerValidationRadius === null
            ? null
            : Number(building.lecturerValidationRadius),
        buildingId: building.id,
        roomId: room.id,
        timetableSlotId: slot?.id ?? null,
        courseSectionId: section.id,
        locationSource: 'BUILDING_REGISTRY',
        roomFloor: room.floor,
        userIds: section.enrollments.map((enrollment) => enrollment.userId),
      };
    }

    throw new BadRequestException(
      dto.timetableSlotId !== undefined
        ? 'Cần chỉ định lớp học phần khi chọn thời khóa biểu'
        : 'Session phải được tạo từ lớp học phần có phòng liên kết với Building đã xác minh trong Location Registry',
    );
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
      throw new NotFoundException(`Không tìm thấy session id=${id}`);
    }
    await this.cacheSession(session);
    return this.withComputedStatus(session);
  }

  async findCachedByIdForCheckIn(
    id: number,
    cachedContext?: string | null,
  ): Promise<AttendanceSession> {
    const cached =
      cachedContext === undefined
        ? await this.getCachedSession(id)
        : await this.parseCachedSession(id, cachedContext);
    if (!cached) {
      throw new ServiceUnavailableException({
        code: 'ATTENDANCE_SESSION_CONTEXT_UNAVAILABLE',
        message: 'Session context is unavailable in Redis; retry shortly.',
      });
    }
    return this.withComputedStatus(cached);
  }

  async recordCheckInDatabaseRead(): Promise<void> {
    await this.redisService?.incr(checkInDatabaseReadCountKey);
  }

  async getParticipantCriteria(id: number): Promise<UserFilterCriteria | null> {
    if (this.cacheStore) {
      const cached = await this.cacheStore.get(criteriaKeyFor(id));
      if (cached) {
        try {
          return JSON.parse(cached) as UserFilterCriteria;
        } catch {
          await this.cacheStore.del(criteriaKeyFor(id));
        }
      }
    }

    const session = await this.attendanceSessionRepository.findById(id);
    if (!session?.participantCriteria) return null;
    if (this.cacheStore) {
      await this.cacheStore.set(
        criteriaKeyFor(id),
        JSON.stringify(session.participantCriteria),
        { ttlSec: this.sessionCacheTtlSeconds(session.closeAt) },
      );
    }
    return session.participantCriteria;
  }

  async findLatestLecturerVerification(
    sessionId: number,
    preloadedCache?: { raw: string | null },
  ): Promise<{
    latitude: number;
    longitude: number;
    accuracy: number;
    verifiedAt: Date;
  } | null> {
    const cached = preloadedCache
      ? preloadedCache.raw
      : await this.cacheStore?.get(lecturerVerificationCacheKey(sessionId));
    if (cached !== null && cached !== undefined) {
      return parseLecturerVerification(cached);
    }

    await this.recordCheckInDatabaseRead();
    const verification =
      await this.prisma.lecturerLocationVerification.findFirst({
        where: { sessionId, status: 'PASS' },
        orderBy: { createdAt: 'desc' },
      });
    const result = verification
      ? {
          latitude: Number(verification.latitude),
          longitude: Number(verification.longitude),
          accuracy: Number(verification.accuracy),
          verifiedAt: verification.createdAt,
        }
      : null;
    if (this.cacheStore) {
      const session = await this.getCachedSession(sessionId);
      const ttlSec = session
        ? this.sessionCacheTtlSeconds(session.closeAt)
        : 3600;
      await this.cacheStore.set(
        lecturerVerificationCacheKey(sessionId),
        serializeLecturerVerification(result),
        { ttlSec, ifNotExists: true },
      );
    }
    return result;
  }

  async cacheLecturerLocationVerification(
    sessionId: number,
    verification: {
      latitude: number;
      longitude: number;
      accuracy: number;
      verifiedAt: Date;
    },
    closeAt?: Date,
  ): Promise<void> {
    if (!this.cacheStore) return;
    const ttlSec = closeAt
      ? this.sessionCacheTtlSeconds(closeAt)
      : Math.max(
          3600,
          await this.cacheStore.ttl(attendanceSessionCacheKey(sessionId)),
        );
    await this.cacheStore.eval(
      UPDATE_LATEST_LECTURER_VERIFICATION_SCRIPT,
      [lecturerVerificationCacheKey(sessionId)],
      [
        serializeLecturerVerification(verification),
        verification.verifiedAt.toISOString(),
        String(ttlSec),
      ],
    );
  }

  async findByIdForUser(
    id: number,
    user: { userId: number; role: string },
  ): Promise<AttendanceSession> {
    const session = await this.findById(id);

    return this.authorizeSessionForUser(session, user);
  }

  async findCachedByIdForUser(
    id: number,
    user: { userId: number; role: string },
  ): Promise<AttendanceSession> {
    const cached = await this.getCachedSession(id);
    if (!cached) {
      throw new ServiceUnavailableException(
        'Phiên chưa có trong cache; hãy tải lại trang trước khi tiếp tục theo dõi.',
      );
    }

    return this.authorizeSessionForUser(this.withComputedStatus(cached), user);
  }

  private async authorizeSessionForUser(
    session: AttendanceSession,
    user: { userId: number; role: string },
  ): Promise<AttendanceSession> {
    if (user.role === 'admin' || session.createdBy === user.userId) {
      return session;
    }

    if (user.role === 'organizer' && session.courseSectionId) {
      const section = await this.prisma.courseSection.findUnique({
        where: { id: session.courseSectionId },
        select: {
          lecturerId: true,
          lecturers: { select: { userId: true } },
        },
      });
      if (
        section &&
        (section.lecturerId === user.userId ||
          section.lecturers.some(({ userId }) => userId === user.userId))
      ) {
        return session;
      }
    }

    throw new ForbiddenException(
      'Bạn không có quyền truy cập phiên điểm danh này',
    );
  }

  async findByUser(userId: number): Promise<AttendanceSession[]> {
    const records = await this.attendanceRecordsService.findByUser(userId);
    const assignedSessionIds = new Set(
      records.map((record) => record.sessionId),
    );

    const allSessions = await this.attendanceSessionRepository.findAll();
    const now = new Date();

    const relevantSessions = allSessions.filter((session) =>
      assignedSessionIds.has(session.id),
    );

    return relevantSessions.map((session) => this.withComputedStatus(session));
  }

  async findByCreator(createdBy: number): Promise<AttendanceSession[]> {
    const sessions =
      await this.attendanceSessionRepository.findByCreator(createdBy);
    return sessions.map((session) => this.withComputedStatus(session));
  }

  async delete(
    id: number,
    user: { userId: number; role: string },
  ): Promise<void> {
    const session = await this.attendanceSessionRepository.findById(id);

    if (!session) {
      throw new NotFoundException(`Không tìm thấy session id=${id}`);
    }

    if (user.role !== 'admin' && user.role !== 'organizer') {
      throw new ForbiddenException(
        'Chỉ admin hoặc giảng viên mới có quyền xóa phiên điểm danh',
      );
    }

    await this.jobScheduler.cancel(sessionFlushJobId(id));
    await this.jobScheduler.cancel(sessionPrewarmJobId(id));
    await this.attendanceRecordsService.clearSessionBuffer(id);
    await this.attendanceSessionRepository.delete(id);
    if (this.cacheStore || this.redisService) {
      await Promise.all([
        this.cacheStore?.del(attendanceSessionCacheKey(id)),
        this.cacheStore?.del(lecturerVerificationCacheKey(id)),
        this.cacheStore?.del(criteriaKeyFor(id)),
        this.redisService?.del(rosterInitializedKeyFor(id)),
      ]);
    }
  }

  async overrideRecordStatus(
    sessionId: number,
    userId: number,
    status: AttendanceStatus,
    reason: string,
    actor: { userId: number; role: string },
  ): Promise<void> {
    const session = await this.attendanceSessionRepository.findById(sessionId);
    if (!session) {
      throw new NotFoundException({
        code: AttendanceSessionErrorCode.NOT_FOUND,
        message: `Không tìm thấy session id=${sessionId}`,
      });
    }

    if (actor.role !== 'admin' && session.createdBy !== actor.userId) {
      throw new ForbiddenException({
        code: AttendanceSessionErrorCode.FORBIDDEN,
        message: 'Bạn không có quyền cập nhật điểm danh của phiên này',
      });
    }

    const normalizedReason = reason.trim();
    if (normalizedReason.length < 5 || normalizedReason.length > 500) {
      throw new BadRequestException(
        'Lý do cập nhật trạng thái phải dài từ 5 đến 500 ký tự.',
      );
    }

    await this.attendanceRecordsService.overrideStatus(
      sessionId,
      userId,
      status,
      actor.userId,
      normalizedReason,
    );
  }

  async findByIds(ids: number[]): Promise<AttendanceSession[]> {
    const sessions = await this.attendanceSessionRepository.findByIds(ids);
    return sessions.map((session) => this.withComputedStatus(session));
  }

  async close(
    id: number,
    user: { userId: number; role: string },
  ): Promise<AttendanceSession> {
    const session = await this.attendanceSessionRepository.findById(id);

    if (!session) {
      throw new NotFoundException(`Không tìm thấy session id=${id}`);
    }

    if (user.role !== 'admin' && session.createdBy !== user.userId) {
      throw new ForbiddenException(
        'Bạn không có quyền đóng phiên điểm danh này',
      );
    }

    const updated = await this.attendanceSessionRepository.close(id);
    await this.jobScheduler.cancel(sessionPrewarmJobId(id));
    await this.jobScheduler.schedule(
      SESSION_FLUSH_JOB,
      new Date(
        updated.closeAt.getTime() +
          (this.policyLoaderService?.policy.reviewResolution.windowMs ??
            REVIEW_RESOLUTION_WINDOW_MS),
      ),
      { sessionId: id },
      sessionFlushJobId(id),
    );
    const result = this.withComputedStatus(updated);
    await this.cacheSession(result);
    return result;
  }

  async update(
    id: number,
    dto: UpdateAttendanceSessionDto,
    user: { userId: number; role: string },
  ): Promise<AttendanceSession> {
    const session = await this.attendanceSessionRepository.findById(id);
    if (!session) {
      throw new NotFoundException({
        code: AttendanceSessionErrorCode.NOT_FOUND,
        message: `Không tìm thấy session id=${id}`,
      });
    }

    if (user.role !== 'admin' && session.createdBy !== user.userId) {
      throw new ForbiddenException({
        code: AttendanceSessionErrorCode.FORBIDDEN,
        message: 'Bạn không có quyền cập nhật phiên điểm danh này',
      });
    }

    const current = this.withComputedStatus(session);
    if (current.status !== 'pending' && current.status !== 'open') {
      throw new ConflictException({
        code: AttendanceSessionErrorCode.UPDATE_INVALID_STATUS,
        message: `Không thể cập nhật phiên đang ở trạng thái "${current.status}"`,
      });
    }

    const input = Object.fromEntries(
      Object.entries(dto).filter(([, value]) => value !== undefined),
    ) as Partial<UpdateAttendanceSessionDto>;
    const fields = Object.keys(input);
    if (fields.length === 0) return current;

    if (
      current.status === 'open' &&
      fields.some((field) => field !== 'closeAt')
    ) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.UPDATE_FIELD_LOCKED,
        message: 'Phiên đang mở chỉ cho phép cập nhật thời gian đóng',
      });
    }

    if (
      fields.some((field) =>
        ['participantCriteria', 'courseSectionId', 'timetableSlotId'].includes(
          field,
        ),
      )
    ) {
      throw new ConflictException({
        code: AttendanceSessionErrorCode.CRITERIA_LOCKED,
        message: 'Danh sách người tham gia đã được chụp khi tạo phiên',
      });
    }

    const locationFields = ['latitude', 'longitude', 'radius'];
    if (
      session.locationSource === 'BUILDING_REGISTRY' &&
      fields.some((field) => locationFields.includes(field))
    ) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.UPDATE_FIELD_LOCKED,
        message: 'Vị trí của phiên được quản lý bởi Location Registry',
      });
    }

    const openAt = input.openAt
      ? parseSessionDateTime(input.openAt)
      : current.openAt;
    const closeAt = input.closeAt
      ? parseSessionDateTime(input.closeAt)
      : current.closeAt;
    if (
      !Number.isFinite(openAt.getTime()) ||
      !Number.isFinite(closeAt.getTime()) ||
      closeAt <= openAt ||
      (current.status === 'open' && closeAt <= new Date())
    ) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Thời gian đóng phải sau thời gian mở và hiện tại',
      });
    }

    const updated = await this.attendanceSessionRepository.update(id, {
      ...(input.title !== undefined && { title: input.title }),
      ...(input.latitude !== undefined && { latitude: input.latitude }),
      ...(input.longitude !== undefined && { longitude: input.longitude }),
      ...(input.radius !== undefined && { radius: input.radius }),
      ...(input.openAt !== undefined && { openAt }),
      ...(input.closeAt !== undefined && { closeAt }),
    });

    await this.jobScheduler.schedule(
      SESSION_FLUSH_JOB,
      new Date(
        updated.closeAt.getTime() +
          (this.policyLoaderService?.policy.reviewResolution.windowMs ??
            REVIEW_RESOLUTION_WINDOW_MS),
      ),
      { sessionId: id },
      sessionFlushJobId(id),
    );
    const result = this.withComputedStatus(updated);
    await this.cacheSession(result);
    return result;
  }

  async cancel(
    id: number,
    user: { userId: number; role: string },
  ): Promise<AttendanceSession> {
    const session = await this.attendanceSessionRepository.findById(id);

    if (!session) {
      throw new NotFoundException({
        code: AttendanceSessionErrorCode.NOT_FOUND,
        message: `Không tìm thấy session id=${id}`,
      });
    }

    if (user.role !== 'admin' && session.createdBy !== user.userId) {
      throw new ForbiddenException({
        code: AttendanceSessionErrorCode.CANCEL_FORBIDDEN,
        message: 'Bạn không có quyền hủy phiên điểm danh này',
      });
    }

    const current = this.withComputedStatus(session);
    if (current.status === 'closed' || current.status === 'cancelled') {
      throw new ConflictException({
        code: AttendanceSessionErrorCode.CANCEL_INVALID_STATUS,
        message: `Không thể hủy phiên đang ở trạng thái "${current.status}"`,
      });
    }

    const updated = await this.attendanceSessionRepository.cancel(id);
    await this.jobScheduler.cancel(sessionPrewarmJobId(id));
    await this.jobScheduler.schedule(
      SESSION_FLUSH_JOB,
      new Date(),
      { sessionId: id },
      sessionFlushJobId(id),
    );
    const result = this.withComputedStatus(updated);
    await this.cacheSession(result);
    return result;
  }

  private async cacheSession(
    session: AttendanceSession,
    rosterUserIds?: number[],
  ): Promise<void> {
    if (!this.cacheStore) return;
    const ttlSec = this.sessionCacheTtlSeconds(session.closeAt);
    const context = {
      ...session,
      geofence: {
        latitude: session.latitude,
        longitude: session.longitude,
        radius: session.radius,
        gpsAccuracyThreshold: session.gpsAccuracyThreshold ?? null,
        buildingId: session.buildingId ?? null,
        calibrated: session.locationSource === 'BUILDING_REGISTRY',
      },
      dualAnchorEnabled: session.lecturerValidationRadius != null,
    };
    await this.cacheStore.set(
      attendanceSessionCacheKey(session.id),
      JSON.stringify(context),
      { ttlSec },
    );
    if (session.participantCriteria) {
      await this.cacheStore.set(
        criteriaKeyFor(session.id),
        JSON.stringify(session.participantCriteria),
        { ttlSec },
      );
    }
    await this.cacheStore.set(
      lecturerVerificationCacheKey(session.id),
      NO_LECTURER_VERIFICATION,
      { ttlSec, ifNotExists: true },
    );
    if (rosterUserIds) {
      await this.warmDeviceTrustCache(rosterUserIds);
    }
  }

  private sessionCacheTtlSeconds(closeAt: Date): number {
    const remainingMs =
      closeAt.getTime() -
      Date.now() +
      (this.policyLoaderService?.policy.reviewResolution.windowMs ??
        REVIEW_RESOLUTION_WINDOW_MS) +
      10 * 60_000;
    return Math.max(3600, Math.ceil(remainingMs / 1000));
  }

  private async warmDeviceTrustCache(rosterUserIds: number[]): Promise<void> {
    if (!this.cacheStore) return;
    const records = await this.prisma.registeredDevice.findMany({
      where: {
        userId: { in: rosterUserIds },
        isActive: true,
      },
      select: { userId: true, deviceId: true, trustStatus: true },
    });
    const bindingByUser = new Map(
      records.map((device) => [device.userId, device.deviceId]),
    );
    const entries: Array<{ key: string; value: string }> = records.map(
      (device) => ({
        key: deviceTrustCacheKey(device.userId, device.deviceId),
        value: device.trustStatus,
      }),
    );
    entries.push(
      ...rosterUserIds.map((userId) => ({
        key: deviceBindingCacheKey(userId),
        value: bindingByUser.get(userId) ?? 'NONE',
      })),
      ...rosterUserIds.map((userId) => ({
        key: deviceTrustWarmCacheKey(userId),
        value: '1',
      })),
    );
    if (entries.length > 0) {
      await this.cacheStore.setMany(entries, DEVICE_TRUST_CACHE_TTL_SECONDS);
    }
  }

  private async prewarmSessionContext(sessionId: number): Promise<void> {
    const session = await this.attendanceSessionRepository.findById(sessionId);
    if (
      !session ||
      session.status === 'cancelled' ||
      session.status === 'closed'
    ) {
      return;
    }
    const rosterUserIds =
      await this.attendanceRecordsService.getRosterUserIds(sessionId);
    await this.cacheSession(session, rosterUserIds);
  }

  private async getCachedSession(
    id: number,
  ): Promise<AttendanceSession | null> {
    if (!this.cacheStore) return null;
    const key = attendanceSessionCacheKey(id);
    const raw = await this.cacheStore.get(key);
    return this.parseCachedSession(id, raw);
  }

  private async parseCachedSession(
    id: number,
    raw: string | null,
  ): Promise<AttendanceSession | null> {
    if (raw === null) return null;
    try {
      const parsed = JSON.parse(raw) as AttendanceSession;
      const session = {
        ...parsed,
        openAt: new Date(parsed.openAt),
        closeAt: new Date(parsed.closeAt),
        createdAt: new Date(parsed.createdAt),
        updatedAt: new Date(parsed.updatedAt),
        finalizedAt: parsed.finalizedAt
          ? new Date(parsed.finalizedAt)
          : parsed.finalizedAt,
      };
      if (
        session.id !== id ||
        !Number.isFinite(session.openAt.getTime()) ||
        !Number.isFinite(session.closeAt.getTime()) ||
        !Number.isFinite(session.createdAt.getTime()) ||
        !Number.isFinite(session.updatedAt.getTime())
      ) {
        throw new Error('Invalid cached session data');
      }
      return session;
    } catch (error) {
      this.logger.warn(
        `Invalid cached attendance session ${id}; discarding cache entry: ${(error as Error).message}`,
      );
      await this.cacheStore?.del(attendanceSessionCacheKey(id));
      return null;
    }
  }

  private withComputedStatus(session: AttendanceSession): AttendanceSession {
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

    return { ...session, status };
  }
}
