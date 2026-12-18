import { Require } from '../permissions/policy';
import { Body, Controller, Post, HttpCode } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { AnalyticsService } from './analytics.service';

@Controller('v2/attendance/analytics')
export class AnalyticsController {
  constructor(private readonly service: AnalyticsService) {}
  @Require('analytics.read')
  @Post('query')
  @HttpCode(200)
  query(@CurrentUser() viewer: AuthenticatedUser, @Body() body: unknown) {
    return this.service.query(viewer, body);
  }
}
