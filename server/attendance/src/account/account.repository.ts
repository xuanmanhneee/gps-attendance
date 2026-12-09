import type { ITransactionContext } from '../common/unit-of-work/unit-of-work.interface';
import type { Account } from './account.model';

export interface IAccountRepository {
  findById(id: number, ctx?: ITransactionContext): Promise<Account | undefined>;

  findByUsername(
    username: string,
    ctx?: ITransactionContext,
  ): Promise<Account | undefined>;

  findByUserId(
    userId: number,
    ctx?: ITransactionContext,
  ): Promise<Account | undefined>;

  findByGoogleId(
    googleId: string,
    ctx?: ITransactionContext,
  ): Promise<Account | undefined>;

  linkGoogleIdentity(userId: number, googleId: string): Promise<boolean>;

  create(
    data: {
      userId: number;
      username: string;
      passwordHash: string;
    },
    ctx?: ITransactionContext,
  ): Promise<Account>;

  updatePasswordHash(
    id: number,
    passwordHash: string,
    ctx?: ITransactionContext,
  ): Promise<boolean>;
}
