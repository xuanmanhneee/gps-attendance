import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import type {
  ApiResponse,
  PasswordResetResponse,
} from '@gps-attendance/shared';
import { DeviceRateLimitGuard } from '../../common/guards/device-rate-limit.guard';
import { ForgotPasswordConfirmDto } from '../dto/forgot-password-confirm.dto';
import { ForgotPasswordRequestDto } from '../dto/forgot-password-request.dto';
import { PasswordResetService } from '../password-reset.service';

@Controller('v0/auth/forgot-password')
export class PasswordResetController {
  constructor(private readonly passwordResetService: PasswordResetService) {}

  @Post('request')
  @UseGuards(DeviceRateLimitGuard)
  @HttpCode(HttpStatus.OK)
  async request(
    @Body() body: ForgotPasswordRequestDto,
  ): Promise<ApiResponse<PasswordResetResponse>> {
    return {
      success: true,
      data: await this.passwordResetService.requestReset(body),
    };
  }

  @Post('confirm')
  @UseGuards(DeviceRateLimitGuard)
  @HttpCode(HttpStatus.OK)
  async confirm(
    @Body() body: ForgotPasswordConfirmDto,
  ): Promise<ApiResponse<PasswordResetResponse>> {
    return {
      success: true,
      data: await this.passwordResetService.confirmReset(body),
    };
  }
}
