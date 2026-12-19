import { Require } from '../permissions/policy';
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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  DeviceNoteDto,
  ResolveDeviceRequestDto,
  ListDevicesDto,
  ReplaceDeviceDto,
  UpdateDeviceTrustDto,
} from './dto/device-trust.dto';
import { DeviceTrustService } from './device-trust.service';

@ApiTags('device-trust')
@ApiBearerAuth()
@Controller('v2/admin/devices')
export class DeviceTrustController {
  constructor(private readonly devices: DeviceTrustService) {}

  @Require('device.read', 'all')
  @Get()
  @ApiOperation({ summary: 'Tra cứu thiết bị đã đăng ký' })
  listDevices(@Query() query: ListDevicesDto) {
    return this.devices.listDevices(query);
  }

  @Require('device.request.read', 'all')
  @Get('requests')
  requests() {
    return this.devices.requests();
  }

  @Require('device.request.decide')
  @Post('requests/:id/decision')
  decide(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ResolveDeviceRequestDto,
  ) {
    return this.devices.decide(id, user.userId, dto.status, dto.note);
  }

  @Require('device.trust')
  @Patch(':id/trust')
  @ApiOperation({ summary: 'Duyệt, chặn hoặc bỏ duyệt thiết bị' })
  updateTrust(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateDeviceTrustDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.devices.updateTrust(id, user.userId, dto);
  }

  @Require('device.replace')
  @Post(':id/replace')
  @ApiOperation({ summary: 'Thay thế thiết bị' })
  replaceDevice(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReplaceDeviceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.devices.replaceDevice(id, user.userId, dto);
  }

  @Require('device.reset')
  @Delete(':id')
  @ApiOperation({ summary: 'Xóa liên kết thiết bị' })
  resetDevice(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: DeviceNoteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.devices.resetDevice(id, user.userId, query.note);
  }
}
