import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AdminDeviceBindingRequestResponse,
  ApiResponse,
  DeviceBindingRequestResponse,
} from '@gps-attendance/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { RejectDeviceBindingRequestDto } from './dto/reject-device-binding-request.dto';
import { DeviceBindingRequestService } from './device-binding-request.service';

@ApiTags('device-binding-requests')
@ApiBearerAuth()
@Controller('v0/admin/device-binding-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminDeviceBindingRequestController {
  constructor(
    private readonly deviceBindingRequestService: DeviceBindingRequestService,
  ) {}

  @ApiOperation({
    summary: 'Lấy danh sách yêu cầu gắn thiết bị đang chờ duyệt',
  })
  @Roles('admin', 'organizer')
  @Get()
  async listPending(): Promise<
    ApiResponse<AdminDeviceBindingRequestResponse[]>
  > {
    const data = await this.deviceBindingRequestService.listPending();
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Duyệt yêu cầu gắn thiết bị' })
  @Roles('admin', 'organizer')
  @Post(':id/approve')
  async approve(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<DeviceBindingRequestResponse>> {
    const data = await this.deviceBindingRequestService.approve(
      id,
      user.userId,
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Từ chối yêu cầu gắn thiết bị' })
  @Roles('admin', 'organizer')
  @Post(':id/reject')
  async reject(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RejectDeviceBindingRequestDto,
  ): Promise<ApiResponse<DeviceBindingRequestResponse>> {
    const data = await this.deviceBindingRequestService.reject(
      id,
      user.userId,
      dto?.note,
    );
    return { success: true, data };
  }
}
