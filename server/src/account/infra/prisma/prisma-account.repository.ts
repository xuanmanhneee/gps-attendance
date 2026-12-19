import { authorizeLocal } from '../../../auth/local-access';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '#prisma/prisma.service';
import {
  isPermissionGrant,
  type PermissionGrant,
} from '@gps-attendance/shared';
import type { IAccountRepository } from '../../account.repository';
import type { Account, CreateAccountInput } from '../../account.model';
import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';
import { PrismaTransactionContext } from '#common/unit-of-work/prisma-transaction-context';

@Injectable()
export class PrismaAccountRepository implements IAccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAccess(userId: number, ctx?: ITransactionContext) {
    const account = await this.client(ctx).account.findFirst({
      where: {
        userId,
        status: 'active',
        user: { active: true, sourceId: 1, unit: { source: { active: true } } },
      },
      select: {
        username: true,
        user: { select: { code: true, access: true } },
      },
    });
    if (!account?.user.access) return undefined;
    const { permissions, grants } = account.user.access;
    if (!Array.isArray(grants) || !grants.every(isPermissionGrant))
      return undefined;
    return {
      userId,
      username: account.username,
      subject: account.user.code,
      sourceId: 1,
      permissions,
      grants,
    };
  }

  async findActiveUsers(sessionIds: string[]) {
    const rows = await this.prisma.$queryRaw<
      {
        userId: number;
        username: string;
        subject: string;
        sourceId: number;
        sid: string;
        audience: string;
        permissions: string[];
        grants: PermissionGrant[];
      }[]
    >`
      SELECT a.user_id AS "userId", a.username, u.code AS subject, u.source_id AS "sourceId", s.id::text AS sid, s.audience,
        p.permissions,p.grants
      FROM refresh_sessions s
      JOIN accounts a ON a.id = s.account_id
      JOIN users u ON u.id = a.user_id
      JOIN attendance_sources src ON src.id = u.source_id AND src.active
      JOIN user_permissions p ON p.user_id=u.id AND p.source_id=u.source_id
      WHERE a.status = 'active' AND u.active AND u.source_id = 1
        AND s.revoked_at IS NULL AND s.expires_at > NOW()
        AND s.id = ANY(${sessionIds}::uuid[])
    `;
    return rows
      .filter(
        (r) =>
          r.permissions.includes(r.audience) &&
          Array.isArray(r.grants) &&
          r.grants.every(isPermissionGrant),
      )
      .map(({ audience, ...user }) => user);
  }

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

  async create(
    data: CreateAccountInput,
    ctx?: ITransactionContext,
  ): Promise<Account> {
    const db = this.client(ctx);

    const actorId = authorizeLocal('account.create').userId;
    const account = await db.account.create({
      data: {
        user: { connect: { id: data.userId } },
        username: data.username,
        passwordHash: data.passwordHash,
      },
    });
    const access = {
      permissions: [data.login],
      grants: [{ permission: 'user.read', scope: 'own' }],
    };
    await db.userPermission.create({
      data: { userId: data.userId, ...access },
    });
    await db.permissionAudit.create({
      data: {
        actorId,
        action: 'permission.manage',
        entity: String(data.userId),
        changes: { before: null, after: access },
      },
    });
    return account;
  }
}
