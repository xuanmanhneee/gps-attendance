import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AttendanceSessionsService } from '../attendance-sessions/attendance-sessions.service';
import { AttendanceValidationService } from '../attendance-validation/attendance-validation.service';
import { AttendanceRecordsService } from '../attendance-record/attendance-records.service';
import { PrismaService } from '../common/database/prisma.service';
import {
  AttendanceCheckInErrorCode,
  AttendanceCheckInReason,
  AttendanceCheckInResult,
  CheckInRequest,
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
import { RedisPipelineReadCommand, RedisService } from '../redis/redis.service';
import { RedisCacheService } from '../redis/redis-cache.service';
import { DynamicQrService } from '../attendance-sessions/dynamic-qr.service';
import { DynamicBleBeaconService } from '../attendance-sessions/dynamic-ble-beacon.service';
import { resolveBleCheckInPolicy } from './ble-check-in-policy';
import { AppAttestRegistrationService } from '../common/device-attestation/app-attest-registration.service';
import {
  AppAttestProof,
  DeviceAttestationResult,
} from '../common/device-attestation/device-attestation.service';
import {
  appAttestCacheKey,
  CachedAppAttestKey,
} from '../common/device-attestation/app-attest-cache';
import {
  attendanceSessionCacheKey,
  lecturerVerificationCacheKey,
} from '../attendance-sessions/attendance-session-cache';
import {
  DEVICE_TRUST_CACHE_TTL_SECONDS,
  deviceTrustCacheKey,
  deviceBindingCacheKey,
  deviceTrustWarmCacheKey,
} from '../device-trust/device-trust-cache';
import { DeviceBindingService } from '../device-trust/device-binding.service';
import { stableJsonStringify } from '../common/serialization/stable-json';

const TRUSTED_EXCEPTION_WAIVABLE_VERDICTS = new Set([
  'TOKEN_MISSING',
  'APP_ATTEST_PROOF_MISSING',
  'PROVIDER_NOT_CONFIGURED',
  'PROVIDER_CONFIGURATION_INVALID',
]);

// Giữ chặn cứng với thiết bị giả lập/root và các lỗi phát lại/lệch nonce.
const PERMANENT_TRUST_NON_WAIVABLE_VERDICTS = new Set([
  'DEVICE_ROOTED',
  'EMULATOR_DETECTED',
  'APP_ATTEST_COUNTER_REPLAY',
  'ATTESTATION_NONCE_MISMATCH',
  'ATTESTATION_CHALLENGE_INVALID',
]);

function asNonEmptyReasons(
  reasons: AttendanceCheckInReason[],
): [AttendanceCheckInReason, ...AttendanceCheckInReason[]] {
  const [first, ...rest] = reasons;
  if (!first) throw new Error('Check-in outcome is missing its reasons');
  return [first, ...rest];
}

const LAST_LOCATION_TTL_SECONDS = 86_400;
const IMPOSSIBLE_TRAVEL_MIN_DISTANCE_METERS = 1_000;
const IMPOSSIBLE_TRAVEL_MAX_SPEED_MPS = 120; // ~432 km/h

function lastCheckInLocationKey(userId: number): string {
  return `attendance:last-location:${userId}`;
}

function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const earthRadiusMeters = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusMeters * Math.asin(Math.min(1, Math.sqrt(a)));
}

