import { Require } from '../permissions/policy';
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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  MySessionsDto,
  ReadNoticeDto,
  CorrectRecordDto,
} from './dto/session-query.dto';
import { SessionsService } from './sessions.service';
import { CreateSessionDto } from './dto/create-session.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { toSessionResponse } from './session.mapper';
import {
  AttendanceSessionResponse,
  MyAttendanceSessionResponse,
} from '@gps-attendance/shared';
import { SessionQueryService } from './session-query.service';
import { UpdateSessionDto } from './dto/update-session.dto';
import { UserFilterCriteria } from '@gps-attendance/shared'; // gộp vào import @gps-attendance/shared có sẵn
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';

@ApiTags('attendance-sessions')
@ApiBearerAuth()
@Controller('/v2/attendance-sessions')
export class SessionsController {
  constructor(
    private readonly sessionsService: SessionsService,
    private readonly sessionQueryService: SessionQueryService,
  ) {}

  @Require('operations.read')
  @Get('operations')
  @Header('Cache-Control', 'no-store')
  operations() {
    return this.sessionsService.operations();
  }

  @Require('place.read')
  @Get('places')
  places(@CurrentUser() user: AuthenticatedUser) {
    return this.sessionsService.places(user.userId);
  }

  @Require('place.create')
  @Post('places')
  addPlace(@CurrentUser() user: AuthenticatedUser, @Body() dto: PlaceDto) {
    return this.sessionsService.savePlace(user.userId, dto);
  }

  @Require('place.update')
  @Patch('places/:id')
  changePlace(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PlaceDto,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.sessionsService.savePlace(user.userId, dto, id);
  }

  @Require('notice.read')
  @Get('notices')
  @Header('Cache-Control', 'no-store')
  notices(@CurrentUser() user: AuthenticatedUser) {
    return this.sessionQueryService.notices(user.userId);
  }

  @Require('notice.ack')
  @Patch('notices/:id')
  readNotice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReadNoticeDto,
  ) {
    return this.sessionsService.readNotice(user.userId, id, dto.version);
  }

  @ApiOperation({ summary: 'Tạo session điểm danh mới (organizer)' })
  @Require('session.create')
  @Post()
  async create(
    @Body() dto: CreateSessionDto,
    @CurrentUser() user: { userId: number },
  ): Promise<AttendanceSessionResponse> {
    const session = await this.sessionsService.create(dto, user.userId);
    return toSessionResponse(session);
  }

  @ApiOperation({
    summary: 'Huỷ session điểm danh (chỉ organizer tạo ra session đó)',
  })
  @Require('session.cancel')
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
    return toSessionResponse(cancelled);
  }

  @Require('session.live')
  @Get(':id/live')
  @Header('Cache-Control', 'no-store')
  async live(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() viewer: AuthenticatedUser,
    @Query('version') version?: string,
  ) {
    const detail = await this.sessionQueryService.getDetail(
      id,
      viewer,
      'session.live',
    );
    const next = createHash('sha256')
      .update(JSON.stringify(detail))
      .digest('hex');
    return { version: next, detail: next === version ? null : detail };
  }

  @Require('session.qr')
  @Get(':id/qr')
  @Header('Cache-Control', 'no-store')
  getQr(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.sessionsService.getQr(id, user.userId);
  }

  @Require('session.finalize')
  @Patch(':id/close')
  async close(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return toSessionResponse(
      await this.sessionsService.closeNow(id, user.userId),
    );
  }

  @ApiOperation({ summary: 'Sửa session (chỉ organizer tạo ra session đó)' })
  @Require('session.update')
  @Patch(':id')
  async update(
    @Query('pendingOnly') pendingOnly: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateSessionDto,
    @CurrentUser() user: { userId: number },
  ): Promise<AttendanceSessionResponse> {
    const updated = await this.sessionsService.update(
      id,
      dto,
      user.userId,
      pendingOnly === 'true',
    );
    return toSessionResponse(updated);
  }

  // ---- Các route tĩnh (static path) PHẢI khai báo trước ':id' ----
  // Nest match route theo thứ tự khai báo; nếu ':id' đứng trước,
  // nó sẽ "nuốt" mọi route tĩnh phía sau (vd: me -> id = "me").

  @ApiOperation({ summary: 'Danh sách toàn bộ session' })
  @Require('session.list')
  @Get()
  async findAll(): Promise<AttendanceSessionResponse[]> {
    const sessions = await this.sessionsService.findAll();
    return sessions.map(toSessionResponse);
  }

  @ApiOperation({ summary: 'Danh sách session do chính tôi tạo (organizer)' })
  @Require('session.list', 'own')
  @Get('created-by-me')
  async findMyCreated(
    @CurrentUser() user: { userId: number },
  ): Promise<AttendanceSessionResponse[]> {
    const sessions = await this.sessionsService.findByCreator(
      user.userId,
      true,
    );
    return sessions.map(toSessionResponse);
  }

  @ApiOperation({
    summary: 'Danh sách session do 1 organizer bất kỳ tạo (chỉ admin)',
  })
  @Require('session.listByCreator')
  @Get('created-by')
  async findByCreator(
    @Query('userId', ParseIntPipe) userId: number,
  ): Promise<AttendanceSessionResponse[]> {
    const sessions = await this.sessionsService.findByCreator(userId);
    return sessions.map(toSessionResponse);
  }

  @ApiOperation({
    summary: 'Danh sách session sinh viên tham gia kèm trạng thái điểm danh',
  })
  @Require('session.mine')
  @Get('me')
  async getMySessions(
    @CurrentUser() user: { userId: number },
    @Query() query: MySessionsDto,
  ): Promise<MyAttendanceSessionResponse[]> {
    return this.sessionQueryService.getMySessions(user.userId, query);
  }

  @Require('record.correct')
  @Patch(':id/records/:userId')
  correct(
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
    @CurrentUser() viewer: AuthenticatedUser,
    @Body() dto: CorrectRecordDto,
  ) {
    return this.sessionsService.correct(id, userId, viewer.userId, dto);
  }

  // ---- ':id' luôn đặt CUỐI CÙNG trong nhóm GET ----

  @ApiOperation({ summary: 'Chi tiết 1 session' })
  @Require('session.read')
  @Get(':id')
  async getDetail(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.sessionQueryService.getDetail(id, user);
  }

  @ApiOperation({
    summary:
      'Lấy criteria người tham gia (chỉ organizer tạo, khi roster chưa khởi tạo)',
  })
  @Require('roster.criteria')
  @Get(':id/criteria')
  async getCriteria(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: { userId: number },
  ): Promise<{ criteria: UserFilterCriteria | null }> {
    const criteria = await this.sessionsService.getCriteria(id, user.userId);
    return { criteria };
  }
}
