import {
  attendanceRates,
  AttendanceSessionErrorCode,
  type AbsenceReport,
} from '@gps-attendance/shared';
import type { StatisticsDto } from '../sessions/dto/session-query.dto';
import {
  Inject,
  Injectable,
  ForbiddenException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import type { IAnalyticsRepository } from './analytics.repository';
import { ANALYTICS_REPOSITORY } from './analytics.repository.token';
import { validateAnalyticsQuery } from './dto/analytics-query.dto';

@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(ANALYTICS_REPOSITORY)
    private readonly repository: IAnalyticsRepository,
  ) {}
  private creatorId(viewer: AuthenticatedUser) {
    if (viewer.role !== 'admin' && viewer.role !== 'organizer')
      throw new ForbiddenException();
    return viewer.role === 'admin' ? null : viewer.userId;
  }
  query(viewer: AuthenticatedUser, body: unknown) {
    const creatorId = this.creatorId(viewer);
    validateAnalyticsQuery(body);
    return this.repository.query(body, new Date(), creatorId);
  }
  // Giữ hợp đồng GET cũ. Tổng hợp các nhóm trong cùng lần đọc để phần tổng và danh sách luôn khớp.
  async statistics(
    viewer: AuthenticatedUser,
    { from, until, sessionId, code }: StatisticsDto,
  ) {
    const creatorId = this.creatorId(viewer);
    if (
      (from !== undefined && !Number.isFinite(Date.parse(from))) ||
      (until !== undefined && !Number.isFinite(Date.parse(until))) ||
      (from && until && Date.parse(from) >= Date.parse(until))
    )
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Khoảng thời gian báo cáo không hợp lệ.',
      });
    try {
      const { rows, provisional } = await this.repository.query(
        {
          scope: 'all',
          take: null,
          where: {
            openAt: { gte: from, lt: until },
            ...(sessionId ? { sessionId: { equals: sessionId } } : {}),
            ...(code ? { userCode: { equals: code } } : {}),
          },
          select: {
            total: true,
            present: true,
            late: true,
            absent: true,
            excused: true,
            pending: true,
            unmarked: true,
            finalizedTotal: true,
            finalizedExcused: true,
            provisionalCount: true,
            absentSessionIds: true,
          },
          groupBy: { userCode: true },
        },
        new Date(),
        creatorId,
      );
      const counts = {
        total: 0,
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
        pending: 0,
        unmarked: 0,
      };
      const absences: AbsenceReport[] = rows.map((row) => {
        for (const key of Object.keys(counts) as (keyof typeof counts)[])
          counts[key] += row[key]!;
        return {
          code: row.userCode!,
          total: row.finalizedTotal!,
          absent: row.absentSessionIds!,
          excused: row.finalizedExcused!,
          pending: row.pending!,
          unmarked: row.unmarked!,
          provisional: row.provisionalCount!,
        };
      });
      return { ...counts, ...attendanceRates(counts), provisional, absences };
    } catch (error) {
      if (error instanceof ServiceUnavailableException)
        throw new ServiceUnavailableException(
          {
            code: AttendanceSessionErrorCode.RECORD_UNAVAILABLE,
            message: 'Thiếu dữ liệu điểm danh. Cần đối soát phiên.',
          },
          { cause: error },
        );
      throw error;
    }
  }
}
