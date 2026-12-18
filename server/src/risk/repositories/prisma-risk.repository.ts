import { has, hidden } from '../../permissions/policy';
import { Injectable } from '@nestjs/common';
import {
  AuditAction,
  AuditEntityType,
  type RiskKind,
  type RiskAction,
  type RiskPage,
  type RiskStatus,
} from '@gps-attendance/shared';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user.type';
import { PrismaService } from '#prisma/prisma.service';
import { Prisma } from '#prisma/generated/client';
import type { RiskRepository } from '../risk.repository';
import type { ListRiskDto } from '../dto/risk.dto';
import { activeRisk } from '../risk-policy';

function sharedPair(metadata: Prisma.JsonValue) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata))
    return;
  const { linkedUserId, loginUserId } = metadata;
  if (typeof linkedUserId === 'number' && typeof loginUserId === 'number')
    return { linkedUserId, loginUserId };
}
function target(
  actor: AuthenticatedUser,
  action: RiskAction,
): Prisma.RiskFlagWhereInput {
  if (action === 'EXPLAIN') return { userId: actor.userId };
  if (action === 'REFER') return { session: { createdBy: actor.userId } };
  return {};
}
@Injectable()
export class PrismaRiskRepository implements RiskRepository {
  constructor(private readonly db: PrismaService) {}
  async alerts(actor: AuthenticatedUser) {
    const all = has(actor, 'risk.alerts', 'all');
    const alerts = all ? {} : { session: { createdBy: actor.userId } };
    const active = activeRisk();
    const grouped = await this.db.riskFlag.groupBy({
      by: ['userId'],
      where: { ...active, ...alerts },
      _sum: { points: true },
      having: { points: { _sum: { gte: 20 } } },
    });
    return this.db.riskFlag.count({
      where: {
        ...alerts,
        createdAt: active.createdAt,
        status: 'OPEN',
        OR: [
          { kind: 'DEVICE_SHARED' },
          { userId: { in: grouped.map((g) => g.userId) } },
          ...(all ? [{ referral: { not: null } }] : []),
        ],
      },
    });
  }
  async score(userId: number) {
    const row = await this.db.riskFlag.aggregate({
      where: { userId, ...activeRisk() },
      _sum: { points: true },
    });
    return row._sum.points ?? 0;
  }
  async list(
    actor: AuthenticatedUser,
    { page, userId, view }: ListRiskDto,
  ): Promise<RiskPage> {
    const all = has(actor, 'risk.read', 'all');
    const own = has(actor, 'risk.read', 'own');
    const sessions = has(actor, 'risk.readSession');
    const managed = all || sessions;
    const active = activeRisk();
    const priority =
      all && view === 'high'
        ? await this.db.riskFlag.groupBy({
            by: ['userId'],
            where: active,
            _sum: { points: true },
            having: { points: { _sum: { gte: 70 } } },
          })
        : null;
    const rows = await this.db.riskFlag.findMany({
      where: {
        ...(all
          ? {}
          : {
              OR: [
                ...(own && view !== 'referred'
                  ? [{ userId: actor.userId }]
                  : []),
                ...(sessions ? [{ session: { createdBy: actor.userId } }] : []),
              ],
            }),
        ...(managed && userId ? { userId } : {}),
        ...(view === 'active' || priority ? active : {}),
        ...(priority
          ? { AND: { userId: { in: priority.map((r) => r.userId) } } }
          : {}),
        ...(view === 'referred' && managed ? { referral: { not: null } } : {}),
      },
      include: {
        session: { select: { title: true, createdBy: true } },
        audit: { select: { metadata: true } },
        user: {
          select: {
            code: true,
            account:
              this.db.sourceId === 1
                ? { select: { username: true, status: true } }
                : false,
          },
        },
      },
      orderBy: { id: 'desc' },
      skip: (page - 1) * 20,
      take: 21,
    });
    const [accounts, devices]: [
      { userId: number; status: string; _sum: { points: number | null } }[],
      { device: string | null; _sum: { points: number | null } }[],
    ] = await Promise.all([
      !all && !own
        ? []
        : this.db.riskFlag.groupBy({
            by: ['userId', 'status'],
            where: {
              userId: {
                in: all ? rows.map((r) => r.userId) : [actor.userId],
              },
              ...active,
            },
            _sum: { points: true },
          }),
      !all
        ? []
        : this.db.riskFlag.groupBy({
            by: ['device'],
            where: {
              device: { in: rows.flatMap((r) => (r.device ? [r.device] : [])) },
              ...active,
            },
            _sum: { points: true },
          }),
    ]);
    return {
      hasMore: rows.length > 20,
      items: rows.slice(0, 20).map((r) => ({
        id: r.id,
        sessionId: r.sessionId,
        title: r.session.title,
        userId: r.userId,
        username: r.user.account?.username ?? r.user.code,
        createdAt: r.createdAt.toISOString(),
        status: r.status as RiskStatus,
        kind: r.kind as RiskKind,
        points: r.points,
        active:
          r.createdAt > active.createdAt.gt &&
          active.status.in.includes(r.status),
        device: all ? r.device : null,
        deviceScore:
          all && r.device
            ? (devices.find((d) => d.device === r.device)?._sum.points ?? 0)
            : null,
        score:
          !all && !(own && r.userId === actor.userId)
            ? null
            : accounts.reduce(
                (sum, a) =>
                  sum + (a.userId === r.userId ? (a._sum.points ?? 0) : 0),
                0,
              ),
        confirmedScore: all
          ? (accounts.find(
              (a) => a.userId === r.userId && a.status === 'CONFIRMED',
            )?._sum.points ?? 0)
          : null,
        auditId: all ? r.auditId.toString() : null,
        sharedLogin:
          !all && !(sessions && r.session.createdBy === actor.userId)
            ? undefined
            : sharedPair(r.audit.metadata),
        explanation:
          !all && !(own && r.userId === actor.userId) ? null : r.explanation,
        referral:
          !all && !(sessions && r.session.createdBy === actor.userId)
            ? null
            : r.referral,
        decision: all ? r.decision : null,
        locked: all && r.user.account?.status === 'locked',
      })),
    };
  }

