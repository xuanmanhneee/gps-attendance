import type { ReviewCandidate } from './review.model';

export interface IReviewRepository {
  noteFollowUp(
    sessionId: number,
    userId: number,
    fingerprint: string,
    closeAt: Date,
  ): Promise<boolean>;
  upsert(candidate: ReviewCandidate, expiresAt: Date): Promise<void>;
  find(
    sessionId: number,
    userId: number,
  ): Promise<ReviewCandidate | null>;
  findBySession(sessionId: number): Promise<ReviewCandidate[]>;
  updateSessionExpiry(sessionId: number, expiresAt: Date): Promise<void>;
  delete(sessionId: number, userId: number): Promise<void>;
  clearSession(sessionId: number): Promise<void>;
}
