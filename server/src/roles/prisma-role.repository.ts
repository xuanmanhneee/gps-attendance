import { randomUUID } from 'node:crypto';
import { Injectable, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../prisma/generated/client';
import { authorizeLocal } from '../auth/local-access';
import { denied, hidden } from '../permissions/policy';
import { defaultRoles } from './permissions';
import type { RoleRepository, RoleInput } from './role.repository';

type Tx = Prisma.TransactionClient;
const include = {
  memberships: { select: { account: { select: { userId: true } } } },
} as const;
function present<T extends { memberships: { account: { userId: number } }[] }>(
  row: T,
) {
  const { memberships, ...rest } = row;
  return { ...rest, memberships: memberships.map((m) => m.account) };
}
async function accounts(tx: Tx, actor: number, ids: number[]) {
  if (ids.includes(actor)) denied();
  const rows = await tx.account.findMany({
    where: { userId: { in: ids } },
    select: {
      id: true,
      userId: true,
      memberships: { where: { roleId: 'admin' } },
    },
  });
  if (rows.length !== ids.length) hidden();
  if (rows.some((a) => a.memberships.length)) denied();
  return rows;
}
function audit(
  tx: Tx,
  actorId: number,
  action: string,
  entity: string,
  before: unknown,
  after: unknown,
) {
  return tx.roleAudit.create({
    data: {
      actorId,
      action,
      entity,
      changes: { before, after } as Prisma.InputJsonObject,
    },
  });
}
@Injectable()
export class PrismaRoleRepository implements RoleRepository {
  constructor(private readonly db: PrismaService) {}
  async catalog() {
    authorizeLocal('role.read');
    const [rows, units, sessions] = await this.db.$transaction([
      this.db.role.findMany({ include, orderBy: { name: 'asc' } }),
      this.db.unit.findMany({ select: { name: true, externalId: true } }),
      this.db.attendanceSession.findMany({
        orderBy: { id: 'desc' },
        select: {
          id: true,
          title: true,
          externalId: true,
          assignments: {
            select: { userId: true },
            where: {
              OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
            },
          },
        },
      }),
    ]);
    return { roles: rows.map(present), units, sessions };
  }
  private async write<T>(work: (tx: Tx) => Promise<T>) {
    try {
      return await this.db.$transaction(work, {
        isolationLevel: 'Serializable',
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2003', 'P2034'].includes(e.code)
      )
        throw new ConflictException();
      throw e;
    }
  }
  save(id: string | undefined, input: RoleInput | null) {
    const actor = authorizeLocal('role.manage').userId;
    if (defaultRoles.some((r) => r.id === id)) denied();
    return this.write(async (tx) => {
      const key = id ?? randomUUID();
      const row = await tx.role.findUnique({ where: { id: key }, include });
      if (id && !row) hidden();
      const before = row ? present(row) : null;
      const members = before?.memberships.map((m) => m.userId) ?? [];
      await accounts(tx, actor, members);
      if (!input) {
        if (members.length) throw new ConflictException();
        await tx.role.delete({ where: { id: key } });
        await audit(tx, actor, 'role.manage', key, before, null);
        return null;
      }
      const units = [
        ...new Set(
          input.rules.flatMap((g) => (g.scope === 'unit' ? [g.unitId] : [])),
        ),
      ];
      const sessions = [
        ...new Set(
          input.rules.flatMap((g) =>
            g.scope === 'assigned' ? [g.sessionId] : [],
          ),
        ),
      ];
      if (
        (await tx.unit.count({ where: { externalId: { in: units } } })) !==
          units.length ||
        (await tx.attendanceSession.count({
          where: { externalId: { in: sessions } },
        })) !== sessions.length
      )
        hidden();
      const data = {
        name: input.name.trim(),
        permissions: input.clients,
        grants: input.rules as Prisma.InputJsonArray,
      };
      const after = present(
        await tx.role.upsert({
          where: { id: key },
          create: { id: key, ...data },
          update: data,
          include,
        }),
      );
      await audit(tx, actor, 'role.manage', key, before, after);
      return after;
    });
  }
  members(roleId: string, add: number[], remove: number[]) {
    const actor = authorizeLocal('role.assign').userId;
    if (roleId === 'admin') denied();
    return this.write(async (tx) => {
      const row = await tx.role.findUnique({ where: { id: roleId }, include });
      if (!row) hidden();
      if (
        row.permissions.some(
          (p) => p !== 'dashboard.login' && p !== 'mobile.login',
        )
      )
        denied();
      const rows = await accounts(tx, actor, [...add, ...remove]);
      const adding = new Set(add);
      const before = present(row).memberships.map((m) => m.userId);
      await tx.accountRole.deleteMany({
        where: {
          roleId,
          accountId: {
            in: rows.filter((a) => !adding.has(a.userId)).map((a) => a.id),
          },
        },
      });
      await tx.accountRole.createMany({
        data: rows
          .filter((a) => adding.has(a.userId))
          .map((a) => ({ accountId: a.id, roleId })),
        skipDuplicates: true,
      });
      const after = [
        ...new Set([...before.filter((n) => !remove.includes(n)), ...add]),
      ];
      await audit(tx, actor, 'role.assign', roleId, before, after);
      return after;
    });
  }
  assignment(sessionId: number, userId: number, assigned: boolean) {
    const actor = authorizeLocal('role.assign').userId;
    return this.write(async (tx) => {
      await accounts(tx, actor, [userId]);
      const session = await tx.attendanceSession.findUnique({
        where: { id: sessionId },
        select: { sourceId: true },
      });
      if (!session) hidden();
      const key = { sessionId, userId };
      const where = { sessionId_userId: key };
      const before = await tx.sessionAssignment.findUnique({ where });
      if (assigned)
        await tx.sessionAssignment.upsert({
          where,
          create: { ...key, sourceId: session.sourceId },
          update: { expiresAt: null },
        });
      else await tx.sessionAssignment.deleteMany({ where: key });
      await audit(
        tx,
        actor,
        'role.assign',
        'assignment:' + sessionId + ':' + userId,
        !!before,
        assigned,
      );
      return assigned;
    });
  }
}
