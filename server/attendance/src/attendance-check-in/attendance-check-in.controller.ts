import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { RequestWithId } from '../common/middleware/request-id.hook';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiResponse as SwaggerApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RouteSchema } from '@nestjs/platform-fastify';
import {
  AttendanceCheckInErrorCode,
  ApiResponse,
  AttendanceCheckInResult,
  DeviceAttestationChallengeResponse,
  CheckInRequest,
  AppAttestRegistrationResponse,
} from '@gps-attendance/shared';

import { AttendanceCheckInService } from './attendance-check-in.service';
import {
  CheckInRequestDto,
  AppAttestRegistrationDto,
  DeviceAttestationChallengeRequestDto,
} from './attendance-check-in.dto';
import { DeviceAttestationChallengeService } from './device-attestation-challenge.service';
import { AppAttestRegistrationService } from '../common/device-attestation/app-attest-registration.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SkipThrottle } from '@nestjs/throttler';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { DeviceRateLimitGuard } from '../common/guards/device-rate-limit.guard';
import { BackpressureGuard } from '../common/guards/backpressure.guard';
import { CHECK_IN_REQUEST_SCHEMA } from './attendance-check-in.schema';

@ApiTags('attendance-check-in')
@ApiBearerAuth()
@Controller('v0/attendance')
export class AttendanceCheckInController {
  constructor(
    private readonly attendanceCheckInService: AttendanceCheckInService,
    private readonly deviceAttestationChallengeService: DeviceAttestationChallengeService,
    private readonly appAttestRegistrationService: AppAttestRegistrationService,
  ) {}

  @ApiOperation({ summary: 'Cấp nonce một lần cho device attestation' })
  @UseGuards(JwtAuthGuard, DeviceRateLimitGuard, RolesGuard)
  @Roles('participant')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('attestation-challenge')
  async createAttestationChallenge(
    @Body() dto: DeviceAttestationChallengeRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<DeviceAttestationChallengeResponse>> {
    const challenge = await this.deviceAttestationChallengeService.issue(
      user.userId,
      dto.sessionId,
      dto.deviceId,
    );
    return { success: true, data: challenge };
  }

  @ApiOperation({ summary: 'Đăng ký khóa Apple App Attest của thiết bị iOS' })
  @UseGuards(JwtAuthGuard, DeviceRateLimitGuard, RolesGuard)
  @Roles('participant')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('app-attest/register')
  async registerAppleAppAttest(
    @Body() dto: AppAttestRegistrationDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<AppAttestRegistrationResponse>> {
    const data = await this.appAttestRegistrationService.register(
      user.userId,
      dto,
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Sinh viên thực hiện điểm danh (Check-in GPS)' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Khóa duy nhất cho một lần điểm danh logic; gửi lại cùng khóa sẽ phát lại kết quả đã lưu',
  })
  @SwaggerApiResponse({
    status: 503,
    description:
      'Hệ thống đang quá tải; thử lại theo giá trị của header Retry-After',
  })
  @ApiBody({ type: CheckInRequestDto })
  @RouteSchema(CHECK_IN_REQUEST_SCHEMA)
  @UseGuards(JwtAuthGuard, DeviceRateLimitGuard, RolesGuard, BackpressureGuard)
  @Roles('participant')
  @SkipThrottle()
  @HttpCode(HttpStatus.OK)
  @Post('check-in')
  async checkIn(
    @Body() dto: CheckInRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Req() request?: RequestWithId,
  ): Promise<ApiResponse<AttendanceCheckInResult>> {
    if (
      idempotencyKey !== undefined &&
      !/^[\x21-\x7e]{1,128}$/.test(idempotencyKey)
    ) {
      throw new BadRequestException({
        code: AttendanceCheckInErrorCode.INVALID_IDEMPOTENCY_KEY,
        message: 'Idempotency-Key phải có từ 1 đến 128 ký tự ASCII hợp lệ',
      });
    }
    const result = await this.attendanceCheckInService.checkIn(
      dto,
      user.userId,
      idempotencyKey,
      request?.requestId,
    );
    return {
      success: true,
      data: result,
    };
  }
}
