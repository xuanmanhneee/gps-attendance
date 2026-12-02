import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AttendanceSessionsService } from '../attendance-sessions/attendance-sessions.service';
import { AttendanceValidationService } from '../attendance-validation/attendance-validation.service';
import { AttendanceRecordsService } from '../attendance-record/attendance-records.service';
import { PrismaService } from '../common/database/prisma.service';
import { CheckInRequestDto } from './attendance-check-in.dto';
import {
  AttendanceCheckInErrorCode,
  AttendanceCheckInReason,
  AttendanceCheckInResult,
  AttendanceSessionErrorCode,
} from '@gps-attendance/shared';

import { AttemptCheck } from './checks/attempt.check';
import { DeviceCheck } from './checks/device.check';
import { ATTENDANCE_CHECK_IN_DEVICE_USAGE_REPOSITORY } from './attendance-check-in.token';
import { IAttendanceCheckInDeviceUsageRepository } from './repositories/attendance-check-in-device-usage.repository';
import { ATTENDANCE_CHECK_IN_ATTEMPT_REPOSITORY } from './attendance-check-in.token';
import type { IAttendanceCheckInAttemptRepository } from './repositories/attendance-check-in-attempt.repository';
import { DeviceAttestationService } from '../common/device-attestation/device-attestation.service';
import { MonitoringService } from '../health/monitoring.service';
import { LocationTimestampCheck } from '../attendance-validation/checks/location-timestamp.check';
import { DeviceAttestationChallengeService } from './device-attestation-challenge.service';
import { RedisService } from '../redis/redis.service';
import {
  attendanceSessionCacheKey,
  lecturerVerificationCacheKey,
} from '../attendance-sessions/attendance-session-cache';
import {
  deviceTrustCacheKey,
  deviceTrustWarmCacheKey,
} from '../device-trust/device-trust-cache';

@Injectable()
export class AttendanceCheckInService {
  constructor(
    private readonly attendanceSessionsService: AttendanceSessionsService,
    private readonly attendanceValidationService: AttendanceValidationService,
    private readonly attendanceRecordsService: AttendanceRecordsService,
    private readonly attemptCheck: AttemptCheck,
    private readonly deviceCheck: DeviceCheck,
    @Inject(ATTENDANCE_CHECK_IN_DEVICE_USAGE_REPOSITORY)
    private readonly deviceUsageRepository: IAttendanceCheckInDeviceUsageRepository,
    @Inject(ATTENDANCE_CHECK_IN_ATTEMPT_REPOSITORY)
    private readonly attemptRepository: IAttendanceCheckInAttemptRepository,
    private readonly prisma: PrismaService,
    private readonly deviceAttestationService?: DeviceAttestationService,
    private readonly monitoringService?: MonitoringService,
    private readonly locationTimestampCheck: LocationTimestampCheck =
      new LocationTimestampCheck(),
    @Optional()
    private readonly deviceAttestationChallengeService?: DeviceAttestationChallengeService,
    @Optional()
    private readonly redisService?: RedisService,
  ) {}

