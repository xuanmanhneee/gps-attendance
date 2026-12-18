import { PlaceDto } from './dto/place.dto';
import { createHash } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  MySessionsDto,
  ReadNoticeDto,
  StatisticsDto,
  CorrectAttendanceDto,
} from './dto/attendance-query.dto';
import { SessionsService } from './sessions.service';
import { CreateAttendanceSessionDto } from './dto/create-attendance-session.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { toAttendanceSessionResponse } from './attendance-session.mapper';
import {
  AttendanceSessionDetailResponse,
  AttendanceSessionResponse,
  MyAttendanceSessionResponse,
} from '@gps-attendance/shared';
import { SessionQueryService } from './session-query.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { UpdateAttendanceSessionDto } from './dto/update-attendance-session.dto';
import { UserFilterCriteria } from '@gps-attendance/shared'; // gộp vào import @gps-attendance/shared có sẵn
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';

@ApiTags('attendance-sessions')
@ApiBearerAuth()
@Controller('/v0/attendance-sessions')
export class SessionsController {
  constructor(
    private readonly sessionsService: SessionsService,
    private readonly sessionQueryService: SessionQueryService,
    private readonly analytics: AnalyticsService,
  ) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('operations')
  @Header('Cache-Control', 'no-store')
  operations() {
    return this.sessionsService.operations();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Get('places')
  places(@CurrentUser() user: AuthenticatedUser) {
    return this.sessionsService.places(user.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Post('places')
  addPlace(@CurrentUser() user: AuthenticatedUser, @Body() dto: PlaceDto) {
    return this.sessionsService.savePlace(user.userId, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Patch('places/:id')
  changePlace(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PlaceDto,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.sessionsService.savePlace(user.userId, dto, id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('participant')
  @Get('notices')
  @Header('Cache-Control', 'no-store')
  notices(@CurrentUser() user: AuthenticatedUser) {
    return this.sessionQueryService.notices(user.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('participant')
  @Patch('notices/:id')
  readNotice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReadNoticeDto,
  ) {
    return this.sessionsService.readNotice(user.userId, id, dto.version);
  }

  @ApiOperation({ summary: 'Tạo session điểm danh mới (organizer)' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Post()
  async create(
    @Body() dto: CreateAttendanceSessionDto,
    @CurrentUser() user: { userId: number },
  ): Promise<AttendanceSessionResponse> {
    const session = await this.sessionsService.create(dto, user.userId);
    return toAttendanceSessionResponse(session);
  }

  @ApiOperation({
    summary: 'Huỷ session điểm danh (chỉ organizer tạo ra session đó)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Patch(':id/cancel')
  async cancel(
    @Query('pendingOnly') pendingOnly: string,
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: { userId: number },
  ): Promise<AttendanceSessionResponse> {
    const cancelled = await this.sessionsService.cancel(
      id,
      user.userId,
      pendingOnly === 'true',
    );
    return toAttendanceSessionResponse(cancelled);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Get(':id/live')
  @Header('Cache-Control', 'no-store')
  async live(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() viewer: AuthenticatedUser,
    @Query('version') version?: string,
  ) {
    const detail = await this.sessionQueryService.getDetail(id, viewer);
    const next = createHash('sha256')
      .update(JSON.stringify(detail))
      .digest('hex');
    return { version: next, detail: next === version ? null : detail };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Get(':id/qr')
  @Header('Cache-Control', 'no-store')
  getQr(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.sessionsService.getQr(id, user.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Patch(':id/close')
  async close(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return toAttendanceSessionResponse(
      await this.sessionsService.closeNow(id, user.userId),
    );
  }

  @ApiOperation({ summary: 'Sửa session (chỉ organizer tạo ra session đó)' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Patch(':id')
  async update(
    @Query('pendingOnly') pendingOnly: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAttendanceSessionDto,
    @CurrentUser() user: { userId: number },
  ): Promise<AttendanceSessionResponse> {
    const updated = await this.sessionsService.update(
      id,
      dto,
      user.userId,
      pendingOnly === 'true',
    );
    return toAttendanceSessionResponse(updated);
  }

  // ---- Các route tĩnh (static path) PHẢI khai báo trước ':id' ----
  // Nest match route theo thứ tự khai báo; nếu ':id' đứng trước,
  // nó sẽ "nuốt" mọi route tĩnh phía sau (vd: me -> id = "me").

  @ApiOperation({ summary: 'Danh sách toàn bộ session' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'organizer')
  @Get()
  async findAll(): Promise<AttendanceSessionResponse[]> {
    const sessions = await this.sessionsService.findAll();
    return sessions.map(toAttendanceSessionResponse);
  }

  @ApiOperation({ summary: 'Danh sách session do chính tôi tạo (organizer)' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Get('created-by-me')
  async findMyCreated(
    @CurrentUser() user: { userId: number },
  ): Promise<AttendanceSessionResponse[]> {
    const sessions = await this.sessionsService.findByCreator(user.userId);
    return sessions.map(toAttendanceSessionResponse);
  }

  @ApiOperation({
    summary: 'Danh sách session do 1 organizer bất kỳ tạo (chỉ admin)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('created-by')
  async findByCreator(
    @Query('userId', ParseIntPipe) userId: number,
  ): Promise<AttendanceSessionResponse[]> {
    const sessions = await this.sessionsService.findByCreator(userId);
    return sessions.map(toAttendanceSessionResponse);
  }

  @ApiOperation({
    summary: 'Danh sách session sinh viên tham gia kèm trạng thái điểm danh',
  })
  @UseGuards(JwtAuthGuard)
  @Get('me')
  async getMySessions(
    @CurrentUser() user: { userId: number },
    @Query() query: MySessionsDto,
  ): Promise<MyAttendanceSessionResponse[]> {
    return this.sessionQueryService.getMySessions(user.userId, query);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer', 'admin')
  @Get('statistics')
  statistics(
    @CurrentUser() viewer: AuthenticatedUser,
    @Query() query: StatisticsDto,
  ) {
    return this.analytics.statistics(viewer, query);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Patch(':id/records/:userId')
  correct(
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
    @CurrentUser() viewer: AuthenticatedUser,
    @Body() dto: CorrectAttendanceDto,
  ) {
    return this.sessionsService.correct(id, userId, viewer.userId, dto);
  }

  // ---- ':id' luôn đặt CUỐI CÙNG trong nhóm GET ----

  @ApiOperation({ summary: 'Chi tiết 1 session' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'organizer')
  @Get(':id')
  async getDetail(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AttendanceSessionDetailResponse> {
    return this.sessionQueryService.getDetail(id, user);
  }

  @ApiOperation({
    summary:
      'Lấy criteria người tham gia (chỉ organizer tạo, khi roster chưa khởi tạo)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer')
  @Get(':id/criteria')
  async getCriteria(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: { userId: number },
  ): Promise<{ criteria: UserFilterCriteria | null }> {
    const criteria = await this.sessionsService.getCriteria(id, user.userId);
    return { criteria };
  }
}
