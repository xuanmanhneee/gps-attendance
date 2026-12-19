import { sessionScope, rejectGrants, authorize } from '../permissions/policy';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../permissions/actor';
import type { IAnalyticsRepository } from './analytics.repository';
import { ANALYTICS_REPOSITORY } from './analytics.repository.token';
import { validateAnalyticsQuery } from './dto/analytics-query.dto';

@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(ANALYTICS_REPOSITORY)
    private readonly repository: IAnalyticsRepository,
  ) {}
  query(viewer: Actor, body: unknown) {
    const actor = authorize('analytics.read', viewer.userId);
    const scope = sessionScope(actor, 'analytics.read');
    rejectGrants(body);
    validateAnalyticsQuery(body);
    return this.repository.query(
      body,
      new Date(),
      scope.all
        ? null
        : scope.assigned.length || scope.units.length
          ? scope
          : viewer.userId,
    );
  }
}
