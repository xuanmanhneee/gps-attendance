import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';
import type { Account } from './account.model';
import type { AuthenticatedUser } from '#auth/types/authenticated-user.type';

export interface IAccountRepository {
  findActiveUsers(
    sessionIds: string[],
  ): Promise<(AuthenticatedUser & { sid: string })[]>;
  findAccess(
    userId: number,
    ctx?: ITransactionContext,
  ): Promise<AuthenticatedUser | undefined>;

  findById(id: number, ctx?: ITransactionContext): Promise<Account | undefined>;

  findByUsername(
    username: string,
    ctx?: ITransactionContext,
  ): Promise<Account | undefined>;

  findByUserId(
    userId: number,
    ctx?: ITransactionContext,
  ): Promise<Account | undefined>;

  create(
    data: {
      userId: number;
      username: string;
      passwordHash: string;
    },
    ctx?: ITransactionContext,
  ): Promise<Account>;
}