  async checkIn(
    dto: CheckInRequestDto,
    userId: number,
  ): Promise<AttendanceCheckInResult> {
    const attestationService = this.deviceAttestationService ?? new DeviceAttestationService();
    const monitoring = this.monitoringService ?? { recordCheckInOutcome: () => {} };

    // -------------------------------------------------------------------------
    // 1. Guard layer: kiểm tra phiên điểm danh
    // -------------------------------------------------------------------------

    const preloadedCache = this.redisService
      ? await this.readCheckInCache(dto.sessionId, userId, dto.device.deviceId)
      : undefined;
    const session = await this.attendanceSessionsService.findCachedByIdForCheckIn(
      dto.sessionId,
      preloadedCache?.sessionContext,
    );

    if (!session) {
      throw new NotFoundException({
        code: AttendanceSessionErrorCode.NOT_FOUND,
        message: 'Phiên điểm danh không tồn tại',
      });
    }

    const now = new Date();
    if (session.status !== 'open' || now < session.openAt || now > session.closeAt) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.SESSION_NOT_OPEN,
        message: 'Phiên điểm danh hiện không mở hoặc đã hết thời gian điểm danh',
      });
    }

    if (!this.locationTimestampCheck.evaluate(dto.location, now).isValid) {
      throw new BadRequestException({
        code: AttendanceCheckInErrorCode.INVALID_LOCATION_TIMESTAMP,
        message: 'Vị trí GPS đã quá cũ hoặc thời gian thiết bị không hợp lệ',
      });
    }

    const distanceToCenter = this.attendanceValidationService.distanceToCenter(
      session,
      dto.location,
    );
    const [attempt, existingRecord] = await Promise.all([
      this.attemptCheck.evaluate({
        sessionId: dto.sessionId,
        userId,
        latitude: dto.location.latitude,
        longitude: dto.location.longitude,
        accuracy: dto.location.accuracy,
        distanceToCenter,
        deviceId: dto.device.deviceId,
        isMockLocation: dto.location.isMockLocation,
        platform: dto.device.platform,
        model: dto.device.model,
      }),
      this.attendanceRecordsService.getBufferedBySessionAndUser(
        dto.sessionId,
        userId,
      ),
    ]);

    if (!existingRecord) {
      await this.attemptRepository.completeAttempt(
        attempt.attemptId,
        'REJECTED',
        ['USER_NOT_IN_SESSION'],
      );
      throw new BadRequestException({
        code: AttendanceCheckInErrorCode.USER_NOT_IN_SESSION,
        message: 'Sinh viên chưa được phân bổ vào phiên điểm danh này',
      });
    }

    if (existingRecord.status === 'present') {
      await this.attemptRepository.completeAttempt(
        attempt.attemptId,
        'REJECTED',
        ['ALREADY_CHECKED_IN'],
      );
      throw new ConflictException({
        code: AttendanceCheckInErrorCode.ALREADY_CHECKED_IN,
        message: 'Bạn đã điểm danh phiên học này rồi',
      });
    }

    // -------------------------------------------------------------------------
    // 2. Anti-fraud check: tần suất & trùng thiết bị
    // -------------------------------------------------------------------------
    if (attempt.isTooMany) {
      await this.attemptRepository.completeAttempt(
        attempt.attemptId,
        'REJECTED',
        ['TOO_MANY_ATTEMPTS'],
      );
      return {
        status: 'REJECTED',
        reasons: ['TOO_MANY_ATTEMPTS'],
      };
    }

    const [deviceTrustStatus, device] = await Promise.all([
      this.attemptRepository.getDeviceTrustStatus(
        userId,
        dto.device.deviceId,
        async () => {
          await this.attendanceSessionsService.recordCheckInDatabaseRead();
          const registeredDevice =
            await this.prisma.registeredDevice.findUnique({
              where: {
                userId_deviceId: { userId, deviceId: dto.device.deviceId },
              },
              select: { trustStatus: true },
            });
          return registeredDevice?.trustStatus ?? 'UNVERIFIED';
        },
        preloadedCache
            ? {
                status: preloadedCache.deviceTrust,
                rosterWarmed: preloadedCache.rosterWarmed,
              }
            : undefined,
      ),
      this.deviceCheck.evaluate({
        sessionId: dto.sessionId,
        deviceId: dto.device.deviceId,
        userId,
      }),
    ]);

    const integrityToken = dto.integrity?.integrityToken;
    const nonce = dto.integrity?.nonce;
    const isLoadTestToken =
      attestationService.isAuthorizedLoadTestToken(integrityToken);
    const nonceValue =
      typeof nonce === 'string' && nonce.length > 0 ? nonce : undefined;
    const challengeService = this.deviceAttestationChallengeService;
    let attestation =
      dto.device.platform !== 'android' ||
      isLoadTestToken ||
      (nonceValue !== undefined && challengeService !== undefined)
        ? await attestationService.verify(
            dto.device.platform,
            integrityToken,
            nonce,
          )
        : {
            isValid: false,
            verdict: 'ATTESTATION_CHALLENGE_INVALID',
            reasons: ['ATTESTATION_CHALLENGE_INVALID'],
          };

    if (
      dto.device.platform === 'android' &&
      !isLoadTestToken &&
      attestation.isValid
    ) {
      const challengeConsumed =
        nonceValue !== undefined &&
        challengeService !== undefined &&
        (await challengeService.consume(
          userId,
          dto.sessionId,
          dto.device.deviceId,
          nonceValue,
        ));
      if (!challengeConsumed) {
        attestation = {
          isValid: false,
          verdict: 'ATTESTATION_CHALLENGE_INVALID',
          reasons: ['ATTESTATION_CHALLENGE_INVALID'],
        };
      }
    }
    await this.attemptRepository.setAttestationResult(attempt.attemptId, {
      provider: dto.device.platform === 'ios' ? 'APP_ATTEST' : 'PLAY_INTEGRITY',
      verdict: attestation.verdict,
      reasons: attestation.reasons,
    });

    if (dto.device.platform !== 'android' && !isLoadTestToken) {
      await this.attemptRepository.completeAttempt(
        attempt.attemptId,
        'REJECTED',
        ['DEVICE_ATTESTATION_UNSUPPORTED'],
      );
      return {
        status: 'REJECTED',
        reasons: ['DEVICE_ATTESTATION_UNSUPPORTED'],
      };
    }

    const latestLecturerVerification =
      await this.attendanceSessionsService.findLatestLecturerVerification(
        dto.sessionId,
        preloadedCache
          ? { raw: preloadedCache.lecturerAnchor }
          : undefined,
      );

    if (!attestation.isValid) {
      if (attestation.verdict === 'DEVICE_ROOTED' || attestation.verdict === 'EMULATOR_DETECTED') {
        await this.attemptRepository.completeAttempt(
          attempt.attemptId,
          'REJECTED',
          ['DEVICE_BLOCKED'],
        );
        return { status: 'REJECTED', reasons: ['DEVICE_BLOCKED'] };
      }
    }

    if (deviceTrustStatus === 'BLOCKED') {
      await this.attemptRepository.completeAttempt(
        attempt.attemptId,
        'REJECTED',
        ['DEVICE_BLOCKED'],
      );
      return { status: 'REJECTED', reasons: ['DEVICE_BLOCKED'] };
    }

    if (device.isDuplicate) {
      await this.attemptRepository.completeAttempt(
        attempt.attemptId,
        'REJECTED',
        ['DUPLICATE_DEVICE'],
      );
      return {
        status: 'REJECTED',
        reasons: ['DUPLICATE_DEVICE'],
      };
    }

    // -------------------------------------------------------------------------
    // 3. Validation layer: kiểm tra định vị & chấm điểm tin cậy
    // -------------------------------------------------------------------------
    const checkedInAt = now;
    const existingRecordCount = 0;

    // Truy vấn mốc vị trí xác thực gần nhất của giảng viên trong session (nếu có)
    const lecturerLocation = latestLecturerVerification
      ? {
          latitude: Number(latestLecturerVerification.latitude),
          longitude: Number(latestLecturerVerification.longitude),
          accuracy: Number(latestLecturerVerification.accuracy),
          verifiedAt: latestLecturerVerification.verifiedAt,
        }
      : null;

    const validation = this.attendanceValidationService.validate({
      session,
      userId,
      existingRecordCount,
      checkedInAt,
      location: dto.location,
      device: dto.device,
      integrity: dto.integrity,
      lecturerLocation,
    });

    const reasons: AttendanceCheckInReason[] = [...validation.reasons];
    const finalStatus: 'VALID' | 'REVIEW' =
      validation.status === 'VALID' &&
      attestation.isValid &&
      deviceTrustStatus !== 'UNVERIFIED'
        ? 'VALID'
        : 'REVIEW';
    if (!attestation.isValid) {
      reasons.push('DEVICE_ATTESTATION_FAILED');
    }
    if (deviceTrustStatus === 'UNVERIFIED') {
      reasons.push('DEVICE_UNVERIFIED');
    }

    if (validation.status === 'REJECTED') {
      monitoring.recordCheckInOutcome('REJECTED');
      await Promise.all([
        this.attemptRepository.completeAttempt(
          attempt.attemptId,
          'REJECTED',
          reasons,
        ),
      ]);
      return {
        status: 'REJECTED',
        reasons: reasons as [
          any,
          ...any[],
        ],
      };
    }

    // Ghi nhận điểm danh thành công (VALID hoặc REVIEW)
    await this.attendanceRecordsService.markPresent({
      sessionId: dto.sessionId,
      userId,
      checkedInAt,
      latitude: dto.location.latitude,
      longitude: dto.location.longitude,
      accuracy: dto.location.accuracy,
      deviceId: dto.device.deviceId,
      distanceMeters: validation.distance,
      updateBy: userId,
      validationStatus: finalStatus,
      reasons,
    });

    // Đánh dấu thiết bị đã được dùng cho session này
    await this.deviceUsageRepository.markUsed(
      dto.sessionId,
      dto.device.deviceId,
    );

    monitoring.recordCheckInOutcome(
      finalStatus === 'VALID' ? 'VALID' : 'REVIEW',
    );
    await Promise.all([
      this.attemptRepository.completeAttempt(
        attempt.attemptId,
        finalStatus === 'VALID' ? 'APPROVED' : 'REVIEW',
        reasons,
      ),
    ]);

    if (finalStatus === 'VALID') {
      return {
        status: 'VALID',
      };
    }

    return {
      status: 'REVIEW',
      reasons: reasons as [
        any,
        ...any[],
      ],
    };
  }

  private async readCheckInCache(
    sessionId: number,
    userId: number,
    deviceId: string,
  ): Promise<{
    sessionContext: string | null;
    lecturerAnchor: string | null;
    deviceTrust: string | null;
    rosterWarmed: boolean;
  }> {
    const values = await this.redisService!.pipelineRead([
      { type: 'get', key: attendanceSessionCacheKey(sessionId) },
      { type: 'get', key: lecturerVerificationCacheKey(sessionId) },
      { type: 'get', key: deviceTrustCacheKey(userId, deviceId) },
      { type: 'get', key: deviceTrustWarmCacheKey(userId) },
    ]);
    const strings = values.map((value) => {
      if (value !== null && typeof value !== 'string') {
        throw new Error('Redis returned a non-string value for a check-in cache read');
      }
      return value;
    });

    return {
      sessionContext: strings[0],
      lecturerAnchor: strings[1],
      deviceTrust: strings[2],
      rosterWarmed: strings[3] !== null,
    };
  }
}
