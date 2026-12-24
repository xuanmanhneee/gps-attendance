import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '#prisma/prisma.service';
import type { IAccountRepository } from '../../account.repository';
import type {
  Account,
  AccountWithUser,
  CreateAccountInput,
  ManagedAccountDetail,
  ManagedAccountUpdate,
} from '../../account.model';
import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';
import { PrismaTransactionContext } from '#common/unit-of-work/prisma-transaction-context';

@Injectable()
export class PrismaAccountRepository implements IAccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  private client(ctx?: ITransactionContext) {
    return ctx instanceof PrismaTransactionContext ? ctx.tx : this.prisma;
  }

  async findAll(): Promise<AccountWithUser[]> {
    const accounts = await this.prisma.account.findMany({
      include: {
        user: {
          select: {
            id: true,
            code: true,
            fullname: true,
            role: true,
            email: true,
            unitId: true,
            cohort: true,
            academicYear: true,
            homeroomClass: true,
            studyMode: true,
            unit: { select: { name: true } },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    return accounts.map(({ user, ...account }) => ({
      account,
      user: {
        ...user,
        unitName: user.unit?.name ?? null,
      },
    }));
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
        mustChangePassword: data.mustChangePassword ?? false,
      },
    });
  }

  async updateStatus(
    id: number,
    status: Account['status'],
    actorUserId: number,
    note?: string,
    ctx?: ITransactionContext,
  ): Promise<{ account: Account; revokedJtis: string[] } | undefined> {
    const update = async (client: Prisma.TransactionClient) => {
      const account = await client.account.findUnique({ where: { id } });
      if (!account) return undefined;

      const revokedSessions =
        status === 'active'
          ? []
          : await client.refreshSession.findMany({
              where: { accountId: id, revokedAt: null },
              select: { jti: true },
            });

      const updatedAccount = await client.account.update({
        where: { id },
        data: { status },
      });

      if (status !== 'active') {
        await client.refreshSession.updateMany({
          where: { accountId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await client.auditLog.create({
        data: {
          actorUserId,
          action: 'ACCOUNT_STATUS_UPDATED',
          entityType: 'Account',
          entityId: String(id),
          metadata: {
            previousStatus: account.status,
            nextStatus: status,
            note: note ?? null,
          },
        },
      });

      return {
        account: updatedAccount,
        revokedJtis: revokedSessions.map(({ jti }) => jti),
      };
    };

    if (ctx instanceof PrismaTransactionContext) {
      return update(ctx.tx);
    }

    return this.prisma.$transaction(update);
  }

  async updateManagedAccount(
    id: number,
    data: ManagedAccountUpdate,
    actorUserId: number,
  ): Promise<AccountWithUser | undefined> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.account.findUnique({
        where: { id },
        include: { user: true },
      });
      if (!current) return undefined;

      const {
        username,
        fullname,
        email,
        unitId,
        cohort,
        academicYear,
        homeroomClass,
        studyMode,
      } = data;
      const account = await tx.account.update({
        where: { id },
        data: username === undefined ? {} : { username },
      });
      const user = await tx.user.update({
        where: { id: current.userId },
        data: {
          ...(fullname !== undefined && { fullname }),
          ...(email !== undefined && { email }),
          ...(unitId !== undefined && { unitId }),
          ...(cohort !== undefined && { cohort }),
          ...(academicYear !== undefined && { academicYear }),
          ...(homeroomClass !== undefined && { homeroomClass }),
          ...(studyMode !== undefined && { studyMode }),
        },
        include: { unit: { select: { name: true } } },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          action: 'ACCOUNT_PROFILE_UPDATED',
          entityType: 'Account',
          entityId: String(id),
          metadata: { changedFields: Object.keys(data) },
        },
      });

      const { unit, ...userData } = user;
      return {
        account,
        user: { ...userData, unitName: unit?.name ?? null },
      };
    });
  }

  async resetPassword(
    id: number,
    passwordHash: string,
    actorUserId: number,
  ): Promise<{ account: Account; revokedJtis: string[] } | undefined> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.account.findUnique({ where: { id } });
      if (!current) return undefined;

      const sessions = await tx.refreshSession.findMany({
        where: { accountId: id, revokedAt: null },
        select: { jti: true },
      });
      const account = await tx.account.update({
        where: { id },
        data: { passwordHash, mustChangePassword: true },
      });
      await tx.refreshSession.updateMany({
        where: { accountId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorUserId,
          action: 'ACCOUNT_PASSWORD_RESET',
          entityType: 'Account',
          entityId: String(id),
          metadata: { mustChangePassword: true },
        },
      });

      return {
        account,
        revokedJtis: sessions.map(({ jti }) => jti),
      };
    });
  }

  async findManagedDetails(
    id: number,
  ): Promise<ManagedAccountDetail | undefined> {
    const account = await this.prisma.account.findUnique({
      where: { id },
      include: {
        user: {
          include: { unit: { select: { name: true } } },
        },
        refreshSessions: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { id: true, createdAt: true, expiresAt: true, revokedAt: true },
        },
      },
    });
    if (!account) return undefined;

    const [auditLogs, devices] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { entityType: 'Account', entityId: String(id) },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, action: true, metadata: true, createdAt: true },
      }),
      this.prisma.registeredDevice.findMany({
        where: { userId: account.userId },
        orderBy: { lastSeenAt: 'desc' },
        select: {
          id: true,
          deviceId: true,
          platform: true,
          model: true,
          trustStatus: true,
          isActive: true,
          lastSeenAt: true,
        },
      }),
    ]);

    const { user, refreshSessions, ...accountData } = account;
    const { unit, ...userData } = user;
    return {
      account: {
        account: accountData,
        user: {
          ...userData,
          unitName: unit?.name ?? null,
        },
      },
      lastSessionAt: refreshSessions[0]?.createdAt ?? null,
      sessions: refreshSessions,
      auditLogs,
      devices,
    };
  }

  async revokeSession(
    accountId: number,
    sessionId: string,
    actorUserId: number,
  ): Promise<{ jti: string; userId: number } | undefined> {
    return this.prisma.$transaction(async (tx) => {
      const session = await tx.refreshSession.findFirst({
        where: { id: sessionId, accountId, revokedAt: null },
        select: { id: true, jti: true, account: { select: { userId: true } } },
      });
      if (!session) return undefined;

      await tx.refreshSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorUserId,
          action: 'ACCOUNT_SESSION_REVOKED',
          entityType: 'Account',
          entityId: String(accountId),
          metadata: { sessionId },
        },
      });
      return { jti: session.jti, userId: session.account.userId };
    });
  }

  async updatePasswordHash(
    id: number,
    passwordHash: string,
    ctx?: ITransactionContext,
  ): Promise<boolean> {
    const result = await this.client(ctx).account.updateMany({
      where: { id },
      data: { passwordHash, mustChangePassword: false },
    });

    return result.count === 1;
  }

  async updatePassword(
    id: number,
    passwordHash: string,
    mustChangePassword: boolean,
    ctx?: ITransactionContext,
  ): Promise<boolean> {
    const result = await this.client(ctx).account.updateMany({
      where: { id },
      data: { passwordHash, mustChangePassword },
    });

    return result.count === 1;
  }
}
