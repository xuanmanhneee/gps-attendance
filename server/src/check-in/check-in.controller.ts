import { Require } from '../permissions/policy';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { CheckInService } from './check-in.service';
import { activity, track } from '../audit-log/request-activity';
import { requestEntries } from '../audit-log/request-audit';
import { AuditLogService } from '../audit-log/audit-log.service';
import { CheckInChallengeRequestDto, CheckInRequestDto } from './check-in.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ResolveReviewDto } from './review.dto';

@ApiTags('attendance')
@Controller('v2/attendance')
export class CheckInController {
  constructor(
    private readonly checkInService: CheckInService,
    private readonly audit: AuditLogService,
  ) {}

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Xin challenge (nonce dùng một lần) trước khi điểm danh',
    description:
      'Nonce chữ ký dùng một lần, gắn với user và phiên, hết hạn sau 120 giây.',
  })
  @Require('attendance.checkin')
  @Post('challenge')
  async challenge(
    @Body() dto: CheckInChallengeRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkInService.issueChallenge(dto.sessionId, user.userId);
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Điểm danh bằng vị trí và thiết bị hiện tại',
    description:
      'VALID ghi nhận có mặt. ACTION_REQUIRED hướng dẫn quét QR hoặc gặp giảng viên. REVIEW chỉ tạo khi chủ động yêu cầu. REJECTED không ghi nhận.',
  })
  @Require('attendance.checkin')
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
      const [entry] = requestEntries('/v2/attendance/check-in', 201, ctx);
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
    summary: 'Lịch sử duyệt của người tổ chức hiện tại',
  })
  @ApiOkResponse({ schema: { type: 'array', items: { type: 'object' } } })
  @Require('review.history')
  @Get('reviews/history')
  async listMyReviewHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.checkInService.listReviewHistory(user.userId);
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Liệt kê review candidate của phiên (organizer tạo phiên)',
  })
  @ApiOkResponse({ schema: { type: 'array', items: { type: 'object' } } })
  @Require('review.read')
  @Get('sessions/:sessionId/reviews')
  async listReviewCandidates(
    @Param('sessionId', ParseIntPipe) sessionId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkInService.listReviewCandidates(sessionId, user.userId);
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Duyệt hoặc từ chối review candidate (organizer tạo phiên)',
    description:
      'Chỉ xử lý từ openAt đến closeAt cộng cửa sổ chốt 10 phút. Quyết định khóa record và được ghi audit log.',
  })
  @Require('review.decide')
  @Patch('sessions/:sessionId/reviews/:userId')
  async resolveReview(
    @Param('sessionId', ParseIntPipe) sessionId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: ResolveReviewDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkInService.resolveReview(
      sessionId,
      userId,
      user.userId,
      dto,
    );
  }
}
