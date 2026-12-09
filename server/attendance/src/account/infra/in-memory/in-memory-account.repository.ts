import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';
import type { Account } from '../../account.model';
import type { IAccountRepository } from '../../account.repository';
import { mockAccounts } from '#common/mock-data/accounts.mock';

export class InMemoryAccountRepository implements IAccountRepository {
  private accounts = [...mockAccounts];

  async findById(
    id: number,
    _ctx?: ITransactionContext,
  ): Promise<Account | undefined> {
    return this.accounts.find((account) => account.id === id);
  }

  async findByUsername(
    username: string,
    _ctx?: ITransactionContext,
  ): Promise<Account | undefined> {
    return this.accounts.find((account) => account.username === username);
  }

  async findByUserId(
    userId: number,
    _ctx?: ITransactionContext,
  ): Promise<Account | undefined> {
    return this.accounts.find((account) => account.userId === userId);
  }

  findByGoogleId(googleId: string): Promise<Account | undefined> {
    return Promise.resolve(
      this.accounts.find((account) => account.googleId === googleId),
    );
  }

  linkGoogleIdentity(userId: number, googleId: string): Promise<boolean> {
    const account = this.accounts.find(
      (candidate) => candidate.userId === userId,
    );
    if (!account || (account.googleId && account.googleId !== googleId)) {
      return Promise.resolve(false);
    }

    const existing = this.accounts.find(
      (candidate) =>
        candidate.googleId === googleId && candidate.userId !== userId,
    );
    if (existing) return Promise.resolve(false);

    account.googleId = googleId;
    return Promise.resolve(true);
  }

  async create(
    data: {
      userId: number;
      username: string;
      passwordHash: string;
    },
    _ctx?: ITransactionContext,
  ): Promise<Account> {
    const now = new Date();

    const account: Account = {
      id: this.accounts.length + 1,
      ...data,
      googleId: null,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };

    this.accounts.push(account);

    return account;
  }

  updatePasswordHash(
    id: number,
    passwordHash: string,
  ): Promise<boolean> {
    const account = this.accounts.find((candidate) => candidate.id === id);
    if (!account) return Promise.resolve(false);

    account.passwordHash = passwordHash;
    account.updatedAt = new Date();
    return Promise.resolve(true);
  }
}
