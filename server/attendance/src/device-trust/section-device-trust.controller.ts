import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ApiResponse } from '@gps-attendance/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { CourseScopeGuard } from '../course-scope/course-scope.guard';
import { CourseScopeTarget } from '../course-scope/course-scope.decorator';
import { RejectDeviceBindingRequestDto } from './dto/reject-device-binding-request.dto';
import { BatchReviewDeviceBindingRequestsDto } from './dto/batch-review-device-binding-requests.dto';
import { ReplaceDeviceDto } from './dto/replace-device.dto';
import { UpdateDeviceTrustDto } from './dto/update-device-trust.dto';
import { DeviceBindingRequestService } from './device-binding-request.service';
import { DeviceTrustService } from './device-trust.service';
import { DeviceTrustDelegationRequestService } from './device-trust-delegation-request.service';
import { CreateDeviceTrustDelegationRequestDto } from './dto/create-device-trust-delegation-request.dto';

@ApiTags('section-device-trust')
@ApiBearerAuth()
@Controller('v0/attendance-sessions/sections/:sectionId')
@UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
@CourseScopeTarget('section', 'sectionId')
@Roles('admin', 'organizer')
export class SectionDeviceTrustController {
  constructor(
    private readonly deviceTrustService: DeviceTrustService,
    private readonly deviceBindingRequestService: DeviceBindingRequestService,
    private readonly delegationRequestService: DeviceTrustDelegationRequestService,
  ) {}

  @ApiOperation({ summary: 'List enrolled students and device status' })
  @Get('devices')
  async listDevices(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<
    ApiResponse<
      Awaited<ReturnType<DeviceTrustService['listDevicesForSection']>>
    >
  > {
    const data = await this.deviceTrustService.listDevicesForSection(
      sectionId,
      user,
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Get the latest device-trust delegation request' })
  @Get('device-trust-delegation-request')
  async getDelegationRequest(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.delegationRequestService.getLatestForSection(
      sectionId,
      user,
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Request device-trust delegation for this section' })
  @Post('device-trust-delegation-request')
  @Roles('organizer')
  async submitDelegationRequest(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Body() dto: CreateDeviceTrustDelegationRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.delegationRequestService.submit(
      sectionId,
      user,
      dto.note,
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Approve a device binding request for this section' })
  @Post('device-binding-requests/:requestId/approve')
  async approveBindingRequest(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Param('requestId', ParseIntPipe) requestId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RejectDeviceBindingRequestDto,
  ) {
    const data = await this.deviceBindingRequestService.approve(
      requestId,
      user.userId,
      { sectionId, actor: user, note: dto?.note },
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Reject a device binding request for this section' })
  @Post('device-binding-requests/:requestId/reject')
  async rejectBindingRequest(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Param('requestId', ParseIntPipe) requestId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RejectDeviceBindingRequestDto,
  ) {
    const data = await this.deviceBindingRequestService.reject(
      requestId,
      user.userId,
      dto?.note,
      { sectionId, actor: user },
    );
    return { success: true, data };
  }

  @ApiOperation({
    summary: 'Batch review pending device binding requests for this section',
  })
  @Post('device-binding-requests/batch-review')
  async batchReviewBindingRequests(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Body() dto: BatchReviewDeviceBindingRequestsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.deviceBindingRequestService.batchReview(
      sectionId,
      user,
      dto.requestIds,
      dto.action,
      dto.note,
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Update the trust status of a section student device' })
  @Patch('devices/:deviceId/trust')
  async updateTrust(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Param('deviceId', ParseIntPipe) deviceId: number,
    @Body() dto: UpdateDeviceTrustDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.deviceTrustService.updateTrust(
      deviceId,
      user.userId,
      dto,
      user.role,
      sectionId,
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Replace a section student device' })
  @Post('devices/:deviceId/replace')
  async replaceDevice(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Param('deviceId', ParseIntPipe) deviceId: number,
    @Body() dto: ReplaceDeviceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.deviceTrustService.replaceDevice(
      deviceId,
      user.userId,
      dto,
      user.role,
      sectionId,
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Reset a section student device' })
  @Delete('devices/:deviceId')
  async resetDevice(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Param('deviceId', ParseIntPipe) deviceId: number,
    @Query('note') note: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.deviceTrustService.resetDevice(
      deviceId,
      user.userId,
      note,
      user.role,
      sectionId,
    );
    return { success: true, data };
  }
}
