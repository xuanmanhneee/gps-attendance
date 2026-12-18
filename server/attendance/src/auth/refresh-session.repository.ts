import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';

export type RefreshRotationResult =
  | { status: 'rotated'; accountId: number }
  | { status: 'reuse-detected'; jtis: string[] }
  | { status: 'invalid' };

export interface IRefreshSessionRepository {
  create(
    input: {
      accountId: number;
      tokenHash: string;
      jti: string;
      familyId: string;
      expiresAt: Date;
    },
    ctx?: ITransactionContext,
  ): Promise<void>;

  rotate(
    input: {
      currentHash: string;
      currentJti: string;
      nextHash: string;
      nextJti: string;
      nextExpiresAt: Date;
    },
    ctx: ITransactionContext,
  ): Promise<RefreshRotationResult>;

  revokeFamilyByTokenHash(
    tokenHash: string,
    ctx: ITransactionContext,
  ): Promise<string[]>;

  revokeAllByAccountId(
    accountId: number,
    ctx: ITransactionContext,
  ): Promise<void>;
}
