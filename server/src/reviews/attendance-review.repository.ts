import type { AttendanceReviewCandidate } from './attendance-review.model';

export interface IAttendanceReviewRepository {
  noteFollowUp(
    sessionId: number,
    userId: number,
    fingerprint: string,
    closeAt: Date,
  ): Promise<boolean>;
  upsert(candidate: AttendanceReviewCandidate, expiresAt: Date): Promise<void>;
  find(
    sessionId: number,
    userId: number,
  ): Promise<AttendanceReviewCandidate | null>;
  findBySession(sessionId: number): Promise<AttendanceReviewCandidate[]>;
  updateSessionExpiry(sessionId: number, expiresAt: Date): Promise<void>;
  delete(sessionId: number, userId: number): Promise<void>;
  clearSession(sessionId: number): Promise<void>;
}
