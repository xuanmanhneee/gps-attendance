import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import type { ITransactionContext } from '../unit-of-work/unit-of-work.interface';
import { PrismaTransactionContext } from '../unit-of-work/prisma-transaction-context';

@Injectable()
export class AuditLogService {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    input: {
      actorUserId?: number;
      action: string;
      entityType: string;
      entityId?: string;
      metadata?: Record<string, unknown>;
      requestId?: string;
    },
    ctx?: ITransactionContext,
  ): Promise<void> {
    const client = ctx ? this.transactionClient(ctx) : this.prisma;
    await client.auditLog.create({
      data: {
        actorUserId: input.actorUserId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: (input.metadata ?? undefined) as
          Prisma.InputJsonValue | undefined,
        requestId: input.requestId,
      },
    });
  }

  private transactionClient(
    ctx: ITransactionContext,
  ): Prisma.TransactionClient {
    if (!(ctx instanceof PrismaTransactionContext)) {
      throw new Error(
        'Transactional audit logging requires a Prisma transaction',
      );
    }
    return ctx.tx;
  }
}
