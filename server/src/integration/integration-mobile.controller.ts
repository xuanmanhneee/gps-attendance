import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type {
  CheckInChallengeResponse,
  CheckInResponse,
  MyAttendanceSessionResponse,
  UserProfileResponse,
} from '@gps-attendance/shared';
import { IntegrationErrorCode } from '@gps-attendance/shared';

import { CheckInService } from '#check-in/check-in.service';
import {
  CheckInChallengeRequestDto,
  CheckInRequestDto,
} from '#check-in/attendance-check-in.dto';
import { SessionQueryService } from '#sessions/session-query.service';
import { UsersService } from '#user/users.service';

import { IntegrationApiKeyGuard } from './integration-api-key.guard';

@Controller('v1/integration/mobile')
@UseGuards(IntegrationApiKeyGuard)
export class IntegrationMobileController {
  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionQueryService,
    private readonly checkIns: CheckInService,
  ) {}

  @Get('users/me')
  async getProfile(
    @Headers('x-user-code') code: string | undefined,
  ): Promise<UserProfileResponse> {
    const user = await this.getParticipant(code);
    return { code: user.code, fullname: user.fullname, role: user.role };
  }

  @Get('attendance-sessions/me')
  async getSessions(
    @Headers('x-user-code') code: string | undefined,
  ): Promise<MyAttendanceSessionResponse[]> {
    const user = await this.getParticipant(code);
    return this.sessions.getMySessions(user.id);
  }

  @Post('attendance/challenge')
  async challenge(
    @Headers('x-user-code') code: string | undefined,
    @Body() dto: CheckInChallengeRequestDto,
  ): Promise<CheckInChallengeResponse> {
    const user = await this.getParticipant(code);
    return this.checkIns.issueChallenge(dto.sessionId, user.id);
  }

  @Post('attendance/check-in')
  async checkIn(
    @Headers('x-user-code') code: string | undefined,
    @Body() dto: CheckInRequestDto,
  ): Promise<CheckInResponse> {
    const user = await this.getParticipant(code);
    return this.checkIns.checkIn(dto, user.id, 'integration');
  }

  private async getParticipant(code: string | undefined) {
    const normalized = code?.trim();
    const user =
      normalized && normalized.length <= 50
        ? await this.users.findByCode(normalized)
        : undefined;
    if (!user || user.role !== 'participant') {
      throw new UnauthorizedException({
        code: IntegrationErrorCode.IDENTITY_INVALID,
        message: 'Định danh participant từ hệ thống ngoài không hợp lệ',
      });
    }
    return user;
  }
}
