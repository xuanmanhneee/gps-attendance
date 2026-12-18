import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '#prisma/prisma.service';
import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';
import { PrismaTransactionContext } from '#common/unit-of-work/prisma-transaction-context';
import type {
  IRefreshSessionRepository,
  RefreshRotationResult,
} from '../../refresh-session.repository';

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
    input: {
      accountId: number;
      tokenHash: string;
      jti: string;
      familyId: string;
      expiresAt: Date;
    },
    ctx?: ITransactionContext,
  ): Promise<void> {
    const client = ctx ? this.client(ctx) : this.prisma;
    await client.refreshSession.create({
      data: input,
    });
  }

  async rotate(
    input: {
      currentHash: string;
      currentJti: string;
      nextHash: string;
      nextJti: string;
      nextExpiresAt: Date;
    },
    ctx: ITransactionContext,
  ): Promise<RefreshRotationResult> {
    const tx = this.client(ctx);
    const current = await tx.refreshSession.findUnique({
      where: { tokenHash: input.currentHash },
    });
    if (!current || current.jti !== input.currentJti) {
      return { status: 'invalid' };
    }

    if (current.revokedAt) {
      return {
        status: 'reuse-detected',
        jtis: await this.revokeFamily(current.familyId, tx),
      };
    }
    if (current.expiresAt <= new Date()) {
      return { status: 'invalid' };
    }

    const result = await tx.refreshSession.updateMany({
      where: {
        id: current.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { revokedAt: new Date() },
    });
    if (result.count !== 1) {
      const latest = await tx.refreshSession.findUnique({
        where: { id: current.id },
      });
      if (latest?.revokedAt) {
        return {
          status: 'reuse-detected',
          jtis: await this.revokeFamily(current.familyId, tx),
        };
      }
      return { status: 'invalid' };
    }

    const replacement = await tx.refreshSession.create({
      data: {
        accountId: current.accountId,
        tokenHash: input.nextHash,
        jti: input.nextJti,
        familyId: current.familyId,
        expiresAt: input.nextExpiresAt,
      },
      select: { id: true },
    });

    await tx.refreshSession.update({
      where: { id: current.id },
      data: { replacedBySessionId: replacement.id },
    });

    return { status: 'rotated', accountId: current.accountId };
  }

  async revokeFamilyByTokenHash(
    tokenHash: string,
    ctx: ITransactionContext,
  ): Promise<string[]> {
    const tx = this.client(ctx);
    const session = await tx.refreshSession.findUnique({
      where: { tokenHash },
      select: { familyId: true },
    });
    if (!session) return [];

    return this.revokeFamily(session.familyId, tx);
  }

  async revokeAllByAccountId(
    accountId: number,
    ctx: ITransactionContext,
  ): Promise<void> {
    const tx = this.client(ctx);
    await tx.refreshSession.updateMany({
      where: { accountId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async revokeFamily(
    familyId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string[]> {
    await tx.refreshSession.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return this.jtisForFamily(familyId, tx);
  }

  private async jtisForFamily(
    familyId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string[]> {
    const sessions = await tx.refreshSession.findMany({
      where: { familyId },
      select: { jti: true },
    });
    return sessions.map((session) => session.jti);
  }
}
