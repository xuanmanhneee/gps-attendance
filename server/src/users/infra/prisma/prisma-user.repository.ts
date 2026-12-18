// src/users/infra/prisma/user.repository.ts
import { Injectable } from '@nestjs/common';
import { PrismaService } from '#prisma/prisma.service';
import type { IUserRepository } from '../../user.repository';
import type { User } from '../../user.model';
import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';
import { PrismaTransactionContext } from '#common/unit-of-work/prisma-transaction-context';
import { CreateUserDto } from '#user/dto/create-user.dto';

function profile(user: User): User {
  const { id, code, fullname, unitId, createdAt, updatedAt } = user;
  return { id, code, fullname, unitId, createdAt, updatedAt };
}

@Injectable()
export class PrismaUserRepository implements IUserRepository {
  constructor(private readonly prisma: PrismaService) {}

  private client(ctx?: ITransactionContext) {
    return ctx instanceof PrismaTransactionContext ? ctx.tx : this.prisma;
  }

  async assignUnit(id: number, unitId: number) {
    const result = await this.prisma.user.updateMany({
      where: { id },
      data: { unitId },
    });
    return result.count === 1;
  }
  updateName(id: number, fullname: string) {
    return this.prisma.user
      .update({ where: { id }, data: { fullname } })
      .then(profile);
  }

  async findById(
    id: number,
    ctx?: ITransactionContext,
  ): Promise<User | undefined> {
    const user = await this.client(ctx).user.findUnique({
      where: { id },
    });

    return user ? profile(user) : undefined;
  }

  async findByIds(ids: number[], ctx?: ITransactionContext): Promise<User[]> {
    return this.client(ctx)
      .user.findMany({ where: { id: { in: ids } } })
      .then((rows) => rows.map(profile));
  }

  async findByCode(
    code: string,
    ctx?: ITransactionContext,
  ): Promise<User | undefined> {
    const user = await this.client(ctx).user.findUnique({
      where: { sourceId_code: { sourceId: this.prisma.sourceId, code } },
    });

    return user ? profile(user) : undefined;
  }

  async findByAccountId(
    accountId: number,
    ctx?: ITransactionContext,
  ): Promise<User | undefined> {
    const account = await this.client(ctx).account.findUnique({
      where: { id: accountId },
      include: { user: true },
    });

    return account ? profile(account.user) : undefined;
  }

  async findByUnitIds(unitIds: number[]): Promise<User[]> {
    return this.prisma.user
      .findMany({
        where: {
          unitId: {
            in: unitIds,
          },
        },
      })
      .then((rows) => rows.map(profile));
  }

  async findAll(ctx?: ITransactionContext): Promise<User[]> {
    return this.client(ctx)
      .user.findMany({})
      .then((rows) => rows.map(profile));
  }

  async create(data: CreateUserDto, ctx?: ITransactionContext): Promise<User> {
    const { code, fullname, unitId } = data;
    return this.client(ctx)
      .user.create({
        data: { code, fullname, unitId, sourceId: this.prisma.sourceId },
      })
      .then(profile);
  }
}