  async change(
    actor: AuthenticatedUser,
    id: number,
    action: RiskAction,
    note: string,
  ) {
    if (id < 1 || id > 2147483647) return false;
    return this.db.$transaction(
      async (tx) => {
        const flag = await tx.riskFlag.findFirst({
          where: { id, ...target(actor, action) },
        });
        if (!flag) hidden();
        const { userId } = flag;
        if (action === 'LOCK' || action === 'UNLOCK') {
          const lock = action === 'LOCK';
          if (lock) {
            const sum = await tx.riskFlag.aggregate({
              where: { userId, ...activeRisk(), status: 'CONFIRMED' },
              _sum: { points: true },
            });
            if ((sum._sum.points ?? 0) < 100) return false;
          }
          if (this.db.sourceId !== 1) return false;
          const changed = await tx.account.updateMany({
            where: {
              userId,
              user: { access: { riskLockable: true } },
              status: lock ? 'active' : 'locked',
            },
            data: { status: lock ? 'locked' : 'active' },
          });
          if (!changed.count) return false;
          if (lock)
            await tx.refreshSession.updateMany({
              where: { account: { userId }, revokedAt: null },
              data: { revokedAt: new Date() },
            });
        } else {
          const data: Prisma.RiskFlagUpdateManyMutationInput =
            action === 'EXPLAIN'
              ? { explanation: note }
              : action === 'REFER'
                ? { referral: note }
                : {
                    status:
                      action === 'CONFIRM'
                        ? 'CONFIRMED'
                        : action === 'DISMISS'
                          ? 'DISMISSED'
                          : 'CLEARED',
                    decision: note,
                  };
          const result = await tx.riskFlag.updateMany({
            where: {
              id,
              ...target(actor, action),
              ...activeRisk(),
              ...(action === 'CONFIRM' || action === 'DISMISS'
                ? { status: 'OPEN' }
                : {}),
              ...(action === 'EXPLAIN' ? { explanation: null } : {}),
              ...(action === 'REFER' ? { referral: null } : {}),
            },
            data,
          });
          if (!result.count) return false;
        }
        await tx.auditLog.create({
          data: {
            entityType: AuditEntityType.RISK_FLAG,
            entityId: String(id),
            actorId: actor.userId,
            action: AuditAction.RISK_UPDATED,
            reason: note,
            metadata: { action, userId, sessionId: flag.sessionId },
            newValue: { status: action },
          },
        });
        return true;
      },
      { isolationLevel: 'Serializable' },
    );
  }
}
