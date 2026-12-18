import { Body, Controller, Post, HttpCode, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { AnalyticsService } from './analytics.service';

@Controller('v0/attendance/analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'organizer')
export class AnalyticsController {
  constructor(private readonly service: AnalyticsService) {}
  @Post('query')
  @HttpCode(200)
  query(@CurrentUser() viewer: AuthenticatedUser, @Body() body: unknown) {
    return this.service.query(viewer, body);
  }
}
