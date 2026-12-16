import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ApiResponse } from '@gps-attendance/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { DeviceTrustService } from './device-trust.service';

@ApiTags('devices')
@ApiBearerAuth()
@Controller('v0/devices')
@UseGuards(JwtAuthGuard)
export class MyDeviceController {
  constructor(private readonly deviceTrustService: DeviceTrustService) {}

  @ApiOperation({ summary: 'Lấy thiết bị đang gắn với tài khoản hiện tại' })
  @Get('me')
  async getMyDevice(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<Awaited<ReturnType<DeviceTrustService['getMyDevice']>>>> {
    const data = await this.deviceTrustService.getMyDevice(user.userId);
    return { success: true, data };
  }
}
