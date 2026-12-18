import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';

export interface IRefreshSessionRepository {
  create(
    accountId: number,
    tokenHash: string,
    expiresAt: Date,
    audience: string,
  ): Promise<string>;

  /** Đánh dấu thu hồi token còn hiệu lực; không làm gì nếu không tìm thấy. */
  revoke(tokenHash: string): Promise<void>;

  rotate(
    currentHash: string,
    nextHash: string,
    nextExpiresAt: Date,
    audience: string,
    ctx: ITransactionContext,
  ): Promise<{ accountId: number; sid: string } | undefined>;
}
