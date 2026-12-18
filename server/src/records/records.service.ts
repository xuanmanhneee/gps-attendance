import {
  authorize,
  authorizeAny,
  authorizeRecords,
  requireReview,
  current,
  sessionScope,
  hidden,
} from '../permissions/policy';
import { Inject, Injectable } from '@nestjs/common';

import { Correction, AttendanceRecord, MarkPresentInput } from './record.model';
import { LOGGER_FACTORY } from '../common/logging/logger.token';
import { ILogger } from '../common/logging/logger.interface';
import type { ILoggerFactory } from '../common/logging/logger.factory';
import type { IRecordRepository } from './record.repository';
import { RECORD_BUFFER, RECORD_REPOSITORY } from './record.token';
import type { IRecordBuffer, MarkPresentResult } from './record.buffer';

@Injectable()
export class RecordsService {
  private readonly logger: ILogger;
  constructor(
    @Inject(RECORD_REPOSITORY)
    private readonly recordRepository: IRecordRepository,

    @Inject(RECORD_BUFFER)
    private readonly recordBuffer: IRecordBuffer,

    @Inject(LOGGER_FACTORY)
    loggerFactory: ILoggerFactory,
  ) {
    this.logger = loggerFactory.create(RecordsService.name);
  }

  // Đẩy toàn bộ record của 1 session từ buffer (Redis) xuống Postgres,
  // rồi xoá buffer. Gọi bởi job 'attendance:flush' lúc session đóng.
  // beginSessionFlush chặn ghi mới và lấy snapshot nguyên tử: check-in hoặc
  // được đưa vào snapshot, hoặc bị từ chối trước khi server trả VALID.
  // Chỉ complete sau bulkUpsert để nếu Postgres lỗi, buffer vẫn còn cho job retry.
  async flushSessionToDb(
    sessionId: number,
  ): Promise<'persisted' | 'cancelled'> {
    const records = await this.recordBuffer.beginSessionFlush(sessionId);

    const result = await this.recordRepository.bulkUpsert(records, sessionId);
    if (result === 'cancelled') return result;
    await this.recordBuffer.completeSessionFlush(sessionId);

    this.logger.log(
      `Flushed ${records.length} record(s) xuống DB cho session ${sessionId}`,
    );
    return result;
  }

  // Xoá toàn bộ record trong buffer của 1 session — dùng khi session bị huỷ
  // giữa lúc đang mở, để tránh dữ liệu check-in dở dang bị lẫn vào lần flush
  // kế nếu job flush trót chạy trước khi bị cancel kịp.
  async clearSessionBuffer(sessionId: number): Promise<void> {
    // Không xóa quyết định chưa ghi được lịch sử khi hủy phiên.
    const records = await this.recordBuffer.beginSessionFlush(sessionId);
    if (records.some((record) => record.review)) {
      await this.recordRepository.saveReviews(records);
    }
    await this.recordBuffer.clearSession(sessionId);
    this.logger.warn(
      `Đã xoá buffer của session ${sessionId} do session bị huỷ`,
    );
  }

  // Tạo sẵn record 'absent' cho toàn bộ eligible user của 1 session.
  // Gọi bởi SessionsService lúc tạo session — đây là điểm duy nhất
  // domain Session được phép chạm vào dữ liệu Record, và phải đi qua service này,
  // không được gọi thẳng recordStore.
  async initializeForSession(
    sessionId: number,
    userIds: number[],
  ): Promise<void> {
    await this.recordRepository.saveRoster(sessionId, userIds);
    await this.recordBuffer.insertRecordsIfAbsent(
      userIds.map((userId) => ({
        sessionId,
        userId,
        status: 'absent' as const,
        checkedInAt: null,
        latitude: null,
        longitude: null,
        accuracy: null,
        updateBy: null,
      })),
    );

    this.logger.log(
      `Attendance records ensured: sessionId=${sessionId}, users=${userIds.length}, status=absent`,
    );
  }

  async correct(change: Correction) {
    const actor = authorize('record.correct', change.actorId);
    if (
      !(await current().repository.visible(
        change.sessionId,
        sessionScope(actor, 'record.correct'),
      ))
    )
      hidden();
    const result = await this.recordBuffer.correct(change);
    if (result === 'missing') return this.recordRepository.correct(change);
    return result === 'saved';
  }

  async markPresent(
    input: MarkPresentInput,
    deviceId: string,
    deviceTtlSeconds: number,
  ): Promise<MarkPresentResult> {
    authorize('attendance.checkin', input.userId);
    return this.recordBuffer.tryMarkPresentAndClaimDevice(
      input,
      deviceId,
      deviceTtlSeconds,
    );
  }

  resolveReviewRecord(
    sessionId: number,
    userId: number,
    decision: 'approve' | 'reject',
    resolverId: number,
    candidateCreatedAt: Date,
    device?: { fingerprint: string; reviewId: string },
    review?: AttendanceRecord['review'],
  ) {
    requireReview(sessionId, userId, resolverId);
    return this.recordBuffer.resolveReviewRecord(
      sessionId,
      userId,
      decision,
      resolverId,
      candidateCreatedAt,
      device,
      review,
    );
  }

  // Đọc buffer trước (dữ liệu mới nhất khi session đang mở), fallback sang
  // repository (Postgres) nếu buffer rỗng — trường hợp session đã đóng và
  // được flush, dữ liệu lúc này chỉ còn ở Postgres.
  async getBySessionAndUser(
    sessionId: number,
    userId: number,
  ): Promise<AttendanceRecord | null> {
    authorizeAny(['session.mine', 'notice.read', 'attendance.checkin'], userId);
    const buffered = await this.recordBuffer.getRecord(sessionId, userId);
    return buffered ?? this.recordRepository.getRecord(sessionId, userId);
  }

  async bufferedSessionIds(userId: number): Promise<number[]> {
    authorizeAny(['session.mine', 'notice.read'], userId);
    const records = await this.recordBuffer.findByUser(userId);
    return records.map((r) => r.sessionId);
  }

  async findBySessionId(sessionId: number): Promise<AttendanceRecord[]> {
    await authorizeRecords(sessionId, [
      'record.read',
      'session.read',
      'session.live',
      'review.read',
    ]);
    const buffered = await this.recordBuffer.findBySession(sessionId);
    return buffered.length > 0
      ? buffered
      : this.recordRepository.findBySession(sessionId);
  }

  // Khác 2 hàm trên: 1 user có thể có record vừa ở session đang mở (buffer)
  // vừa ở session đã đóng (repository) CÙNG LÚC — cần gộp cả 2, không phải
  // fallback đơn thuần.
  async findByUser(userId: number): Promise<AttendanceRecord[]> {
    authorize('session.mine', userId);
    const [buffered, persisted] = await Promise.all([
      this.recordBuffer.findByUser(userId),
      this.recordRepository.findByUser(userId),
    ]);

    const bufferedSessionIds = new Set(buffered.map((r) => r.sessionId));
    const persistedOnly = persisted.filter(
      (r) => !bufferedSessionIds.has(r.sessionId),
    );

    return [...buffered, ...persistedOnly];
  }
}