@Injectable()
export class AttendanceCheckInService {
  private readonly logger = new Logger(AttendanceCheckInService.name);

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
    private readonly locationTimestampCheck: LocationTimestampCheck = new LocationTimestampCheck(),
    @Optional()
    private readonly deviceAttestationChallengeService?: DeviceAttestationChallengeService,
    @Optional()
    private readonly redisService?: RedisService,
    @Optional()
    private readonly dynamicQrService?: DynamicQrService,
    @Optional()
    private readonly appAttestRegistrationService?: AppAttestRegistrationService,
    @Optional()
    private readonly dynamicBleBeaconService?: DynamicBleBeaconService,
    @Optional()
    private readonly deviceBindingService?: DeviceBindingService,
    @Optional()
    private readonly redisCacheService?: RedisCacheService,
  ) {}

  private get cacheStore(): RedisCacheService | RedisService | undefined {
    return this.redisCacheService ?? this.redisService;
  }

  async checkIn(
    dto: CheckInRequest,
    userId: number,
    idempotencyKey?: string,
    traceId?: string,
  ): Promise<AttendanceCheckInResult> {
    const requestHash = idempotencyKey
      ? createHash('sha256')
          .update(stableJsonStringify(dto))
          .digest('hex')
      : undefined;
    if (idempotencyKey && requestHash) {
      const replay = await this.attemptRepository.findIdempotencyResult(
        dto.sessionId,
        userId,
        idempotencyKey,
        requestHash,
      );
      if (replay) return replay;
    }

    const attestationService =
      this.deviceAttestationService ?? new DeviceAttestationService();
    const monitoring = this.monitoringService ?? {
      recordCheckInOutcome: () => {},
    };

    // -------------------------------------------------------------------------
    // 1. Guard layer: kiểm tra phiên điểm danh
    // -------------------------------------------------------------------------

    const preloadedCache = this.cacheStore
      ? await this.readCheckInCache(
          dto.sessionId,
          userId,
          dto.device.deviceId,
          dto.device.platform,
        )
      : undefined;
    const session =
      await this.attendanceSessionsService.findCachedByIdForCheckIn(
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
    if (
      session.status !== 'open' ||
      now < session.openAt ||
      now > session.closeAt
    ) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.SESSION_NOT_OPEN,
        message:
          'Phiên điểm danh hiện không mở hoặc đã hết thời gian điểm danh',
      });
    }

    if (!this.locationTimestampCheck.evaluate(dto.location, now).isValid) {
      throw new BadRequestException({
        code: AttendanceCheckInErrorCode.INVALID_LOCATION_TIMESTAMP,
        message: 'Vị trí GPS đã quá cũ hoặc thời gian thiết bị không hợp lệ',
      });
    }

    const bleAssessment = (
      this.dynamicBleBeaconService ?? new DynamicBleBeaconService()
    ).assess(session, dto.bleEvidence, now);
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
        idempotencyKey,
        requestHash,
        metadata: {
          ...(traceId ? { traceId } : {}),
          ble: {
            mode: bleAssessment.mode,
            status: bleAssessment.status,
            reason: bleAssessment.reason ?? null,
            bluetoothEnabled: dto.bleEvidence?.bluetoothEnabled ?? false,
            detected: dto.bleEvidence?.detected ?? false,
            expectedFloor: bleAssessment.expectedFloor,
            detectedFloor: bleAssessment.detectedFloor,
            rssi: bleAssessment.rssi,
            rssiThreshold: bleAssessment.rssiThreshold,
            sessionShortIdValid: bleAssessment.sessionShortIdValid,
            rollingTokenValid: bleAssessment.rollingTokenValid,
            scanDurationMs: bleAssessment.scanDurationMs,
            advertisementType: dto.bleEvidence?.advertisementType ?? null,
          },
        },
      }),
      this.attendanceRecordsService.getBySessionAndUser(
        dto.sessionId,
        userId,
      ),
    ]);

    if (attempt.replayResult) return attempt.replayResult;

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

    if (!this.deviceBindingService) {
      throw new Error('DeviceBindingService is required for check-in');
    }
    const binding = await this.deviceBindingService.ensureBinding({
      userId,
      deviceId: dto.device.deviceId,
      platform: dto.device.platform,
      model: dto.device.model,
      cachedBindingDeviceId: preloadedCache?.bindingDeviceId,
      cachedTrustStatus: preloadedCache?.deviceTrust,
    });
    if (binding.databaseRead) {
      await this.attendanceSessionsService.recordCheckInDatabaseRead();
    }
    if (!binding.allowed) {
      await this.attemptRepository.completeAttempt(
        attempt.attemptId,
        'REJECTED',
        [binding.reason],
      );
      return {
        status: 'REJECTED',
        reasons: [binding.reason],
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
              select: {
                trustStatus: true,
                trustedPermanentlyAt: true,
              },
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
    const isLoadTestToken =
      attestationService.isAuthorizedLoadTestToken(integrityToken);
    // Trong chế độ load test với token đã được cho phép, bỏ qua truy vấn DB kiểm tra ngoại lệ 1 lần để giữ hot path đọc hoàn toàn từ Redis.
    const shouldLookupTrustedException =
      deviceTrustStatus === 'TRUSTED' && !isLoadTestToken;
    const trustedException = shouldLookupTrustedException
      ? await this.prisma.registeredDevice.findUnique({
          where: {
            userId_deviceId: { userId, deviceId: dto.device.deviceId },
          },
          select: {
            id: true,
            trustedExceptionSessionId: true,
            trustedExceptionExpiresAt: true,
            trustedExceptionReason: true,
            trustedExceptionUsedAt: true,
            trustedPermanentlyAt: true,
          },
        })
      : null;
    if (shouldLookupTrustedException) {
      await this.attendanceSessionsService.recordCheckInDatabaseRead();
    }
    const trustedExceptionEligible = Boolean(
      trustedException &&
      trustedException.trustedExceptionSessionId === dto.sessionId &&
      trustedException.trustedExceptionExpiresAt &&
      trustedException.trustedExceptionExpiresAt > now &&
      trustedException.trustedExceptionUsedAt === null &&
      trustedException.trustedExceptionReason?.trim(),
    );
    const permanentlyTrusted = Boolean(trustedException?.trustedPermanentlyAt);
    const effectiveDeviceTrustStatus =
      deviceTrustStatus === 'TRUSTED' &&
      !trustedExceptionEligible &&
      !permanentlyTrusted
        ? 'UNVERIFIED'
        : deviceTrustStatus;

    const nonce = dto.integrity?.nonce;
    const nonceValue =
      typeof nonce === 'string' && nonce.length > 0 ? nonce : undefined;
    const challengeService = this.deviceAttestationChallengeService;
    const registeredAppAttestKey = preloadedCache?.appAttestKey;
    const appAttestProof: AppAttestProof | undefined =
      dto.device.platform === 'ios'
        ? {
            keyId: dto.integrity.appAttestKeyId,
            assertion: dto.integrity.appAttestAssertion,
            registeredKeyId: registeredAppAttestKey?.keyId,
            registeredPublicKeyPem: registeredAppAttestKey?.publicKeyPem,
            registeredCounter: registeredAppAttestKey?.counter,
          }
        : undefined;
    let attestation: DeviceAttestationResult =
      isLoadTestToken ||
      (nonceValue !== undefined && challengeService !== undefined)
        ? await attestationService.verify(
            dto.device.platform,
            integrityToken,
            nonce,
            appAttestProof,
          )
        : {
            isValid: false,
            verdict: 'ATTESTATION_CHALLENGE_INVALID',
            reasons: ['ATTESTATION_CHALLENGE_INVALID'],
          };

    const isTrustedDevice = trustedExceptionEligible && !permanentlyTrusted;
    const isPermanentlyTrustedDevice =
      permanentlyTrusted && effectiveDeviceTrustStatus === 'TRUSTED';
    let challengeConsumed = false;
    if (
      (dto.device.platform === 'android' || dto.device.platform === 'ios') &&
      !isLoadTestToken &&
      (attestation.isValid ||
        attestation.verdict === 'EXPO_GO_DEMO_ATTESTATION_BYPASSED' ||
        isTrustedDevice ||
        isPermanentlyTrustedDevice)
    ) {
      challengeConsumed =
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

    if (dto.device.platform === 'ios' && attestation.isValid) {
      const counterConsumed =
        attestation.keyId !== undefined &&
        attestation.counter !== undefined &&
        this.appAttestRegistrationService !== undefined &&
        (await this.appAttestRegistrationService.consumeAssertionCounter(
          userId,
          dto.device.deviceId,
          attestation.keyId,
          attestation.counter,
        ));
      if (!counterConsumed) {
        attestation = {
          isValid: false,
          verdict: 'APP_ATTEST_COUNTER_REPLAY',
          reasons: ['APP_ATTEST_COUNTER_REPLAY'],
        };
      }
    }

    const isDemoAttestationBypassed =
      attestation.verdict === 'EXPO_GO_DEMO_ATTESTATION_BYPASSED';

    await this.attemptRepository.setAttestationResult(attempt.attemptId, {
      provider: dto.device.platform === 'ios' ? 'APP_ATTEST' : 'PLAY_INTEGRITY',
      verdict: attestation.verdict,
      reasons: attestation.reasons,
    });

    if (
      dto.device.platform !== 'android' &&
      dto.device.platform !== 'ios' &&
      !isLoadTestToken
    ) {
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
        preloadedCache ? { raw: preloadedCache.lecturerAnchor } : undefined,
      );

    if (
      !attestation.isValid &&
      ['DEVICE_ROOTED', 'EMULATOR_DETECTED'].includes(attestation.verdict)
    ) {
      await this.attemptRepository.completeAttempt(
        attempt.attemptId,
        'REJECTED',
        ['DEVICE_BLOCKED'],
      );
      return { status: 'REJECTED', reasons: ['DEVICE_BLOCKED'] };
    }

    if (effectiveDeviceTrustStatus === 'BLOCKED') {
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

    const qrTokenVerified =
      dto.qrToken !== undefined &&
      this.dynamicQrService?.verify(dto.qrToken, dto.sessionId) === true;
    const blePolicy = resolveBleCheckInPolicy({
      gpsStatus: validation.status,
      gpsReasons: validation.reasons,
      ble: bleAssessment,
      bleEvidenceDetected: dto.bleEvidence?.detected === true,
      qrTokenVerified,
      locationAccuracy: dto.location.accuracy,
    });
    const reasons: AttendanceCheckInReason[] = blePolicy.reasons;
    const validationStatus = blePolicy.status;

    let trustedExceptionConsumed = false;
    const attestationCanBeWaived =
      isTrustedDevice &&
      !attestation.isValid &&
      !isDemoAttestationBypassed &&
      challengeConsumed &&
      validationStatus !== 'REJECTED' &&
      TRUSTED_EXCEPTION_WAIVABLE_VERDICTS.has(attestation.verdict);
    if (attestationCanBeWaived && trustedException) {
      trustedExceptionConsumed = await this.prisma.$transaction(
        async (transaction) => {
          const result = await transaction.registeredDevice.updateMany({
            where: {
              id: trustedException.id,
              trustStatus: 'TRUSTED',
              trustedExceptionSessionId: dto.sessionId,
              trustedExceptionExpiresAt: { gt: now },
              trustedExceptionUsedAt: null,
            },
            data: {
              trustStatus: 'UNVERIFIED',
              trustedExceptionUsedAt: now,
              trustedPermanentlyAt: null,
            },
          });
          if (result.count !== 1) {
            return false;
          }
          await transaction.auditLog.create({
            data: {
              actorUserId: userId,
              action: 'DEVICE_TRUST_EXCEPTION_USED',
              entityType: 'RegisteredDevice',
              entityId: String(trustedException.id),
              metadata: {
                sessionId: dto.sessionId,
                reason: trustedException.trustedExceptionReason,
                verdict: attestation.verdict,
              },
            },
          });
          return true;
        },
      );
      if (trustedExceptionConsumed) {
        await this.cacheStore?.set(
          deviceTrustCacheKey(userId, dto.device.deviceId),
          'UNVERIFIED',
          { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
        );
      }
    }

    // Thiết bị đã duyệt tin cậy vĩnh viễn được phép qua khi attestation không đạt
    // (như REQUEST_DETAILS_INVALID), vẫn giữ kiểm tra GPS/BLE/root/emulator/replay/nonce.
    const permanentTrustAttestationWaived =
      isPermanentlyTrustedDevice &&
      !attestation.isValid &&
      !isDemoAttestationBypassed &&
      challengeConsumed &&
      validationStatus !== 'REJECTED' &&
      !PERMANENT_TRUST_NON_WAIVABLE_VERDICTS.has(attestation.verdict);
    const attestationWaived =
      trustedExceptionConsumed || permanentTrustAttestationWaived;

    let finalStatus: 'VALID' | 'REVIEW' =
      validationStatus === 'VALID' &&
      (attestation.isValid || isDemoAttestationBypassed || attestationWaived) &&
      (effectiveDeviceTrustStatus !== 'UNVERIFIED' ||
        trustedExceptionConsumed ||
        isLoadTestToken)
        ? 'VALID'
        : 'REVIEW';

    // Phát hiện di chuyển bất thường (teleport) giữa 2 lần check-in liên tiếp mà không phát sinh query PostgreSQL.
    if (
      validationStatus !== 'REJECTED' &&
      !isLoadTestToken &&
      this.redisService?.get
    ) {
      const impossibleTravel = await this.isImpossibleTravel(
        userId,
        dto.location.latitude,
        dto.location.longitude,
        checkedInAt.getTime(),
      );
      if (impossibleTravel) {
        finalStatus = 'REVIEW';
        reasons.push('IMPOSSIBLE_TRAVEL');
      }
    }
    if (finalStatus === 'VALID' && blePolicy.indoorQrOverride) {
      reasons.push('INDOOR_QR_VERIFIED');
    }
    if (isDemoAttestationBypassed) {
      reasons.push('EXPO_GO_DEMO_ATTESTATION_BYPASSED');
    } else if (!attestation.isValid && attestationWaived) {
      reasons.push(
        'DEVICE_ATTESTATION_FAILED',
        'DEVICE_ATTESTATION_WAIVED_BY_ADMIN',
      );
    } else if (!attestation.isValid) {
      reasons.push('DEVICE_ATTESTATION_FAILED');
    }
    if (effectiveDeviceTrustStatus === 'UNVERIFIED' && !isLoadTestToken) {
      reasons.push('DEVICE_UNVERIFIED');
    }

    if (validationStatus === 'REJECTED') {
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
        reasons: asNonEmptyReasons(reasons),
      };
    }

    // Ghi nhận điểm danh thành công (VALID hoặc REVIEW)
    const durableRecord = {
      sessionId: dto.sessionId,
      userId,
      status: finalStatus === 'VALID' ? 'present' : 'absent',
      deviceId: dto.device.deviceId,
      checkedInAt: finalStatus === 'VALID' ? checkedInAt : null,
      latitude: finalStatus === 'VALID' ? dto.location.latitude : null,
      longitude: finalStatus === 'VALID' ? dto.location.longitude : null,
      accuracy: finalStatus === 'VALID' ? dto.location.accuracy : null,
      distanceMeters:
        finalStatus === 'VALID' ? (validation.distance ?? null) : null,
      updatedBy: finalStatus === 'VALID' ? userId : null,
      reasons,
    } as const;

    monitoring.recordCheckInOutcome(
      finalStatus === 'VALID' ? 'VALID' : 'REVIEW',
    );
    await Promise.all([
      this.attemptRepository.completeAttempt(
        attempt.attemptId,
        finalStatus === 'VALID' ? 'APPROVED' : 'REVIEW',
        reasons,
        durableRecord,
      ),
    ]);
    try {
      await this.deviceUsageRepository.markUsed(
        dto.sessionId,
        dto.device.deviceId,
      );
    } catch (error) {
      this.logger.warn(
        `Check-in ${attempt.attemptId} is durable but its Redis live buffer could not be updated: ${(error as Error).message}`,
      );
    }

    if (finalStatus === 'VALID') {
      if (!isLoadTestToken && this.redisService?.set) {
        try {
          await this.redisService.set(
            lastCheckInLocationKey(userId),
            JSON.stringify({
              lat: dto.location.latitude,
              lng: dto.location.longitude,
              ts: checkedInAt.getTime(),
            }),
            { ttlSec: LAST_LOCATION_TTL_SECONDS },
          );
        } catch (error) {
          this.logger.warn(
            `Unable to update last check-in location cache for user ${userId}: ${(error as Error).message}`,
          );
        }
      }
      return {
        status: 'VALID',
      };
    }

    return {
      status: 'REVIEW',
      reasons: asNonEmptyReasons(reasons),
    };
  }

  private async isImpossibleTravel(
    userId: number,
    latitude: number,
    longitude: number,
    timestampMs: number,
  ): Promise<boolean> {
    try {
      const raw = await this.redisService?.get(lastCheckInLocationKey(userId));
      if (!raw) return false;
      const previous = JSON.parse(raw) as {
        lat?: unknown;
        lng?: unknown;
        ts?: unknown;
      };
      if (
        typeof previous.lat !== 'number' ||
        typeof previous.lng !== 'number' ||
        typeof previous.ts !== 'number'
      ) {
        return false;
      }
      const elapsedSeconds = (timestampMs - previous.ts) / 1000;
      if (elapsedSeconds <= 0) return false;
      const distanceMeters = haversineDistanceMeters(
        previous.lat,
        previous.lng,
        latitude,
        longitude,
      );
      return (
        distanceMeters > IMPOSSIBLE_TRAVEL_MIN_DISTANCE_METERS &&
        distanceMeters / elapsedSeconds > IMPOSSIBLE_TRAVEL_MAX_SPEED_MPS
      );
    } catch {
      return false;
    }
  }

  private async readCheckInCache(
    sessionId: number,
    userId: number,
    deviceId: string,
    platform: string,
  ): Promise<{
    sessionContext: string | null;
    lecturerAnchor: string | null;
    deviceTrust: string | null;
    rosterWarmed: boolean;
    bindingDeviceId: string | null;
    appAttestKey: CachedAppAttestKey | null;
  }> {
    const commands: RedisPipelineReadCommand[] = [
      { type: 'get', key: attendanceSessionCacheKey(sessionId) },
      { type: 'get', key: lecturerVerificationCacheKey(sessionId) },
      { type: 'get', key: deviceTrustCacheKey(userId, deviceId) },
      { type: 'get', key: deviceTrustWarmCacheKey(userId) },
      { type: 'get', key: deviceBindingCacheKey(userId) },
    ];
    // Khi redis-cache tách riêng, đọc 5 key cache thuần từ redis-cache;
    // key App Attest (iOS) giữ ở Redis chính để tránh lệch read/write.
    const sameStore = !this.redisCacheService || !this.redisService || !this.redisCacheService.isDedicatedCache;
    let values: Array<string | null | number>;
    let appAttestRaw: string | null = null;

    if (sameStore) {
      values = await this.cacheStore!.pipelineRead(
        platform === 'ios'
          ? [
              ...commands,
              { type: 'get', key: appAttestCacheKey(userId, deviceId) },
            ]
          : commands,
      );
      if (platform === 'ios') {
        const raw = values[5];
        if (raw !== null && typeof raw !== 'string') {
          throw new Error(
            'Redis returned a non-string value for a check-in cache read',
          );
        }
        appAttestRaw = raw;
      }
    } else {
      const [cacheValues, primaryAppAttest] = await Promise.all([
        this.cacheStore!.pipelineRead(commands),
        platform === 'ios'
          ? this.redisService!.get(appAttestCacheKey(userId, deviceId))
          : Promise.resolve(null),
      ]);
      values = cacheValues;
      appAttestRaw = primaryAppAttest;
    }

    const strings = values.slice(0, 5).map((value) => {
      if (value !== null && typeof value !== 'string') {
        throw new Error(
          'Redis returned a non-string value for a check-in cache read',
        );
      }
      return value;
    });

    return {
      sessionContext: strings[0],
      lecturerAnchor: strings[1],
      deviceTrust: strings[2],
      rosterWarmed: strings[3] !== null,
      bindingDeviceId: strings[4],
      appAttestKey:
        platform === 'ios' ? this.parseCachedAppAttestKey(appAttestRaw) : null,
    };
  }

  private parseCachedAppAttestKey(
    raw: string | null,
  ): CachedAppAttestKey | null {
    if (raw === null) return null;
    let value: unknown;
    try {
      value = JSON.parse(raw) as unknown;
    } catch (error) {
      throw new Error('Redis contains invalid App Attest key cache data', {
        cause: error,
      });
    }
    if (
      typeof value !== 'object' ||
      value === null ||
      !('keyId' in value) ||
      typeof value.keyId !== 'string' ||
      !('publicKeyPem' in value) ||
      typeof value.publicKeyPem !== 'string' ||
      !('counter' in value) ||
      typeof value.counter !== 'number' ||
      !Number.isSafeInteger(value.counter) ||
      value.counter < 0
    ) {
      throw new Error('Redis contains invalid App Attest key cache data');
    }
    return {
      keyId: value.keyId,
      publicKeyPem: value.publicKeyPem,
      counter: value.counter,
    };
  }
}
