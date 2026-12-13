/**
 * Kết quả xác minh bằng chứng toàn vẹn thiết bị/ứng dụng.
 *
 * - `valid`: bằng chứng hợp lệ và gắn đúng challenge.
 * - `invalid`: có bằng chứng nhưng sai/giả/không khớp challenge → từ chối.
 * - `unavailable`: thiết bị không cung cấp được (không hỗ trợ, thiếu token)
 *   → chuyển organizer duyệt, không tự coi là hợp lệ.
 * - `skipped`: xác minh đang tắt (INTEGRITY_MODE=off), không ảnh hưởng kết quả.
 */
export type IntegrityVerdict = 'valid' | 'invalid' | 'unavailable' | 'skipped';

export interface IntegrityVerifyInput {
  token: string | null;
  /** Challenge server đã cấp cho lần điểm danh này. */
  nonce: string;
  /**
   * SHA-256 của `serializeCheckInIntegrityInput` (dữ liệu điểm danh + nonce).
   * Verifier thật đối chiếu với requestHash trong bằng chứng để token không
   * gắn được sang vị trí hay thiết bị khác.
   */
  requestHash: string;
  userId: number;
  sessionId: number;
}

export interface IntegrityVerifier {
  /** Có cần challenge (nonce) trước khi điểm danh không. */
  readonly requiresChallenge: boolean;
  verify(input: IntegrityVerifyInput): Promise<IntegrityVerdict>;
}

export const INTEGRITY_VERIFIER = Symbol('INTEGRITY_VERIFIER');
