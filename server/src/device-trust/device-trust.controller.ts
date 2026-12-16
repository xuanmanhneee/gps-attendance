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
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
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
@Controller('v0/admin/devices')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'organizer')
export class DeviceTrustController {
  constructor(private readonly devices: DeviceTrustService) {}

  @Get()
  @ApiOperation({ summary: 'Tra cứu thiết bị đã đăng ký' })
  listDevices(@Query() query: ListDevicesDto) {
    return this.devices.listDevices(query);
  }

  @Get('requests')
  @Roles('admin')
  requests() {
    return this.devices.requests();
  }

  @Post('requests/:id/decision')
  @Roles('admin')
  decide(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ResolveDeviceRequestDto,
  ) {
    return this.devices.decide(id, user.userId, dto.status, dto.note);
  }

  @Patch(':id/trust')
  @ApiOperation({ summary: 'Duyệt, chặn hoặc bỏ duyệt thiết bị' })
  updateTrust(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateDeviceTrustDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.devices.updateTrust(id, user.userId, dto);
  }

  @Post(':id/replace')
  @Roles('admin')
  @ApiOperation({ summary: 'Thay thế thiết bị' })
  replaceDevice(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReplaceDeviceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.devices.replaceDevice(id, user.userId, dto);
  }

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
