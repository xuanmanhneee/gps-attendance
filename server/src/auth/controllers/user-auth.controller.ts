import { Require } from '../../permissions/policy';
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';

import { type LoginResponse } from '@gps-attendance/shared';

import { AuthService } from '../auth.service';
import { CurrentUser } from '../decorators/current-user.decorator';
import { LocalAuthGuard } from '../guards/local-auth.guard';
import type { AuthenticatedUser } from '../types/authenticated-user.type';
import { LoginDto } from '../dto/login.dto';
import { RefreshTokenDto } from '../dto/refresh-token.dto';

@ApiTags('user-auth')
@Controller('v2/user/auth')
export class UserAuthController {
  constructor(private readonly authService: AuthService) {}

  @ApiOperation({
    summary: 'User đăng nhập, trả về access token và refresh token',
  })
  @Require('public')
  @Post('login')
  @UseGuards(LocalAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: LoginDto })
  async login(@CurrentUser() user: AuthenticatedUser): Promise<LoginResponse> {
    return this.authService.login(user, 'mobile.login');
  }

  @ApiOperation({ summary: 'Đổi refresh token lấy cặp token mới' })
  @Require('public')
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: RefreshTokenDto })
  refresh(@Body() request: RefreshTokenDto): Promise<LoginResponse> {
    return this.authService.refresh(request.refreshToken, 'mobile.login');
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
