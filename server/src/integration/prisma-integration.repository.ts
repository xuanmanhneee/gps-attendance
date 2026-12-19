import {
  grantKey,
  validGrants,
  isPermissionGrant,
  type PermissionGrant,
  type GrantChange,
} from '@gps-attendance/shared';
import { denied } from '../permissions/policy';
import {
  Injectable,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { machine } from './access';
import {
  authorize,
  sessionScope,
  unitScope,
  hidden,
  checkSession,
} from '../permissions/policy';
import { visibleSessions } from '../permissions/prisma-permission.repository';
import type {
  IntegrationUnitDto,
  IntegrationTagDto,
  IntegrationUserDto,
} from './dto/integration.dto';
import type {
  IntegrationRepository,
  SyncResult,
} from './integration.repository';
function result(keys: string[]): SyncResult {
  if (!keys.length || new Set(keys).size !== keys.length)
    throw new BadRequestException();
  return { created: 0, updated: 0, unchanged: 0, failed: [] };
}
@Injectable()
export class PrismaIntegrationRepository implements IntegrationRepository {
  constructor(private readonly db: PrismaService) {}
  async permissions(
    code: string,
    change?: { mode: GrantChange; grants: PermissionGrant[] },
  ) {
    const sourceId = this.db.sourceId;
    machine(
      change ? 'integration.permissions.write' : 'integration.permissions.read',
      sourceId,
    );
    return this.db.$transaction(
      async (tx) => {
        const person = await tx.user.findUnique({
          where: { sourceId_code: { sourceId, code } },
          select: { id: true, access: true },
        });
        if (!person) hidden();
        const userId = person.id;
        const current = person.access?.grants ?? [];
        if (!validGrants(current)) denied();
        if (!change) return { code, userId, grants: current };
        const source = await tx.attendanceSource.findUnique({
          where: { id: sourceId, active: true },
        });
        const limits = source?.delegationLimits;
        if (!Array.isArray(limits) || !limits.every(isPermissionGrant))
          denied();
        const permitted = new Set(limits.map(grantKey));
        const next = new Map(
          (change.mode === 'replace' ? [] : current).map((g) => [
            grantKey(g),
            g,
          ]),
        );
        for (const g of change.grants) {
          const key = grantKey(g);
          if (change.mode === 'revoke') next.delete(key);
          else {
            if (!permitted.has(key)) denied();
            next.set(key, g);
          }
        }
        const grants = [...next.values()];
        if (!validGrants(grants)) throw new BadRequestException();
        const units = [
          ...new Set(
            grants.flatMap((g) => (g.scope === 'unit' ? [g.unitId] : [])),
          ),
        ];
        const sessions = [
          ...new Set(
            grants.flatMap((g) =>
              g.scope === 'assigned' ? [g.sessionId] : [],
            ),
          ),
        ];
        if (
          units.length &&
          (await tx.unit.count({
            where: { sourceId, externalId: { in: units } },
          })) !== units.length
        )
          hidden();
        if (
          sessions.length &&
          (await tx.attendanceSession.count({
            where: { sourceId, externalId: { in: sessions } },
          })) !== sessions.length
        )
          hidden();
        if (JSON.stringify(current) !== JSON.stringify(grants)) {
          await tx.userPermission.upsert({
            where: { userId },
            create: { sourceId, userId, grants },
            update: { grants },
          });
          await tx.auditLog.create({
            data: {
              sourceId,
              entityType: 'UserPermission',
              entityId: String(userId),
              action: 'integration.permissions.write',
              oldValue: current,
              newValue: grants,
            },
          });
        }
        return { code, userId, grants };
      },
      { isolationLevel: 'Serializable' },
    );
  }
  syncUnits(items: IntegrationUnitDto[]) {
    const sourceId = this.db.sourceId;
    machine('integration.units.sync', sourceId);
    return this.db.$transaction(
      async (tx) => {
        const out = result(items.map((x) => x.externalCode));
        const all = await tx.unit.findMany();
        const previous = new Map(all.map((x) => [x.id, x]));
        const inputCodes = new Set(items.map((x) => x.externalCode));
        const byId = new Map(all.map((x) => [x.id, x.externalId]));
        const nodes = new Map(
          all.map((x) => [
            x.externalId,
            {
              id: x.id,
              name: x.name,
              parent: x.parentId ? byId.get(x.parentId) : null,
              level: x.level,
            },
          ]),
        );
        for (const item of items) {
          const old = nodes.get(item.externalCode);
          nodes.set(item.externalCode, {
            id: old?.id ?? 0,
            name: item.name,
            parent: item.parentCode,
            level: 0,
          });
        }
        const pending = new Map(nodes);
        while (pending.size) {
          const start = pending.size;
          for (const [externalId, node] of pending) {
            if (!externalId) hidden();
            if (node.parent && pending.has(node.parent)) continue;
            const parent = node.parent ? nodes.get(node.parent) : null;
            if (node.parent && !parent) hidden();
            const level = parent ? parent.level + 1 : 0;
            const data = {
              level,
              name: node.name,
              parentId: parent?.id ?? null,
            };
            const old = previous.get(node.id);
            if (!old) {
              node.id = (
                await tx.unit.create({
                  data: { ...data, sourceId, externalId },
                })
              ).id;
              out.created++;
            } else {
              const changed =
                old.level !== level ||
                old.name !== data.name ||
                old.parentId !== data.parentId;
              if (changed)
                await tx.unit.update({ where: { id: old.id }, data });
              if (inputCodes.has(externalId))
                out[changed ? 'updated' : 'unchanged']++;
            }
            node.level = level;
            pending.delete(externalId);
          }
          if (start === pending.size) throw new BadRequestException();
        }
        return out;
      },
      { isolationLevel: 'Serializable', timeout: 60000 },
    );
  }
  syncUsers(items: IntegrationUserDto[]) {
    const sourceId = this.db.sourceId;
    machine('integration.users.sync', sourceId);
    return this.db.$transaction(
      async (tx) => {
        const out = result(items.map((x) => x.code));
        const units = new Map(
          (
            await tx.unit.findMany({
              where: { externalId: { in: items.map((i) => i.unitCode) } },
            })
          ).map((u) => [u.externalId, u.id]),
        );
        for (const { code, fullname, unitCode } of items) {
          const unitId = units.get(unitCode);
          if (!unitId) hidden();
          const where = { sourceId_code: { sourceId, code } };
          const old = await tx.user.findUnique({ where });
          if (old?.fullname === fullname && old.unitId === unitId) {
            out.unchanged++;
            continue;
          }
          await tx.user.upsert({
            where,
            create: { sourceId, code, fullname, unitId },
            update: { fullname, unitId },
          });
          out[old ? 'updated' : 'created']++;
        }
        return out;
      },
      { isolationLevel: 'Serializable', timeout: 60000 },
    );
  }
  syncTags(items: IntegrationTagDto[]) {
    const sourceId = this.db.sourceId;
    machine('integration.tags.sync', sourceId);
    return this.db.$transaction(
      async (tx) => {
        const out = result(items.map((x) => x.externalCode));
        for (const {
          externalCode: externalId,
          name,
          organizerCode,
          participantCodes,
        } of items) {
          const owner = await tx.user.findFirst({
            where: { code: organizerCode, active: true },
          });
          const people = await tx.user.findMany({
            where: { code: { in: participantCodes }, active: true },
            select: { id: true },
          });
          if (!owner || people.length !== participantCodes.length) hidden();
          const where = { sourceId_externalId: { sourceId, externalId } };
          const old = await tx.tag.findUnique({
            where,
            include: { users: true },
          });
          if (old && old.ownerId !== owner.id) throw new ConflictException();
          const ids = new Set(people.map((p) => p.id));
          if (
            old &&
            old.name === name &&
            old.users.length === ids.size &&
            old.users.every((m) => ids.has(m.userId))
          ) {
            out.unchanged++;
            continue;
          }
          const tag = await tx.tag.upsert({
            where,
            create: { sourceId, externalId, name, ownerId: owner.id },
            update: { name },
          });
          await tx.userTag.deleteMany({ where: { tagId: tag.id } });
          await tx.userTag.createMany({
            data: people.map((u) => ({
              sourceId,
              tagId: tag.id,
              userId: u.id,
            })),
          });
          out[old ? 'updated' : 'created']++;
        }
        return out;
      },
      { isolationLevel: 'Serializable', timeout: 60000 },
    );
  }
  async validateRoster(codes: string[]) {
    const ids = await unitScope('session.create');
    if (
      !codes.length ||
      codes.length !==
        (await this.db.user.count({
          where: {
            active: true,
            code: { in: codes },
            ...(ids ? { unitId: { in: ids } } : {}),
          },
        }))
    )
      hidden();
  }
  async person() {
    const { userId } = authorize('user.read', undefined, 'own');
    return (
      (await this.db.user.findFirst({
        where: { active: true, id: userId },
        select: { code: true, fullname: true },
      })) ?? hidden()
    );
  }
  async lookup(
    externalId: string,
    action:
      'session.create' | 'session.read' | 'record.read' | 'session.cancel',
  ) {
    const actor = authorize(action);
    const row = await this.db.attendanceSession.findFirst({
      where: { sourceId: this.db.sourceId, externalId },
      select: {
        id: true,
        createdBy: true,
        integrationDigest: true,
        schedulePending: true,
        flushedAt: true,
        status: true,
        unitId: true,
      },
    });
    if (row && action === 'session.create') {
      const units = await unitScope(action);
      if (
        row.createdBy !== actor.userId ||
        (units && (!row.unitId || !units.includes(row.unitId)))
      )
        hidden();
    } else if (row && action !== 'session.create')
      await checkSession(action, row, actor.userId);
    return row;
  }
  async report(ids: string[]) {
    const scope = sessionScope(authorize('analytics.read'), 'analytics.read');
    const rows = await this.db.attendanceSession.findMany({
      where: { ...visibleSessions(scope), externalId: { in: ids } },
      select: {
        id: true,
        externalId: true,
        status: true,
        openAt: true,
        closeAt: true,
        flushedAt: true,
        updatedAt: true,
        rosterUserIds: true,
      },
      orderBy: { id: 'asc' },
    });
    if (!ids.length || ids.length !== rows.length) hidden();
    return rows.map(({ rosterUserIds, status, externalId, ...s }) => ({
      ...s,
      externalId: externalId!,
      size: Array.isArray(rosterUserIds) ? rosterUserIds.length : 0,
      cancelled: status === 'cancelled',
    }));
  }
}
