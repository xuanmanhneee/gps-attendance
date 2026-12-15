import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CheckInService } from './check-in.service';
import { activity, track } from '../audit-log/request-activity';
import { requestEntries } from '../audit-log/request-audit';
import { AuditLogService } from '../audit-log/audit-log.service';
import {
  CheckInChallengeRequestDto,
  CheckInRequestDto,
} from './attendance-check-in.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ResolveAttendanceReviewDto } from './attendance-review.dto';
import type {
  AttendanceReviewCandidateResponse,
  AttendanceReviewHistoryResponse,
} from '@gps-attendance/shared';

@ApiTags('attendance')
@Controller('v0/attendance')
export class CheckInController {
  constructor(
    private readonly checkInService: CheckInService,
    private readonly audit:AuditLogService,
  ) {}

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Xin challenge (nonce dùng một lần) trước khi điểm danh',
    description:
      'Nonce chữ ký dùng một lần, gắn với user và phiên, hết hạn sau 120 giây.',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('participant')
  @Post('challenge')
  async challenge(
    @Body() dto: CheckInChallengeRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkInService.issueChallenge(
      dto.sessionId,
      user.userId,
    );
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Điểm danh bằng vị trí và thiết bị hiện tại',
    description:
      'VALID ghi nhận present; REVIEW tạo candidate riêng, giữ record absent và trả reasons; REJECTED không ghi nhận điểm danh.',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('participant')
  @Post('check-in')
  async checkIn(
    @Body() dto: CheckInRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    track({ userId: user.userId, sessionId: dto.sessionId });
    const result = await this.checkInService.checkIn(dto, user.userId);
    track({
      result: result.status,
      reasons: 'reasons' in result ? result.reasons : undefined,
    });
    const ctx = activity.getStore();
    if (ctx) {
      const [entry] = requestEntries('/v0/attendance/check-in', 201, ctx);
      // Ghi cờ trước khi trả kết quả để lần thử tiếp theo thấy điểm mới.
      if (entry?.flags?.length) {
        await this.audit.record(entry);
        ctx.recorded = true;
      }
    }
    return result;
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Liá»‡t kÃª lá»‹ch sá»­ review do organizer hiá»‡n táº¡i Ä‘Ã£ xá»­ lÃ½',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Get('reviews/history')
  async listMyReviewHistory(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AttendanceReviewHistoryResponse[]> {
    return this.checkInService.listReviewHistory(user.userId);
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Liệt kê review candidate của phiên (organizer tạo phiên)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Get('sessions/:sessionId/reviews')
  async listReviewCandidates(
    @Param('sessionId', ParseIntPipe) sessionId: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AttendanceReviewCandidateResponse[]> {
    return this.checkInService.listReviewCandidates(
      sessionId,
      user.userId,
    );
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Duyệt hoặc từ chối review candidate (organizer tạo phiên)',
    description:
      'Chỉ xử lý từ openAt đến closeAt cộng cửa sổ chốt 10 phút. Quyết định khóa record và được ghi audit log.',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Patch('sessions/:sessionId/reviews/:userId')
  async resolveReview(
    @Param('sessionId', ParseIntPipe) sessionId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: ResolveAttendanceReviewDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkInService.resolveReview(
      sessionId,
      userId,
      dto.decision,
      user.userId,
      dto.reason,
      dto.trustDeviceReviewId,
    );
  }
}
