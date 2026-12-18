import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  ApiResponse,
  DeviceBindingRequestResponse,
} from '@gps-attendance/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { CreateDeviceBindingRequestDto } from './dto/create-device-binding-request.dto';
import { DeviceBindingRequestService } from './device-binding-request.service';

@ApiTags('device-binding-requests')
@ApiBearerAuth()
@Controller('v0/devices/me/binding-request')
@UseGuards(JwtAuthGuard)
export class DeviceBindingRequestController {
  constructor(
    private readonly deviceBindingRequestService: DeviceBindingRequestService,
  ) {}

  @ApiOperation({ summary: 'Lấy yêu cầu gắn thiết bị gần nhất của tài khoản' })
  @Get()
  async getMyRequest(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<DeviceBindingRequestResponse | null>> {
    const data = await this.deviceBindingRequestService.getLatestForUser(
      user.userId,
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Gửi yêu cầu gắn thiết bị hiện tại với tài khoản' })
  @Post()
  async submit(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateDeviceBindingRequestDto,
  ): Promise<ApiResponse<DeviceBindingRequestResponse>> {
    const data = await this.deviceBindingRequestService.submit(
      user.userId,
      dto,
    );
    return { success: true, data };
  }
}
