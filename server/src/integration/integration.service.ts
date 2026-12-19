import {
  Inject,
  Injectable,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  IntegrationErrorCode,
  REVIEW_RESOLUTION_WINDOW_MS,
} from '@gps-attendance/shared';
import { SessionsService } from '../sessions/sessions.service';
import { SessionQueryService } from '../sessions/session-query.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { authorize, hidden } from '../permissions/policy';
import type {
  CreateIntegrationSessionDto,
  IntegrationAnalyticsDto,
} from './dto/integration.dto';
import {
  INTEGRATION_REPOSITORY,
  type IntegrationRepository,
} from './integration.repository';
export function digest(dto: CreateIntegrationSessionDto) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        dto.title,
        dto.latitude,
        dto.longitude,
        dto.radius,
        new Date(dto.openAt).toISOString(),
        new Date(dto.closeAt).toISOString(),
        [...dto.participantCodes].sort(),
      ]),
    )
    .digest('hex');
}
@Injectable()
export class IntegrationService {
  constructor(
    @Inject(INTEGRATION_REPOSITORY)
    private readonly repo: IntegrationRepository,
    private readonly sessions: SessionsService,
    private readonly query: SessionQueryService,
    private readonly analytics: AnalyticsService,
  ) {}
  async create(dto: CreateIntegrationSessionDto) {
    const actor = authorize('session.create');
    const { externalId, participantCodes, ...input } = dto;
    const integrationDigest = digest(dto);
    const previous = await this.repo.lookup(externalId, 'session.create');
    const replay = (row: NonNullable<typeof previous>) => {
      if (row.integrationDigest !== integrationDigest)
        throw new ConflictException({
          code: IntegrationErrorCode.EXTERNAL_ID_CONFLICT,
          message: 'Mã phiên đã được sử dụng',
        });
      if (row.schedulePending) throw new ServiceUnavailableException();
      return {
        externalId,
        status: row.status,
        participantCount: participantCodes.length,
      };
    };
    if (previous) return replay(previous);
    await this.repo.validateRoster(participantCodes);
    try {
      const row = await this.sessions.create(
        {
          ...input,
          participantCriteria: {
            codeFilter: { include: participantCodes, exclude: [] },
          },
        },
        actor.userId,
        { externalId, integrationDigest },
      );
      return {
        externalId,
        status: row.status,
        participantCount: participantCodes.length,
      };
    } catch (error) {
      if ((error as { code?: string })?.code !== 'P2002') throw error;
      const row = await this.repo.lookup(externalId, 'session.create');
      if (!row) throw error;
      return replay(row);
    }
  }
  async read(externalId: string, action: 'session.read' | 'record.read') {
    const actor = authorize(action);
    const row = (await this.repo.lookup(externalId, action)) ?? hidden();
    if (row.schedulePending) throw new ServiceUnavailableException();
    const detail = await this.query.getDetail(row.id, actor, action);
    const finalized =
      !!row.flushedAt &&
      detail.status !== 'cancelled' &&
      Date.parse(detail.closeAt) + REVIEW_RESOLUTION_WINDOW_MS <= Date.now();
    if (action === 'record.read')
      return {
        externalId,
        finalized,
        records: detail.participants.map((p) => ({
          code: p.user.code,
          fullname: p.user.fullname,
          status: p.status,
          checkedInAt: p.checkedInAt,
        })),
      };
    const { title, status, openAt, closeAt, allowedActions } = detail;
    return {
      externalId,
      title,
      status,
      openAt,
      closeAt,
      allowedActions,
      participantCount:
        detail.plannedParticipants?.length ?? detail.participants.length,
      finalized,
    };
  }
  async cancel(externalId: string) {
    const actor = authorize('session.cancel');
    const row =
      (await this.repo.lookup(externalId, 'session.cancel')) ?? hidden();
    if (row.status !== 'cancelled')
      await this.sessions.cancel(row.id, actor.userId);
    return { externalId, status: 'cancelled' };
  }
  async report({ externalIds, scope, skip }: IntegrationAnalyticsDto) {
    const actor = authorize('analytics.read');
    const rows = await this.repo.report(externalIds);
    const ids = new Map(rows.map((s) => [s.id, s.externalId]));
    const report = await this.analytics.query(actor, {
      scope,
      skip,
      take: 500,
      where: { sessionId: { in: [...ids.keys()] } },
      groupBy: { sessionId: true, userCode: true },
      select: {
        present: true,
        absent: true,
        late: true,
        excused: true,
        pending: true,
        unmarked: true,
      },
    });
    if (
      JSON.stringify(rows) !==
      JSON.stringify(await this.repo.report(externalIds))
    )
      throw new ConflictException({
        code: IntegrationErrorCode.REPORT_CHANGED,
        message: 'Dữ liệu đã thay đổi. Hãy tải lại báo cáo.',
      });
    const asOf = Date.parse(report.asOf);
    return {
      ...report,
      sessions: rows.map((s) => ({
        externalId: s.externalId,
        revision: s.updatedAt.toISOString(),
        size: s.size,
        cancelled: s.cancelled,
        started: s.openAt.getTime() <= asOf,
        finalized:
          !s.cancelled &&
          !!s.flushedAt &&
          s.closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS <= asOf,
      })),
      rows: report.rows.map(({ sessionId, ...r }) => ({
        ...r,
        externalId: ids.get(sessionId!),
      })),
    };
  }
}
