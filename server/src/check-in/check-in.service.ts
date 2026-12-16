import { verifyQr } from '../sessions/dynamic-qr.service';
import { randomUUID } from 'node:crypto';
import { DeviceTrustService } from '../device-trust/device-trust.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import {
  AttendanceReviewDecision,
  AttendanceReviewErrorCode,
  AttendanceReviewCandidateResponse,
  AttendanceReviewHistoryResponse,
  AttendanceSessionErrorCode,
  CheckInChallengeResponse,
  CheckInResponse,
} from '@gps-attendance/shared';

import { SessionsService } from '../sessions/sessions.service';
import { CheckInValidationService } from '../check-in-validation/check-in-validation.service';
import { RecordsService } from '../records/records.service';
import { UsersService } from '../users/users.service';
import { LOGGER_FACTORY } from '../common/logging/logger.token';
import { track } from '../audit-log/request-activity';
import { RiskService } from '../risk/risk.service';
import type { ILoggerFactory } from '../common/logging/logger.factory';
import type { ILogger } from '../common/logging/logger.interface';
import { CheckInRequestDto } from './attendance-check-in.dto';
import { AttemptCheck } from './checks/attempt.check';
import { CHALLENGE_TTL_SEC } from './signals/challenge.service';
import { CheckInSignalsService } from './signals/check-in-signals.service';
import { ReviewsService } from '../reviews/reviews.service';
import { REVIEW_RESOLUTION_WINDOW_MS } from '../reviews/attendance-review.constants';

@Injectable()
export class CheckInService {
  private readonly logger: ILogger;

  constructor(
    private readonly sessionsService: SessionsService,
    private readonly checkInValidationService: CheckInValidationService,
    private readonly recordsService: RecordsService,
    private readonly reviewsService: ReviewsService,
    private readonly attemptCheck: AttemptCheck,
    private readonly usersService: UsersService,
    @Inject(LOGGER_FACTORY) loggerFactory: ILoggerFactory,
    private readonly signals: CheckInSignalsService,
    private readonly devices: DeviceTrustService,
    private readonly risk: RiskService,
  ) {
    this.logger = loggerFactory.create(CheckInService.name);
  }

