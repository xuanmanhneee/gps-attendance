import { Local } from '../local-access';
import { has, Require } from '../../permissions/policy';
import {
  Body,
  Get,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { LoginResponse } from '@gps-attendance/shared';

import { AuthService } from '../auth.service';
import { CurrentUser } from '../decorators/current-user.decorator';
import { LocalAuthGuard } from '../guards/local-auth.guard';
import type { AuthenticatedUser } from '../types/authenticated-user.type';
import { LoginDto } from '../dto/login.dto';
import { RefreshTokenDto } from '../dto/refresh-token.dto';

@ApiTags('admin-auth')
@Controller('v2/admin/auth')
export class AdminAuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('access')
  @Local('dashboard.login')
  access(@CurrentUser() user: AuthenticatedUser) {
    return {
      userId: user.userId,
      createAccount: !!user.permissions?.includes('account.create'),
      readPermissions: !!user.permissions?.includes('permission.read'),
      managePermissions: !!user.permissions?.includes('permission.manage'),
      assignPermissions: !!user.permissions?.includes('permission.assign'),
      auditAll: has(user, 'audit.read', 'all'),
      devicesAll: has(user, 'device.read', 'all'),
      riskAll: has(user, 'risk.read', 'all'),
      listOwn: has(user, 'session.list', 'own'),
    };
  }

  @ApiOperation({
    summary: 'Đăng nhập dashboard, trả về access và refresh token',
  })
  @Require('public')
  @Post('login')
  @UseGuards(LocalAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: LoginDto })
  async login(@CurrentUser() user: AuthenticatedUser): Promise<LoginResponse> {
    return this.authService.login(user, 'dashboard.login');
  }

  @ApiOperation({ summary: 'Làm mới phiên đăng nhập dashboard' })
  @Require('public')
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: RefreshTokenDto })
  refresh(@Body() request: RefreshTokenDto): Promise<LoginResponse> {
    return this.authService.refresh(request.refreshToken, 'dashboard.login');
  }

  @ApiOperation({ summary: 'Đăng xuất: thu hồi refresh token hiện tại' })
  @Require('public')
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: RefreshTokenDto })
  async logout(@Body() request: RefreshTokenDto): Promise<null> {
    await this.authService.logout(request.refreshToken);
    return null;
  }
}
