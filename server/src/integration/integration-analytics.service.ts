import {
  Inject,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { REVIEW_RESOLUTION_WINDOW_MS } from '@gps-attendance/shared';
import { AnalyticsService } from '../analytics/analytics.service';
import type { IntegrationAnalyticsDto } from './dto/integration.dto';
import type { IIntegrationSessionLinkRepository } from './integration-session-link.repository';
import { INTEGRATION_SESSION_LINK_REPOSITORY } from './integration-session-link.token';

@Injectable()
export class IntegrationAnalyticsService {
  constructor(
    @Inject(INTEGRATION_SESSION_LINK_REPOSITORY)
    private readonly links: IIntegrationSessionLinkRepository,
    private readonly analytics: AnalyticsService,
  ) {}

  async query({
    externalIds,
    organizerCode,
    scope,
    skip,
  }: IntegrationAnalyticsDto) {
    const sessions = await this.links.reportSessions(
      externalIds,
      organizerCode,
    );
    if (!sessions.length || sessions.length !== externalIds.length)
      throw new NotFoundException({
        code: 'INTEGRATION_SESSION_NOT_FOUND',
        message: 'Không tìm thấy phiên thuộc người tổ chức.',
      });
    const byId = new Map(sessions.map((s) => [s.id, s.externalId]));
    const report = await this.analytics.query(
      {
        userId: sessions[0].createdBy,
        username: organizerCode,
        role: 'organizer',
      },
      {
        scope,
        skip,
        take: 500,
        where: { sessionId: { in: [...byId.keys()] } },
        groupBy: { sessionId: true, userCode: true },
        select: {
          present: true,
          absent: true,
          late: true,
          excused: true,
          pending: true,
          unmarked: true,
        },
      },
    );
    const after = await this.links.reportSessions(externalIds, organizerCode);
    const versions = new Map(after.map((s) => [s.id, s]));
    if (
      sessions.some((s) => {
        const current = versions.get(s.id);
        return (
          !current ||
          current.revision !== s.revision ||
          current.cancelled !== s.cancelled ||
          current.flushedAt?.getTime() !== s.flushedAt?.getTime() ||
          current.size !== s.size
        );
      })
    )
      throw new ConflictException({
        code: 'INTEGRATION_REPORT_CHANGED',
        message: 'Dữ liệu đã thay đổi, hãy tải lại báo cáo.',
      });
    const asOf = Date.parse(report.asOf);
    return {
      ...report,
      sessions: sessions
        .sort((a, b) => a.id - b.id)
        .map((s) => ({
          externalId: s.externalId,
          revision: s.revision,
          size: s.size,
          cancelled: s.cancelled,
          started: s.openAt.getTime() <= asOf,
          finalized:
            !s.cancelled &&
            !!s.flushedAt &&
            s.closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS <= asOf,
        })),
      rows: report.rows.map(({ sessionId, ...row }) => ({
        ...row,
        externalId: byId.get(sessionId!),
      })),
    };
  }
}
