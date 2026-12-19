import {
  authorize,
  authorizeRecords,
  requireReview,
} from '../permissions/policy';
import { Inject, Injectable } from '@nestjs/common';

import { RecordsService } from '../records/records.service';
import type {
  RequestReviewInput,
  RequestReviewResult,
  ReviewHistoryEntry,
  ResolveReviewResult,
} from './review.model';
import type { IReviewHistoryRepository } from './review-history.repository';
import { REVIEW_HISTORY_REPOSITORY } from './review-history.repository.token';
import type { IReviewRepository } from './review.repository';
import { REVIEW_REPOSITORY } from './review.repository.token';

@Injectable()
export class ReviewsService {
  constructor(
    @Inject(REVIEW_REPOSITORY)
    private readonly reviewRepository: IReviewRepository,
    @Inject(REVIEW_HISTORY_REPOSITORY)
    private readonly reviewHistoryRepository: IReviewHistoryRepository,
    private readonly recordsService: RecordsService,
  ) {}

  noteFollowUp(
    sessionId: number,
    userId: number,
    fingerprint: string,
    closeAt: Date,
  ) {
    return this.reviewRepository.noteFollowUp(
      sessionId,
      userId,
      fingerprint,
      closeAt,
    );
  }

  async requestReview(input: RequestReviewInput): Promise<RequestReviewResult> {
    authorize('attendance.checkin', input.userId);
    const before = await this.recordsService.getBySessionAndUser(
      input.sessionId,
      input.userId,
    );
    const beforeFailure = this.getRequestFailure(before);
    if (beforeFailure) return beforeFailure;

    await this.reviewRepository.upsert(
      {
        sessionId: input.sessionId,
        userId: input.userId,
        reasons: [...input.reasons],
        device: input.device,
        createdAt: input.createdAt,
      },
      input.expiresAt,
    );

    // Re-read sau khi ghi để tự dọn candidate nếu một check-in VALID hoặc
    // quyết định khác đã khóa record trong lúc request review đang chạy.
    const after = await this.recordsService.getBySessionAndUser(
      input.sessionId,
      input.userId,
    );
    const afterFailure = this.getRequestFailure(after);
    if (afterFailure) {
      await this.reviewRepository.delete(input.sessionId, input.userId);
      return afterFailure;
    }

    return 'requested';
  }

  async hasPendingReview(sessionId: number, userId: number): Promise<boolean> {
    return !!(await this.reviewRepository.find(sessionId, userId));
  }

  async findBySession(sessionId: number) {
    await authorizeRecords(sessionId, [
      'review.read',
      'session.read',
      'session.live',
      'record.read',
    ]);
    return this.reviewRepository.findBySession(sessionId);
  }

  async removeCandidate(sessionId: number, userId: number): Promise<void> {
    await this.reviewRepository.delete(sessionId, userId);
  }

  async updateSessionExpiry(sessionId: number, expiresAt: Date): Promise<void> {
    await this.reviewRepository.updateSessionExpiry(sessionId, expiresAt);
  }

  async clearSession(sessionId: number): Promise<void> {
    await this.reviewRepository.clearSession(sessionId);
  }

  recordHistory(entry: ReviewHistoryEntry): Promise<void> {
    return this.reviewHistoryRepository.record(entry);
  }

  findHistoryByResolver(resolverId: number) {
    authorize('review.history', resolverId);
    return this.reviewHistoryRepository.findByResolver(resolverId);
  }

  async resolveReview(
    sessionId: number,
    userId: number,
    decision: 'approve' | 'reject',
    resolverId: number,
    trustDeviceReviewId?: string,
    reason?: string,
    reviewId?: string,
    confirmedInPerson?: boolean,
  ): Promise<ResolveReviewResult> {
    requireReview(sessionId, userId, resolverId, !!trustDeviceReviewId);
    const candidate = await this.reviewRepository.find(sessionId, userId);
    if (
      !candidate ||
      (reviewId !== undefined &&
        reviewId !==
          (candidate.device?.reviewId ?? candidate.createdAt.toISOString()))
    )
      return { status: 'not-requested' };
    if (
      trustDeviceReviewId &&
      (decision !== 'approve' ||
        !candidate.reasons.includes('DEVICE_UNVERIFIED') ||
        candidate.device?.reviewId !== trustDeviceReviewId)
    ) {
      return { status: 'not-requested' };
    }

    const result = await this.recordsService.resolveReviewRecord(
      sessionId,
      userId,
      decision,
      resolverId,
      candidate.createdAt,
      candidate.device,
      {
        reasons: candidate.reasons,
        reason,
        reviewId,
        confirmedInPerson: decision === 'approve' && confirmedInPerson === true,
      },
    );
    if (result.status !== 'resolved') return result;

    try {
      await this.reviewRepository.delete(sessionId, userId);
    } catch {
      // Record đã resolve; candidate chỉ là dữ liệu tạm và sẽ tự hết hạn.
    }

    return {
      ...result,
      candidate,
    };
  }

  private getRequestFailure(
    record: Awaited<ReturnType<RecordsService['getBySessionAndUser']>>,
  ): Exclude<RequestReviewResult, 'requested'> | null {
    if (!record) return 'record-missing';
    if (record.status === 'present') return 'already-present';
    if (record.status !== 'absent' || record.updateBy !== null) return 'locked';

    return null;
  }
}
