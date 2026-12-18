import { Injectable } from '@nestjs/common';
import { AuditAction, AuditEntityType } from '@gps-attendance/shared';
import { PrismaService } from '#prisma/prisma.service';
import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';
import { PrismaTransactionContext } from '#common/unit-of-work/prisma-transaction-context';
import type { IRefreshSessionRepository } from '../../refresh-session.repository';

@Injectable()
export class PrismaRefreshSessionRepository implements IRefreshSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  private client(ctx: ITransactionContext) {
    if (!(ctx instanceof PrismaTransactionContext)) {
      throw new Error('Refresh token rotation requires a Prisma transaction');
    }
    return ctx.tx;
  }

  async create(
    accountId: number,
    tokenHash: string,
    expiresAt: Date,
    audience: string,
  ): Promise<string> {
    const session = await this.prisma.refreshSession.create({
      data: { accountId, tokenHash, expiresAt, audience },
    });
    return session.id;
  }

  async revoke(tokenHash: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.refreshSession.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (!count) return;
      const { account } = await tx.refreshSession.findUniqueOrThrow({
        where: { tokenHash },
        select: { account: { select: { userId: true } } },
      });
      await tx.auditLog.create({
        data: {
          entityType: AuditEntityType.AUTH,
          entityId: String(account.userId),
          actorId: account.userId,
          action: AuditAction.LOGOUT,
        },
      });
    });
  }

  async rotate(
    currentHash: string,
    nextHash: string,
    nextExpiresAt: Date,
    audience: string,
    ctx: ITransactionContext,
  ): Promise<{ accountId: number; sid: string } | undefined> {
    const tx = this.client(ctx);
    const current = await tx.refreshSession.findUnique({
      where: { tokenHash: currentHash },
    });
    if (!current || current.audience !== audience) return undefined;

    const result = await tx.refreshSession.updateMany({
      where: {
        id: current.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { revokedAt: new Date() },
    });
    if (result.count !== 1) return undefined;

    const next = await tx.refreshSession.create({
      data: {
        accountId: current.accountId,
        audience,
        tokenHash: nextHash,
        expiresAt: nextExpiresAt,
      },
    });
    return { accountId: current.accountId, sid: next.id };
  }
}
