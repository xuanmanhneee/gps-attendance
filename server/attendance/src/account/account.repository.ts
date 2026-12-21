import type { ITransactionContext } from '../common/unit-of-work/unit-of-work.interface';
import type {
  Account,
  AccountStatus,
  ManagedAccountDetail,
  ManagedAccountUpdate,
  AccountWithUser,
} from './account.model';

export interface IAccountRepository {
  findAll(): Promise<AccountWithUser[]>;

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
      mustChangePassword?: boolean;
    },
    ctx?: ITransactionContext,
  ): Promise<Account>;

  updateStatus(
    id: number,
    status: AccountStatus,
    actorUserId: number,
    note?: string,
    ctx?: ITransactionContext,
  ): Promise<{ account: Account; revokedJtis: string[] } | undefined>;

  updateManagedAccount(
    id: number,
    data: ManagedAccountUpdate,
    actorUserId: number,
  ): Promise<AccountWithUser | undefined>;

  resetPassword(
    id: number,
    passwordHash: string,
    actorUserId: number,
  ): Promise<{ account: Account; revokedJtis: string[] } | undefined>;

  findManagedDetails(id: number): Promise<ManagedAccountDetail | undefined>;

  revokeSession(
    accountId: number,
    sessionId: string,
    actorUserId: number,
  ): Promise<{ jti: string; userId: number } | undefined>;

  updatePasswordHash(
    id: number,
    passwordHash: string,
    ctx?: ITransactionContext,
  ): Promise<boolean>;

  updatePassword(
    id: number,
    passwordHash: string,
    mustChangePassword: boolean,
    ctx?: ITransactionContext,
  ): Promise<boolean>;
}
