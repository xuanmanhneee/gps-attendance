import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  ApiResponse,
  AttendanceCheckInResult,
  DeviceAttestationChallengeResponse,
} from '@gps-attendance/shared';

import { AttendanceCheckInService } from './attendance-check-in.service';
import {
  CheckInRequestDto,
  DeviceAttestationChallengeRequestDto,
} from './attendance-check-in.dto';
import { DeviceAttestationChallengeService } from './device-attestation-challenge.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SkipThrottle } from '@nestjs/throttler';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { DeviceRateLimitGuard } from '../common/guards/device-rate-limit.guard';

@ApiTags('attendance-check-in')
@ApiBearerAuth()
@Controller('v0/attendance')
export class AttendanceCheckInController {
  constructor(
    private readonly attendanceCheckInService: AttendanceCheckInService,
    private readonly deviceAttestationChallengeService: DeviceAttestationChallengeService,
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

  @ApiOperation({ summary: 'Sinh viên thực hiện điểm danh (Check-in GPS)' })
  @UseGuards(JwtAuthGuard, DeviceRateLimitGuard, RolesGuard)
  @Roles('participant')
  @SkipThrottle()
  @HttpCode(HttpStatus.OK)
  @Post('check-in')
  async checkIn(
    @Body() dto: CheckInRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<AttendanceCheckInResult>> {
    const result = await this.attendanceCheckInService.checkIn(
      dto,
      user.userId,
    );
    return {
      success: true,
      data: result,
    };
  }
}
