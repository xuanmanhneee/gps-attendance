import { Inject, Injectable, ForbiddenException } from '@nestjs/common';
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
  query(viewer: AuthenticatedUser, body: unknown) {
    if (viewer.role !== 'admin' && viewer.role !== 'organizer')
      throw new ForbiddenException();
    validateAnalyticsQuery(body);
    return this.repository.query(
      body,
      new Date(),
      viewer.role === 'admin' ? null : viewer.userId,
    );
  }
}
