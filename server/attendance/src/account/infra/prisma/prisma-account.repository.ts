import { Injectable } from '@nestjs/common';
import { PrismaService } from '#prisma/prisma.service';
import type { IAccountRepository } from '../../account.repository';
import type { Account, CreateAccountInput } from '../../account.model';
import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';
import { PrismaTransactionContext } from '#common/unit-of-work/prisma-transaction-context';

@Injectable()
export class PrismaAccountRepository implements IAccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  private client(ctx?: ITransactionContext) {
    return ctx instanceof PrismaTransactionContext ? ctx.tx : this.prisma;
  }

  async findById(
    id: number,
    ctx?: ITransactionContext,
  ): Promise<Account | undefined> {
    const account = await this.client(ctx).account.findUnique({
      where: { id },
    });

    return account ?? undefined;
  }

  async findByUsername(
    username: string,
    ctx?: ITransactionContext,
  ): Promise<Account | undefined> {
    const account = await this.client(ctx).account.findUnique({
      where: { username },
    });

    return account ?? undefined;
  }

  async findByUserId(
    userId: number,
    ctx?: ITransactionContext,
  ): Promise<Account | undefined> {
    const account = await this.client(ctx).account.findUnique({
      where: { userId },
    });

    return account ?? undefined;
  }

  async findByGoogleId(
    googleId: string,
    ctx?: ITransactionContext,
  ): Promise<Account | undefined> {
    const account = await this.client(ctx).account.findUnique({
      where: { googleId },
    });

    return account ?? undefined;
  }

  async linkGoogleIdentity(userId: number, googleId: string): Promise<boolean> {
    try {
      const result = await this.prisma.account.updateMany({
        where: { userId, googleId: null },
        data: { googleId },
      });

      if (result.count > 0) return true;

      const account = await this.findByUserId(userId);
      return account?.googleId === googleId;
    } catch (error) {
      if (
        error instanceof Error &&
        error.name === 'PrismaClientKnownRequestError' &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        return false;
      }

      throw error;
    }
  }

  async create(
    data: CreateAccountInput,
    ctx?: ITransactionContext,
  ): Promise<Account> {
    return this.client(ctx).account.create({
      data: {
        userId: data.userId,
        username: data.username,
        passwordHash: data.passwordHash,
      },
    });
  }

  async updatePasswordHash(
    id: number,
    passwordHash: string,
    ctx?: ITransactionContext,
  ): Promise<boolean> {
    const result = await this.client(ctx).account.updateMany({
      where: { id },
      data: { passwordHash },
    });

    return result.count === 1;
  }
}
