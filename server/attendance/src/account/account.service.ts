import { ConflictException, Injectable, Inject } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { AccountErrorCode } from '@gps-attendance/shared';
import { RedisService } from '../redis/redis.service';
import { UNIT_OF_WORK } from '../common/unit-of-work/unit-of-work.token';
import type {
  ITransactionContext,
  IUnitOfWork,
} from '../common/unit-of-work/unit-of-work.interface';
import { USER_REPOSITORY } from '../users/user.repository.token';
import { ACCOUNT_REPOSITORY } from './account.repository.token';
import type { IAccountRepository } from './account.repository';

import type {
  Account,
  AccountWithUser,
  CreateAccountWithUserInput,
  ManagedAccountDetail,
  ManagedAccountUpdate,
} from './account.model';
import type { User } from '../users/user.model';
import type { IUserRepository } from '../users/user.repository';

@Injectable()
export class AccountService {
  constructor(
    @Inject(UNIT_OF_WORK)
    private readonly unitOfWork: IUnitOfWork,

    @Inject(ACCOUNT_REPOSITORY)
    private readonly accountRepository: IAccountRepository,

    @Inject(USER_REPOSITORY)
    private readonly userRepository: IUserRepository,

    private readonly redisService: RedisService,
  ) {}

  async createAccountWithUser(
    input: CreateAccountWithUserInput,
  ): Promise<{ user: User; account: Account }> {
    const passwordHash = await bcrypt.hash(input.password, 10);

    return this.unitOfWork.runInTransaction(async (ctx) => {
      const user = await this.userRepository.create(
        {
          code: input.code,
          fullname: input.fullname,
          role: input.role,
          unitId: input.unitId,
        },
        ctx,
      );

      const account = await this.accountRepository.create(
        {
          userId: user.id,
          username: input.username,
          passwordHash,
          mustChangePassword: input.mustChangePassword,
        },
        ctx,
      );

      return { user, account };
    });
  }

  async findByUsername(username: string): Promise<Account | undefined> {
    return this.accountRepository.findByUsername(username);
  }

  async findAll(): Promise<AccountWithUser[]> {
    return this.accountRepository.findAll();
  }

  async findById(id: number): Promise<Account | undefined> {
    return this.accountRepository.findById(id);
  }

  async findByUserId(userId: number): Promise<Account | undefined> {
    return this.accountRepository.findByUserId(userId);
  }

  async findByGoogleId(googleId: string): Promise<Account | undefined> {
    return this.accountRepository.findByGoogleId(googleId);
  }

  async linkGoogleIdentity(userId: number, googleId: string): Promise<boolean> {
    return this.accountRepository.linkGoogleIdentity(userId, googleId);
  }

  async updatePasswordHash(
    id: number,
    passwordHash: string,
    ctx?: ITransactionContext,
  ): Promise<boolean> {
    return this.accountRepository.updatePasswordHash(id, passwordHash, ctx);
  }

  async updatePassword(
    id: number,
    passwordHash: string,
    mustChangePassword: boolean,
    ctx?: ITransactionContext,
  ): Promise<boolean> {
    return this.accountRepository.updatePassword(
      id,
      passwordHash,
      mustChangePassword,
      ctx,
    );
  }

  async updateStatus(
    id: number,
    status: Account['status'],
    actorUserId: number,
    note?: string,
  ): Promise<Account | undefined> {
    const result = await this.accountRepository.updateStatus(
      id,
      status,
      actorUserId,
      note,
    );
    if (!result) return undefined;

    await Promise.all(
      result.revokedJtis.map((jti) =>
        this.redisService.setBlacklistToken(jti, 1209600, 'jti'),
      ),
    );
    return result.account;
  }

  async updateManagedAccount(
    id: number,
    data: ManagedAccountUpdate,
    actorUserId: number,
  ): Promise<AccountWithUser | undefined> {
    if (data.username) {
      const existing = await this.accountRepository.findByUsername(data.username);
      if (existing && existing.id !== id) {
        throw new ConflictException({
          code: AccountErrorCode.USERNAME_ALREADY_EXISTS,
          message: 'Username đã được sử dụng.',
        });
      }
    }

    return this.accountRepository.updateManagedAccount(id, data, actorUserId);
  }

  async resetPassword(
    id: number,
    actorUserId: number,
  ): Promise<{ account: Account; temporaryPassword: string } | undefined> {
    const temporaryPassword = randomBytes(9).toString('base64url');
    const passwordHash = await bcrypt.hash(temporaryPassword, 10);
    const result = await this.accountRepository.resetPassword(
      id,
      passwordHash,
      actorUserId,
    );
    if (!result) return undefined;

    await Promise.all(
      result.revokedJtis.map((jti) =>
        this.redisService.setBlacklistToken(jti, 1209600, 'jti'),
      ),
    );
    return { account: result.account, temporaryPassword };
  }

  findManagedDetails(id: number): Promise<ManagedAccountDetail | undefined> {
    return this.accountRepository.findManagedDetails(id);
  }

  async revokeSession(
    accountId: number,
    sessionId: string,
    actorUserId: number,
  ): Promise<boolean> {
    const result = await this.accountRepository.revokeSession(
      accountId,
      sessionId,
      actorUserId,
    );
    if (!result) return false;
    await this.redisService.setBlacklistToken(result.jti, 1209600, 'jti');
    return true;
  }
}
