import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type {
  ApiResponse,
  PasswordResetResponse,
} from '@gps-attendance/shared';
import { ForgotPasswordConfirmDto } from '../dto/forgot-password-confirm.dto';
import { ForgotPasswordRequestDto } from '../dto/forgot-password-request.dto';
import { PasswordResetService } from '../password-reset.service';

@Controller('v0/auth/forgot-password')
export class PasswordResetController {
  constructor(private readonly passwordResetService: PasswordResetService) {}

  @Post('request')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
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
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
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
