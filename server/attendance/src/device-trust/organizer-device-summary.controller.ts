import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ApiResponse } from '@gps-attendance/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { DeviceTrustService } from './device-trust.service';

@ApiTags('section-device-trust')
@ApiBearerAuth()
@Controller('v0/attendance-sessions/device-binding-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('organizer')
export class OrganizerDeviceSummaryController {
  constructor(private readonly deviceTrustService: DeviceTrustService) {}

  @ApiOperation({
    summary: 'Count pending device requests in delegated teaching sections',
  })
  @Get('pending-count')
  async getPendingCount(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<{ pendingCount: number }>> {
    return {
      success: true,
      data: await this.deviceTrustService.countPendingBindingRequestsForOrganizer(
        user.userId,
      ),
    };
  }
}
