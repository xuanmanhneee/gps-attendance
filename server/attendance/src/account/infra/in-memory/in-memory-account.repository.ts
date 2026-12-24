import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';
import type {
  Account,
  AccountWithUser,
  CreateAccountInput,
  ManagedAccountDetail,
  ManagedAccountUpdate,
} from '../../account.model';
import type { IAccountRepository } from '../../account.repository';
import { mockAccounts } from '#common/mock-data/accounts.mock';
import { mockUsers } from '#common/mock-data/users.mock';

export class InMemoryAccountRepository implements IAccountRepository {
  private accounts = [...mockAccounts];

  async findAll(): Promise<AccountWithUser[]> {
    return this.accounts.flatMap((account) => {
      const user = mockUsers.find((candidate) => candidate.id === account.userId);
      if (!user) return [];
      return [
        {
          account,
          user: {
            id: user.id,
            code: user.code,
            fullname: user.fullname,
            role: user.role,
            email: user.email ?? null,
            unitId: user.unitId ?? null,
            unitName: null,
            cohort: user.cohort ?? null,
            academicYear: null,
            homeroomClass: user.homeroomClass ?? null,
            studyMode: user.studyMode ?? null,
          },
        },
      ];
    });
  }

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
    data: CreateAccountInput,
    _ctx?: ITransactionContext,
  ): Promise<Account> {
    const now = new Date();

    const account: Account = {
      id: this.accounts.length + 1,
      ...data,
      googleId: null,
      status: 'active',
      mustChangePassword: data.mustChangePassword ?? false,
      createdAt: now,
      updatedAt: now,
    };

    this.accounts.push(account);

    return account;
  }

  async updateStatus(
    id: number,
    status: Account['status'],
    _actorUserId: number,
    _note?: string,
  ): Promise<{ account: Account; revokedJtis: string[] } | undefined> {
    const account = this.accounts.find((candidate) => candidate.id === id);
    if (!account) return undefined;
    account.status = status;
    account.updatedAt = new Date();
    return { account, revokedJtis: [] };
  }

  async updateManagedAccount(
    id: number,
    data: ManagedAccountUpdate,
    _actorUserId: number,
  ): Promise<AccountWithUser | undefined> {
    const account = this.accounts.find((candidate) => candidate.id === id);
    if (!account) return undefined;
    const user = mockUsers.find((candidate) => candidate.id === account.userId);
    if (!user) return undefined;
    if (data.username !== undefined) account.username = data.username;
    if (data.fullname !== undefined) user.fullname = data.fullname;
    if (data.email !== undefined) user.email = data.email;
    if (data.unitId !== undefined) user.unitId = data.unitId;
    if (data.cohort !== undefined) user.cohort = data.cohort;
    if (data.homeroomClass !== undefined) user.homeroomClass = data.homeroomClass;
    if (data.studyMode !== undefined) user.studyMode = data.studyMode;
    account.updatedAt = new Date();
    return {
      account,
      user: {
        id: user.id,
        code: user.code,
        fullname: user.fullname,
        role: user.role,
        email: user.email ?? null,
        unitId: user.unitId ?? null,
        unitName: null,
        cohort: user.cohort ?? null,
        academicYear: data.academicYear ?? null,
        homeroomClass: user.homeroomClass ?? null,
        studyMode: user.studyMode ?? null,
      },
    };
  }

  async resetPassword(
    id: number,
    passwordHash: string,
    _actorUserId: number,
  ): Promise<{ account: Account; revokedJtis: string[] } | undefined> {
    const account = this.accounts.find((candidate) => candidate.id === id);
    if (!account) return undefined;
    account.passwordHash = passwordHash;
    account.mustChangePassword = true;
    account.updatedAt = new Date();
    return { account, revokedJtis: [] };
  }

  async findManagedDetails(
    id: number,
  ): Promise<ManagedAccountDetail | undefined> {
    const entry = (await this.findAll()).find(({ account }) => account.id === id);
    if (!entry) return undefined;
    return {
      account: entry,
      lastSessionAt: null,
      sessions: [],
      auditLogs: [],
      devices: [],
    };
  }

  async revokeSession(
    _accountId: number,
    _sessionId: string,
    _actorUserId: number,
  ): Promise<{ jti: string; userId: number } | undefined> {
    return undefined;
  }

  updatePasswordHash(
    id: number,
    passwordHash: string,
  ): Promise<boolean> {
    const account = this.accounts.find((candidate) => candidate.id === id);
    if (!account) return Promise.resolve(false);

    account.passwordHash = passwordHash;
    account.mustChangePassword = false;
    account.updatedAt = new Date();
    return Promise.resolve(true);
  }

  updatePassword(
    id: number,
    passwordHash: string,
    mustChangePassword: boolean,
  ): Promise<boolean> {
    const account = this.accounts.find((candidate) => candidate.id === id);
    if (!account) return Promise.resolve(false);
    account.passwordHash = passwordHash;
    account.mustChangePassword = mustChangePassword;
    account.updatedAt = new Date();
    return Promise.resolve(true);
  }
}
