import {
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Body,
  Headers,
  Get,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthErrorCode, type ApiResponse } from '@gps-attendance/shared';

import { AuthService } from '../auth.service';
import { CurrentUser } from '../decorators/current-user.decorator';
import { LocalAuthGuard } from '../guards/local-auth.guard';
import type { AuthenticatedUser } from '../types/authenticated-user.type';
import { LoginDto } from '../dto/login.dto';
import { GoogleLoginDto } from '../dto/google-login.dto';
import { Throttle } from '@nestjs/throttler';
import { DeviceRateLimitGuard } from '../../common/guards/device-rate-limit.guard';
import type { FastifyHttpReply } from '../../common/http/fastify-http.types';
import {
  assertCsrfToken,
  clearAdminAuthCookies,
  getCookie,
  isAdminAuthRememberMe,
  newCsrfToken,
  setAdminAuthCookies,
  setCsrfCookie,
} from '../admin-auth-cookie';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { RolesGuard } from '../guards/roles.guard';
import { Roles } from '../decorators/roles.decorator';
import { AllowMustChangePassword } from '../decorators/allow-must-change-password.decorator';
import { ChangePasswordDto } from '../dto/change-password.dto';

@ApiTags('admin-auth')
@Controller('v0/admin/auth')
export class AdminAuthController {
  constructor(private readonly authService: AuthService) {}

  private issueCookieResponse(
    response: FastifyHttpReply,
    refreshToken: string,
    accessToken: string,
    rememberMe = false,
  ): ApiResponse<{ accessToken: string; csrfToken: string }> {
    const csrfToken = newCsrfToken();
    setAdminAuthCookies(response, refreshToken, csrfToken, rememberMe);
    return { success: true, data: { accessToken, csrfToken } };
  }

  @ApiOperation({
    summary: 'Admin đăng nhập, trả về access token',
  })
  @Post('login')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseGuards(DeviceRateLimitGuard, LocalAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: LoginDto })
  async login(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: LoginDto,
    @Res({ passthrough: true }) response: FastifyHttpReply,
  ): Promise<ApiResponse<{ accessToken: string; csrfToken: string }>> {
    if (user.role !== 'admin' && user.role !== 'organizer') {
      throw new UnauthorizedException({
        code: AuthErrorCode.ROLE_NOT_ALLOWED,
        message: 'Tài khoản không được phép đăng nhập bằng admin endpoint',
      });
    }

    const tokens = await this.authService.login(user);
    return this.issueCookieResponse(
      response,
      tokens.refreshToken,
      tokens.accessToken,
      body.rememberMe === true,
    );
  }

  @ApiOperation({ summary: 'Admin/giảng viên đăng nhập bằng Google ID token' })
  @Post('google')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseGuards(DeviceRateLimitGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: GoogleLoginDto })
  async googleLogin(
    @Body() body: GoogleLoginDto,
    @Res({ passthrough: true }) response: FastifyHttpReply,
  ): Promise<ApiResponse<{ accessToken: string; csrfToken: string }>> {
    const tokens = await this.authService.loginWithGoogle(body.idToken, [
      'admin',
      'organizer',
    ]);
    return this.issueCookieResponse(
      response,
      tokens.refreshToken,
      tokens.accessToken,
    );
  }

  @Get('csrf')
  csrf(
    @Headers('cookie') cookieHeader: string | undefined,
    @Res({ passthrough: true }) response: FastifyHttpReply,
  ): ApiResponse<{ csrfToken: string }> {
    const currentToken = getCookie(cookieHeader, 'gps_admin_csrf');
    const csrfToken =
      currentToken && /^[A-Za-z0-9_-]{43}$/.test(currentToken)
        ? currentToken
        : newCsrfToken();
    if (csrfToken !== currentToken) {
      setCsrfCookie(response, csrfToken);
    }
    return { success: true, data: { csrfToken } };
  }

  @Post('refresh')
  async refresh(
    @Headers('cookie') cookieHeader: string | undefined,
    @Headers('x-csrf-token') csrfHeader: string | undefined,
    @Res({ passthrough: true }) response: FastifyHttpReply,
  ): Promise<ApiResponse<{ accessToken: string; csrfToken: string }>> {
    assertCsrfToken(cookieHeader, csrfHeader);
    const refreshToken = getCookie(cookieHeader, 'gps_admin_refresh');
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh session is missing');
    }
    const tokens = await this.authService.refresh(refreshToken, [
      'admin',
      'organizer',
    ]);
    return this.issueCookieResponse(
      response,
      tokens.refreshToken,
      tokens.accessToken,
      isAdminAuthRememberMe(cookieHeader),
    );
  }

  @ApiOperation({ summary: 'Admin/giảng viên đổi mật khẩu tạm' })
  @Post('password/change')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'organizer')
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
    summary: 'Admin/Lecturer đăng xuất và thu hồi token trên server',
  })
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Res({ passthrough: true }) response: FastifyHttpReply,
    @Headers('authorization') authHeader?: string,
    @Headers('cookie') cookieHeader?: string,
    @Headers('x-csrf-token') csrfHeader?: string,
  ): Promise<ApiResponse<null>> {
    const accessToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7)
      : undefined;
    const refreshToken = getCookie(cookieHeader, 'gps_admin_refresh');
    if (refreshToken) {
      assertCsrfToken(cookieHeader, csrfHeader);
    }
    await this.authService.logout(accessToken, refreshToken);
    clearAdminAuthCookies(response);
    return {
      success: true,
      data: null,
    };
  }
}
