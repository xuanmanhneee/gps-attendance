import { Injectable, ConflictException } from '@nestjs/common';
import { PrismaService } from '#prisma/prisma.service';
import { Prisma } from '#prisma/generated/client';
import { authorizeLocal } from '../auth/local-access';
import { denied, hidden } from '../permissions/policy';
import type { AccessRepository, AccessInput } from './access.repository';
type Tx = Prisma.TransactionClient;
async function editable(tx: Tx, actor: number, id: number) {
  if (id === actor) denied();
  const user = await tx.user.findUnique({
    where: { id },
    select: { access: true },
  });
  if (!user) hidden();
  if (
    user.access?.permissions.some(
      (p) => p !== 'mobile.login' && p !== 'dashboard.login',
    )
  )
    denied();
  return user.access;
}
function audit(
  tx: Tx,
  actorId: number,
  action: string,
  entity: string,
  before: unknown,
  after: unknown,
) {
  return tx.permissionAudit.create({
    data: {
      actorId,
      action,
      entity,
      changes: { before, after } as Prisma.InputJsonObject,
    },
  });
}
@Injectable()
export class PrismaAccessRepository implements AccessRepository {
  constructor(private readonly db: PrismaService) {}
  async catalog() {
    authorizeLocal('permission.read');
    const [rows, units, sessions] = await this.db.$transaction([
      this.db.user.findMany({
        select: { id: true, code: true, fullname: true, access: true },
        orderBy: { code: 'asc' },
      }),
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
    return { users: rows, units, sessions };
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

  async replace(userId: number, input: AccessInput) {
    const actor = authorizeLocal('permission.manage').userId;
    return this.write(async (tx) => {
      const before = await editable(tx, actor, userId);
      const units = [
        ...new Set(
          input.grants.flatMap((g) => (g.scope === 'unit' ? [g.unitId] : [])),
        ),
      ];
      const sessions = [
        ...new Set(
          input.grants.flatMap((g) =>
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
        permissions: input.permissions,
        grants: input.grants as Prisma.InputJsonArray,
      };
      const after = await tx.userPermission.upsert({
        where: { userId },
        create: { userId, ...data },
        update: data,
      });
      await audit(
        tx,
        actor,
        'permission.manage',
        String(userId),
        before,
        after,
      );
      return after;
    });
  }
  assignment(sessionId: number, userId: number, assigned: boolean) {
    const actor = authorizeLocal('permission.assign').userId;
    return this.write(async (tx) => {
      await editable(tx, actor, userId);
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
        'permission.assign',
        'assignment:' + sessionId + ':' + userId,
        !!before,
        assigned,
      );
      return assigned;
    });
  }
}
