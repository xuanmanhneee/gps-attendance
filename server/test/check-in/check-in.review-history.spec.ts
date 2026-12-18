import { authenticated } from '../security/actor';
import { CheckInService } from '../../src/check-in/check-in.service';

import {
  isReviewWindowOpen,
  REVIEW_RESOLUTION_WINDOW_MS,
} from '../../src/reviews/review.constants';

describe('CheckInService review resolution history', () => {
  it('dừng duyệt đúng thời điểm bắt đầu chốt kết quả', () => {
    const session = {
      openAt: new Date(0),
      closeAt: new Date(1000),
      status: 'closed' as const,
    };
    const end = session.closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS;
    expect(isReviewWindowOpen(session, end - 1)).toBe(true);
    expect(isReviewWindowOpen(session, end)).toBe(false);
    expect(
      isReviewWindowOpen({ ...session, status: 'cancelled' }, end - 1),
    ).toBe(false);
  });
  it('giữ quyết định thành công khi ghi history lỗi và log mã phiên', async () => {
    const logger = {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn(),
      verbose: jest.fn(),
    };
    const now = Date.now();
    const reviewService = {
      resolveReview: jest.fn().mockResolvedValue({
        status: 'resolved',
        previousStatus: 'absent',
        record: {
          sessionId: 1,
          userId: 2,
          status: 'present',
          updateBy: 99,
          updatedAt: new Date(now),
        },
        candidate: {
          sessionId: 1,
          userId: 2,
          reasons: ['LOW_CONFIDENCE_SCORE'],
          createdAt: new Date(now),
        },
      }),
      recordHistory: jest.fn().mockRejectedValue(new Error('db down')),
    };
    const service = authenticated(
      new CheckInService(
        {
          findById: jest.fn().mockResolvedValue({
            id: 1,
            createdBy: 99,
            status: 'open',
            openAt: new Date(now - 60_000),
            closeAt: new Date(now + 60_000),
          }),
        } as never,
        {} as never,
        {} as never,
        reviewService as never,
        {} as never,
        {} as never,
        { create: () => logger } as never,
        {} as never,
        {} as never,
        {} as never,
      ),
    );

    await expect(
      service.resolveReview(1, 2, 99, {
        decision: 'approve',
        reviewId: 'current',
        confirmedInPerson: true,
        reason: 'Đã xác nhận',
      }),
    ).resolves.toBeUndefined();
    expect(reviewService.recordHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 1,
        userId: 2,
        resolverId: 99,
        resolvedAt: new Date(now),
        decision: 'approve',
        reasons: ['LOW_CONFIDENCE_SCORE'],
        previousStatus: 'absent',
        resolvedStatus: 'present',
      }),
    );
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('phiên 1, người dùng 2'),
      expect.any(String),
    );
  });
});
