import { Injectable } from '@nestjs/common';
import { RiskPoints } from '@gps-attendance/shared';
import { Prisma } from '#prisma/generated/client';
import { PrismaService } from '#prisma/prisma.service';
import type {
  AuditEntry,
  AuditLogQuery,
  AuditLogRecord,
} from '../audit-log.model';
import type { IAuditLogRepository } from '../audit-log.repository';

import type { ActivityItem, ActivityPage } from '@gps-attendance/shared';
import type { ListActivityDto } from '../dto/list-activity.dto';

@Injectable()
export class PrismaAuditLogRepository implements IAuditLogRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    query: ListActivityDto,
    ownerId: number | null,
  ): Promise<ActivityPage> {
    const { page, account, action, sessionId, device, from, until } = query;
    const all = ownerId === null;
    const where: Prisma.Sql[] = [];
    if (!all)
      where.push(Prisma.sql`s.created_by=${ownerId} AND (
      (l.entity_type='AttendanceSession' AND l.metadata->>'member'='true' AND l.action IN ('CHECK_IN_VALID','CHECK_IN_REVIEW','CHECK_IN_ACTION_REQUIRED','CHECK_IN_REJECTED','DEVICE_SHARED'))
      OR (l.entity_type='AttendanceRecord' AND l.action IN ('REVIEW_RESOLVED','RECORD_CORRECTED')))`);
    if (query.participantId)
      where.push(
        Prisma.sql`((l.entity_type='AttendanceSession' AND l.actor_id=${query.participantId}) OR (l.entity_type='AttendanceRecord' AND split_part(l.entity_id,':',2)=${String(query.participantId)}))`,
      );
    if (account)
      where.push(Prisma.sql`strpos(lower(a.username),lower(${account})) > 0`);
    if (action) where.push(Prisma.sql`l.action=${action}`);
    if (sessionId) where.push(Prisma.sql`s.id=${sessionId}`);
    if (from) where.push(Prisma.sql`l.created_at>=${new Date(from)}`);
    if (until) where.push(Prisma.sql`l.created_at<${new Date(until)}`);
    const deviceKey = Prisma.sql`coalesce(l.metadata->>'device',left(d.fingerprint,16))`;
    if (all && device)
      where.push(
        Prisma.sql`strpos(${deviceKey},lower(${device.slice(0, 16)})) > 0`,
      );
    const limit = 20;
    const rows = await this.prisma.$queryRaw<
      (Omit<ActivityItem, 'createdAt'> & { createdAt: Date })[]
    >(Prisma.sql`
      SELECT l.id::text AS id,l.created_at AS "createdAt",l.action,a.username AS actor,
        l.entity_type AS "entityType",l.entity_id AS "entityId",
        nullif(concat_ws(' · ',coalesce(l.new_value->>'trustStatus',l.new_value->>'status'),l.reason),'') AS reason,
        ${all ? deviceKey : Prisma.sql`NULL`} AS device,
        l.metadata->>'integrity' AS integrity,
        ${all ? Prisma.sql`l.metadata->'play'` : Prisma.sql`NULL`} AS play
      FROM audit_logs l
      LEFT JOIN accounts a ON a.user_id=l.actor_id
      LEFT JOIN attendance_sessions s ON l.entity_type IN ('AttendanceSession','AttendanceRecord')
        AND s.id::text=split_part(l.entity_id,':',1)
      LEFT JOIN registered_devices d ON l.entity_type='RegisteredDevice' AND d.id::text=l.entity_id
      ${where.length ? Prisma.sql`WHERE ${Prisma.join(where, ' AND ')}` : Prisma.empty}
      ORDER BY l.created_at DESC,l.id DESC LIMIT ${limit + 1} OFFSET ${(page - 1) * limit}
    `);
    return {
      items: rows
        .slice(0, limit)
        .map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      hasMore: rows.length > limit,
    };
  }

  async create(entry: AuditEntry, ...related: AuditEntry[]): Promise<void> {
    const data = ({
      flags,
      ...event
    }: AuditEntry): Prisma.AuditLogCreateManyInput => ({
      ...event,
      oldValue: event.oldValue as Prisma.InputJsonValue | undefined,
      newValue: event.newValue as Prisma.InputJsonValue | undefined,
      metadata: event.metadata as Prisma.InputJsonValue | undefined,
    });
    const events = [entry, ...related];
    if (!events.some((e) => e.flags?.length)) {
      await this.prisma.auditLog.createMany({ data: events.map(data) });
      return;
    }
    await Promise.all(
      events.map((event) =>
        this.prisma.auditLog.create({
          select: { id: true },
          data: {
            ...data(event),
            riskFlags: event.flags?.length
              ? {
                  createMany: {
                    skipDuplicates: true,
                    data: event.flags.map((f) => ({
                      ...f,
                      points: RiskPoints[f.kind],
                    })),
                  },
                }
              : undefined,
          },
        }),
      ),
    );
  }

  async find(query: AuditLogQuery): Promise<AuditLogRecord[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        actorId: query.actorId,
        entityType: query.entityType,
        action: query.action,
      },
      orderBy: { createdAt: 'desc' },
    });

    return rows.map((row) => ({
      id: row.id.toString(),
      entityType: row.entityType,
      entityId: row.entityId,
      action: row.action,
      actorId: row.actorId,
      reason: row.reason ?? undefined,
      oldValue: row.oldValue,
      newValue: row.newValue,
      metadata: row.metadata,
      createdAt: row.createdAt,
    }));
  }
}
