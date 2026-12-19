import type { Request, Response, NextFunction } from 'express';
import { AuditEntityType, AuditAction } from '@gps-attendance/shared';
import { writeRequest } from '../common/logging/request-file';
import { riskKinds } from '../risk/risk-policy';
import { activity, type RequestActivity } from './request-activity';
import type { AuditLogService } from './audit-log.service';
import type { AuditEntry } from './audit-log.model';

export function requestEntries(
  route: string,
  status: number,
  ctx: RequestActivity,
): AuditEntry[] {
  const {
    userId,
    sessionId,
    device,
    shared,
    play,
    integrity,
    member,
    result,
    reasons,
    code,
  } = ctx;
  const failed = status >= 400;
  if (/^\/v2\/(admin|user)\/auth\/login$/i.test(route)) {
    return [
      {
        entityType: AuditEntityType.AUTH,
        entityId: String(userId ?? 'unknown'),
        actorId: userId,
        action: failed ? AuditAction.LOGIN_FAILED : AuditAction.LOGIN_SUCCESS,
        reason: failed ? (code ?? 'HTTP_' + status) : undefined,
      },
    ];
  }
  if (sessionId === undefined || !userId) return [];
  const entry: AuditEntry = {
    entityType: AuditEntityType.ATTENDANCE_SESSION,
    entityId: String(sessionId),
    actorId: userId,
    flags: riskKinds(ctx).map((kind) => ({ kind, device, userId, sessionId })),
    action: 'CHECK_IN_' + (result ?? 'REJECTED'),
    reason:
      reasons?.join(', ') || code || (failed ? 'HTTP_' + status : undefined),
    metadata: { device, member, integrity: integrity ?? 'NOT_EVALUATED', play },
  };
  return shared
    ? [
        entry,
        {
          ...entry,
          flags: undefined,
          action: AuditAction.DEVICE_SHARED,
          reason: undefined,
        },
      ]
    : [entry];
}

let requests = 0,
  elapsed = 0,
  attempts = 0;
const rejected: Record<string, number> = Object.create(null);
export function requestMetrics() {
  return {
    requests,
    meanMs: requests ? Math.round(elapsed / requests) : 0,
    attempts,
    rejected: { ...rejected },
  };
}

export function requestAudit(audit: AuditLogService) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ctx: RequestActivity = {};
    const start = performance.now();
    res.once('finish', () => {
      const route: string = req.route?.path ?? 'unmatched';
      const status = res.statusCode;
      const events =
        req.method === 'POST' ? requestEntries(route, status, ctx) : [];
      const line = {
        userId: (req.user as { userId?: number } | undefined)?.userId,
        method: req.method,
        route,
        status,
        ms: Math.round(performance.now() - start),
        actions: events.map((event) => event.action),
        ...ctx,
      };
      if (ctx.operation)
        events.push({
          actorId: line.userId,
          entityType: 'PERMISSION',
          entityId: String(ctx.resource ?? route).slice(0, 100),
          action: ctx.operation,
          metadata: {
            sourceId: ctx.sourceId,
            subject: ctx.subject,
            connectionId: ctx.connectionId,
            route,
            status,
          },
        });
      requests++;
      elapsed += line.ms;
      if (events[0]?.action.startsWith('CHECK_IN_')) {
        attempts++;
        if (events[0].action === AuditAction.CHECK_IN_REJECTED) {
          for (const reason of new Set(
            ctx.reasons?.length ? ctx.reasons : [ctx.code ?? 'UNKNOWN'],
          )) {
            rejected[reason] = (rejected[reason] ?? 0) + 1;
          }
        }
      }
      void writeRequest(line).catch(() =>
        console.error('Request log write failed'),
      );
      const [first, ...related] = ctx.recorded ? events.slice(1) : events;
      if (first)
        void audit
          .record(first, ...related)
          .catch(() => console.error('Audit write failed', first.action));
    });
    activity.run(ctx, next);
  };
}
