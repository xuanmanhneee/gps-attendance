import {
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Body,
  Headers,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';

import {
  ApiResponse,
  AuthErrorCode,
  LoginResponse,
} from '@gps-attendance/shared';

import { AuthService } from '../auth.service';
import { CurrentUser } from '../decorators/current-user.decorator';
import { LocalAuthGuard } from '../guards/local-auth.guard';
import type { AuthenticatedUser } from '../types/authenticated-user.type';
import { LoginDto } from '../dto/login.dto';
import { GoogleLoginDto } from '../dto/google-login.dto';
import { Throttle } from '@nestjs/throttler';
import { DeviceRateLimitGuard } from '../../common/guards/device-rate-limit.guard';
import { RefreshTokenDto } from '../dto/refresh-token.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { RolesGuard } from '../guards/roles.guard';
import { Roles } from '../decorators/roles.decorator';
import { AllowMustChangePassword } from '../decorators/allow-must-change-password.decorator';

@ApiTags('user-auth')
@Controller('v0/user/auth')
export class UserAuthController {
  constructor(private readonly authService: AuthService) {}

  @ApiOperation({
    summary: 'User đăng nhập, trả về access token',
  })
  @Post('login')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseGuards(DeviceRateLimitGuard, LocalAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: LoginDto })
  async login(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<LoginResponse>> {
    if (user.role !== 'participant') {
      throw new UnauthorizedException({
        code: AuthErrorCode.ROLE_NOT_ALLOWED,
        message: 'Tài khoản không được phép đăng nhập bằng user endpoint',
      });
    }

    return {
      success: true,
      data: await this.authService.login(user),
    };
  }

  @ApiOperation({ summary: 'User đăng nhập bằng Google ID token' })
  @Post('google')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseGuards(DeviceRateLimitGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: GoogleLoginDto })
  async googleLogin(
    @Body() body: GoogleLoginDto,
  ): Promise<ApiResponse<LoginResponse>> {
    return {
      success: true,
      data: await this.authService.loginWithGoogle(body.idToken, [
        'participant',
      ]),
    };
  }

  @Post('refresh')
  async refresh(@Body() body: RefreshTokenDto): Promise<ApiResponse<LoginResponse>> {
    return {
      success: true,
      data: await this.authService.refresh(body.refreshToken, ['participant']),
    };
  }

  @Post('password/change')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('participant')
  @AllowMustChangePassword()
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ChangePasswordDto,
  ): Promise<ApiResponse<{ mustChangePassword: false }>> {
    const data = await this.authService.changePassword(
      user,
      body.currentPassword,
      body.newPassword,
    );
    return { success: true, data };
  }

  @ApiOperation({
    summary: 'User đăng xuất và thu hồi token trên server',
  })
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Body('refreshToken') refreshToken?: string,
    @Headers('authorization') authHeader?: string,
  ): Promise<ApiResponse<null>> {
    const accessToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7)
      : undefined;
    await this.authService.logout(accessToken, refreshToken);
    return {
      success: true,
      data: null,
    };
  }
}