  /** Chữ ký thiết bị luôn cần nonce, kể cả khi tắt attestation. */
  async issueChallenge(
    sessionId: number,
    userId: number,
  ): Promise<CheckInChallengeResponse> {
    const session = await this.sessionsService.findById(sessionId);
    if (session.status !== 'open') {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Phiên điểm danh hiện không mở',
      });
    }
    const record = await this.recordsService.getBySessionAndUser(
      sessionId,
      userId,
    );
    if (!record) {
      throw new BadRequestException({
        code: AttendanceReviewErrorCode.USER_NOT_IN_SESSION,
        message: 'User không thuộc session này',
      });
    }

    return {
      userId,
      nonce: await this.signals.issueChallenge(userId, sessionId),
      expiresInSec: CHALLENGE_TTL_SEC,
    };
  }

  async checkIn(
    dto: CheckInRequestDto,
    userId: number,
  ): Promise<CheckInResponse> {
    const checkedInAt = new Date();
    const session = await this.sessionsService.findById(dto.sessionId);

    if (session.status !== 'open') {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Phiên điểm danh hiện không mở',
      });
    }

    const record = await this.recordsService.getBySessionAndUser(
      dto.sessionId,
      userId,
    );
    if (!record) {
      throw new BadRequestException({
        code: AttendanceReviewErrorCode.USER_NOT_IN_SESSION,
        message: 'User không thuộc session này',
      });
    }
    track({ member: true });
    if (dto.qrToken !== undefined && !verifyQr(dto.qrToken, dto.sessionId)) {
      return { status: 'REJECTED', reasons: ['INVALID_QR'] };
    }
    if (record.status === 'present') {
      throw new ConflictException({
        code: AttendanceReviewErrorCode.ALREADY_CHECKED_IN,
        message: 'Đã điểm danh rồi',
      });
    }
    if (record.updateBy !== null) {
      throw new ConflictException({
        code: AttendanceReviewErrorCode.RECORD_LOCKED,
        message: 'Kết quả điểm danh đã được giảng viên chốt',
      });
    }

    const attempt = await this.attemptCheck.evaluate({
      sessionId: dto.sessionId,
      userId,
    });
    if (attempt.isTooMany) {
      return { status: 'REJECTED', reasons: ['TOO_MANY_ATTEMPTS'] };
    }

    const collected = await this.signals.collect({
      userId,
      sessionId: dto.sessionId,
      device: dto.device,
      integrity: dto.integrity,
      location: dto.location,
    });
    if (!collected.ok) {
      return { status: 'REJECTED', reasons: [collected.reason] };
    }

    let validation = this.checkInValidationService.validate({
      session,
      userId,
      checkedInAt,
      location: dto.location,
      device: dto.device,
      signals: collected.signals,
      qrVerified: !!dto.qrToken,
    });
    if (validation.status === 'REJECTED') {
      return { status: 'REJECTED', reasons: validation.reasons };
    }

    if ((await this.risk.score(userId)) >= 40) {
      validation = {
        status: 'REVIEW',
        reasons: [
          'RISK_REVIEW',
          ...(validation.status === 'REVIEW' ? validation.reasons : []),
        ],
      };
    }

    // Ghi nhận thiết bị cho cả VALID lẫn REVIEW. Lỗi Redis ở đây không được làm
    // hỏng điểm danh: đây chỉ là tín hiệu phụ cho các lần sau.
    try {
      await this.signals.remember(collected.fingerprint, userId);
    } catch (error) {
      this.logger.error(
        `Ghi lịch sử thiết bị thất bại: userId=${userId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }

    // Phiên có thể vừa bị đóng trong lúc chờ xác thực thiết bị.
    const current = await this.sessionsService.findById(dto.sessionId);
    if (current.status !== 'open')
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Phiên đã đóng',
      });
    if (validation.status === 'REVIEW') {
      const reviewResult = await this.reviewsService.requestReview({
        sessionId: dto.sessionId,
        userId,
        reasons: validation.reasons,
        device: {
          registeredDeviceId: collected.registeredDeviceId,
          fingerprint: collected.fingerprint,
          model: dto.device.model,
          reviewId: randomUUID(),
        },
        createdAt: checkedInAt,
        expiresAt: new Date(
          current.closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS,
        ),
      });

      if (reviewResult === 'already-present') {
        throw new ConflictException({
          code: AttendanceReviewErrorCode.ALREADY_CHECKED_IN,
          message: 'Đã điểm danh rồi',
        });
      }
      if (reviewResult === 'record-missing') {
        throw new BadRequestException({
          code: AttendanceReviewErrorCode.USER_NOT_IN_SESSION,
          message: 'User không thuộc session này',
        });
      }
      if (reviewResult === 'locked') {
        throw new ConflictException({
          code: AttendanceReviewErrorCode.RECORD_LOCKED,
          message: 'Kết quả điểm danh đã được giảng viên chốt',
        });
      }

      return { status: 'REVIEW', reasons: validation.reasons };
    }

    const deviceTtlSeconds = Math.max(
      3600,
      Math.ceil((current.closeAt.getTime() - Date.now()) / 1000) + 600,
    );
    const commit = await this.recordsService.markPresent(
      {
        sessionId: dto.sessionId,
        userId,
        checkedInAt,
        latitude: dto.location.latitude,
        longitude: dto.location.longitude,
        accuracy: dto.location.accuracy,
        updateBy: userId,
      },
      collected.fingerprint,
      deviceTtlSeconds,
    );

    if (commit === 'device-used') {
      return { status: 'REJECTED', reasons: ['DUPLICATE_DEVICE'] };
    }
    if (commit === 'already-present') {
      throw new ConflictException({
        code: AttendanceReviewErrorCode.ALREADY_CHECKED_IN,
        message: 'Đã điểm danh rồi',
      });
    }
    if (commit === 'record-missing') {
      throw new BadRequestException({
        code: AttendanceReviewErrorCode.USER_NOT_IN_SESSION,
        message: 'User không thuộc session này',
      });
    }
    if (commit === 'locked') {
      throw new ConflictException({
        code: AttendanceReviewErrorCode.RECORD_LOCKED,
        message: 'Kết quả điểm danh đã được giảng viên chốt',
      });
    }
    if (commit === 'session-flushing') {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Phiên điểm danh đã đóng',
      });
    }

    try {
      await this.reviewsService.removeCandidate(dto.sessionId, userId);
    } catch (error) {
      // Điểm danh VALID đã commit; không báo thất bại giả nếu cleanup candidate
      // tạm lỗi. Candidate có TTL và record đã khóa nên không thể được duyệt lại.
      this.logger.error(
        `Xoá review candidate sau VALID thất bại: sessionId=${dto.sessionId}, userId=${userId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }

    return { status: 'VALID' };
  }

  async listReviewCandidates(
    sessionId: number,
    lecturerId: number,
  ): Promise<AttendanceReviewCandidateResponse[]> {
    const session = await this.assertReviewOwner(sessionId, lecturerId);
    if (session.status === 'cancelled') {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Phiên điểm danh đã bị huỷ',
      });
    }

    const records = await this.reviewsService.findBySession(sessionId);
    const users = await this.usersService.findByIds(
      records.map((r) => r.userId),
    );
    const usersById = new Map(users.map((user) => [user.id, user]));

    return records.flatMap((record) => {
      const student = usersById.get(record.userId);
      if (!student) return [];
      return [
        {
          sessionId,
          userId: record.userId,
          student: {
            code: student.code,
            role: student.role,
            fullname: student.fullname,
          },
          reasons: record.reasons,
          ...(record.device &&
            record.reasons.includes('DEVICE_UNVERIFIED') && {
              device: {
                reviewId: record.device.reviewId,
                model: record.device.model,
                fingerprint: record.device.fingerprint,
              },
            }),
        },
      ];
    });
  }

  async listReviewHistory(
    resolverId: number,
  ): Promise<AttendanceReviewHistoryResponse[]> {
    const history = await this.reviewsService.findHistoryByResolver(resolverId);

    const [sessions, users] = await Promise.all([
      this.sessionsService.findByIds([
        ...new Set(history.map((item) => item.sessionId)),
      ]),
      this.usersService.findByIds([
        ...new Set(history.map((item) => item.userId)),
      ]),
    ]);
    const sessionsById = new Map(sessions.map((item) => [item.id, item]));
    const usersById = new Map(users.map((item) => [item.id, item]));

    return history.flatMap((item) => {
      const { sessionId, userId } = item;
      const session = sessionsById.get(sessionId);
      const student = usersById.get(userId);

      // Kiểm tra owner lần nữa để không trả audit cũ nếu dữ liệu lịch sử sai.
      if (!session || session.createdBy !== resolverId || !student) return [];

      return [
        {
          id: item.id,
          session: { id: session.id, title: session.title },
          student: {
            code: student.code,
            role: student.role,
            fullname: student.fullname,
          },
          decision: item.decision,
          reasons: item.reasons,
          reason: item.reason ?? null,
          resolvedAt: item.resolvedAt.toISOString(),
        },
      ];
    });
  }

  async resolveReview(
    sessionId: number,
    userId: number,
    decision: AttendanceReviewDecision,
    resolverId: number,
    reason?: string,
    trustDeviceReviewId?: string,
  ): Promise<void | { deviceTrusted: boolean }> {
    const session = await this.assertReviewOwner(sessionId, resolverId);
    const now = Date.now();
    if (
      session.status === 'cancelled' ||
      now < session.openAt.getTime() ||
      now > session.closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS
    ) {
      throw new BadRequestException({
        code: AttendanceReviewErrorCode.RESOLUTION_WINDOW_CLOSED,
        message: 'Đã ngoài thời gian chốt yêu cầu review',
      });
    }

    const result = await this.reviewsService.resolveReview(
      sessionId,
      userId,
      decision,
      resolverId,
      trustDeviceReviewId,
      reason,
    );
    if (result.status !== 'resolved') {
      this.throwForReviewMutationFailure(result.status);
      return;
    }

    const historyEntry = {
      sessionId,
      userId,
      resolverId,
      decision,
      reasons: result.candidate.reasons,
      reason,
      resolvedAt: result.record.updatedAt,
      previousStatus: result.previousStatus,
      resolvedStatus: result.record.status,
    };

    try {
      await this.reviewsService.recordHistory(historyEntry);
    } catch (error) {
      // Flush sẽ ghi lại quyết định từ snapshot Redis.
      this.logger.error(
        `Chưa ghi được lịch sử duyệt phiên ${sessionId}, người dùng ${userId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
    if (
      trustDeviceReviewId &&
      decision === 'approve' &&
      result.candidate.device
    ) {
      const { registeredDeviceId, fingerprint, reviewId } =
        result.candidate.device;
      try {
        await this.devices.trustFromReview(registeredDeviceId, resolverId, {
          userId,
          sessionId,
          fingerprint,
          reviewId,
        });
        return { deviceTrusted: true };
      } catch (error) {
        // Redis đã chốt lượt điểm danh. Báo riêng lỗi cấp quyền ở PostgreSQL.
        this.logger.error(
          `Không thể duyệt thiết bị cho review ${reviewId}`,
          String(error),
        );
        return { deviceTrusted: false };
      }
    }
  }

  private async assertReviewOwner(sessionId: number, userId: number) {
    const session = await this.sessionsService.findById(sessionId);
    if (session.createdBy !== userId) {
      throw new ForbiddenException({
        code: AttendanceSessionErrorCode.FORBIDDEN,
        message: 'Chỉ người tạo phiên mới được xử lý review',
      });
    }
    return session;
  }

  private throwForReviewMutationFailure(
    result: 'record-missing' | 'locked' | 'not-requested' | 'session-flushing',
  ): void {
    if (result === 'locked') {
      throw new ConflictException({
        code: AttendanceReviewErrorCode.RECORD_LOCKED,
        message: 'Kết quả điểm danh đã được chốt',
      });
    }
    if (result === 'record-missing') {
      throw new BadRequestException({
        code: AttendanceReviewErrorCode.USER_NOT_IN_SESSION,
        message: 'Không có record điểm danh trong phiên',
      });
    }
    if (result === 'session-flushing') {
      throw new ConflictException({
        code: AttendanceReviewErrorCode.RESOLUTION_WINDOW_CLOSED,
        message: 'Phiên điểm danh đang được chốt',
      });
    }
    throw new BadRequestException({
      code: AttendanceReviewErrorCode.CANDIDATE_NOT_FOUND,
      message: 'Không tìm thấy review candidate',
    });
  }
}
