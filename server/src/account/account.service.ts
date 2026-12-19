import { authorizeLocal } from '../auth/local-access';
import { denied, rejectGrants } from '../permissions/policy';
// src/account/account.service.ts
import { Injectable, Inject } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { UNIT_OF_WORK } from '#common/unit-of-work/unit-of-work.token';
import {
  IUnitOfWork,
  type ITransactionContext,
} from '#common/unit-of-work/unit-of-work.interface';
import { USER_REPOSITORY } from '#user/user.repository.token';
import { ACCOUNT_REPOSITORY } from './account.repository.token';
import type { IAccountRepository } from './account.repository';

import type { Account, CreateAccountWithUserInput } from './account.model';
import type { User } from '../users/user.model';
import { IUserRepository } from '#user/user.repository';

@Injectable()
export class AccountService {
  constructor(
    @Inject(UNIT_OF_WORK)
    private readonly unitOfWork: IUnitOfWork,

    @Inject(ACCOUNT_REPOSITORY)
    private readonly accountRepository: IAccountRepository,

    @Inject(USER_REPOSITORY)
    private readonly userRepository: IUserRepository,
  ) {}

  async createAccountWithUser(
    input: CreateAccountWithUserInput,
  ): Promise<{ user: User; account: Account }> {
    authorizeLocal('account.create');
    const { groupId, ...fields } = input;
    rejectGrants(fields);
    if (groupId !== 'participant' && groupId !== 'organizer') denied();
    const passwordHash = await bcrypt.hash(input.password, 10);

    return this.unitOfWork.runInTransaction(async (ctx) => {
      const user = await this.userRepository.create(
        {
          code: input.code,
          fullname: input.fullname,

          unitId: input.unitId,
        },
        ctx,
      );

      const account = await this.accountRepository.create(
        {
          userId: user.id,
          username: input.username,
          groupId,
          passwordHash,
        },
        ctx,
      );

      return { user, account };
    });
  }

  async findByUsername(username: string): Promise<Account | undefined> {
    return this.accountRepository.findByUsername(username);
  }

  findAccess(userId: number, ctx?: ITransactionContext) {
    return this.accountRepository.findAccess(userId, ctx);
  }

  findActiveUsers(sessionIds: string[]) {
    return this.accountRepository.findActiveUsers(sessionIds);
  }

  async findById(
    id: number,
    ctx?: ITransactionContext,
  ): Promise<Account | undefined> {
    if (!ctx) authorizeLocal('account.read');
    return this.accountRepository.findById(id, ctx);
  }

  async findByUserId(userId: number): Promise<Account | undefined> {
    return this.accountRepository.findByUserId(userId);
  }
}
