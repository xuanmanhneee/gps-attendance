import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  ParseIntPipe,
  Post,
  Query,
  Headers,
  Res,
  UseGuards,
} from '@nestjs/common';
import { FastifyHttpReply } from '../common/http/fastify-http.types';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ApiResponse,
  AttendanceSessionDetailResponse,
  AttendanceSessionLiveSnapshot,
  AttendanceSessionResponse,
  AttendanceSessionErrorCode,
  MyAttendanceSessionResponse,
  BleBeaconToken,
  SectionAbsenceAlertCandidate,
  SendAbsenceAlertsResult,
} from '@gps-attendance/shared';
import { AttendanceSessionsService } from './attendance-sessions.service';
import { AttendanceSessionQueryService } from './attendance-session-query.service';
import { AbsenceAlertService } from '../attendance-record/absence-alert.service';
import { DynamicQrService } from './dynamic-qr.service';
import { DynamicBleBeaconService } from './dynamic-ble-beacon.service';
import { toAttendanceSessionResponse } from './attendance-session.mapper';
import { CreateAttendanceSessionDto } from './dto/create-attendance-session.dto';
import { UpdateAttendanceSessionDto } from './dto/update-attendance-session.dto';
import { ReviewAttendanceAttemptDto } from './dto/review-attendance-attempt.dto';
import { ImportSectionRosterDto } from './dto/import-section-roster.dto';
import { CreateCourseSectionDto } from './dto/create-course-section.dto';
import { UpdateSectionDeviceTrustDelegationDto } from './dto/update-section-device-trust-delegation.dto';
import { ImportCoursesDto } from './dto/import-courses.dto';
import { OverrideAttendanceStatusDto } from './dto/override-attendance-status.dto';
import { SendAbsenceAlertsDto } from '../attendance-record/dto/send-absence-alerts.dto';
import { CreateTimetableSlotDto } from './dto/create-timetable-slot.dto';
import { UpdateTimetableSlotDto } from './dto/update-timetable-slot.dto';
import { UpdateSectionStudentDto } from './dto/update-section-student.dto';
import { UpdateCourseSectionCapacityDto } from './dto/update-course-section-capacity.dto';
import { UpdateCourseSectionLecturersDto } from './dto/update-course-section-lecturers.dto';
import { UpdateCourseSectionRoomDto } from './dto/update-course-section-room.dto';
import { AbsenceStatisticsQueryDto } from './dto/absence-statistics-query.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { CourseScopeGuard } from '../course-scope/course-scope.guard';
import { CourseScopeTarget } from '../course-scope/course-scope.decorator';

@ApiTags('attendance-sessions')
@ApiBearerAuth()
@Controller('v0/attendance-sessions')
export class AttendanceSessionsController {
  constructor(
    private readonly attendanceSessionsService: AttendanceSessionsService,
    private readonly attendanceSessionQueryService: AttendanceSessionQueryService,
    private readonly absenceAlertService: AbsenceAlertService,
    private readonly dynamicQrService: DynamicQrService = new DynamicQrService(),
    private readonly dynamicBleBeaconService: DynamicBleBeaconService = new DynamicBleBeaconService(),
  ) {}

  @ApiOperation({ summary: 'Tạo session điểm danh mới (lecturer)' })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('organizer', 'admin')
  @CourseScopeTarget('section', 'courseSectionId', true)
  @Post()
  async create(
    @Body() dto: CreateAttendanceSessionDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<AttendanceSessionResponse>> {
    const session = await this.attendanceSessionsService.create(
      dto,
      user.userId,
      user.role,
    );
    return { success: true, data: toAttendanceSessionResponse(session) };
  }

  // ---- 1. CÁC ROUTE TĨNH (STATIC PATHS) PHẢI KHAI BÁO ĐẦU TIÊN ----

  @ApiOperation({ summary: 'Danh sách session của sinh viên hiện tại' })
  @UseGuards(JwtAuthGuard)
  @Get('mine')
  async findMine(
    @CurrentUser() user: { userId: number },
  ): Promise<ApiResponse<AttendanceSessionResponse[]>> {
    const sessions = await this.attendanceSessionsService.findByUser(
      user.userId,
    );
    return { success: true, data: sessions.map(toAttendanceSessionResponse) };
  }

  @ApiOperation({
    summary: 'Danh sách session sinh viên tham gia kèm trạng thái điểm danh',
  })
  @UseGuards(JwtAuthGuard)
  @Get('me')
  async getMySessions(
    @CurrentUser() user: { userId: number },
  ): Promise<ApiResponse<MyAttendanceSessionResponse[]>> {
    const data = await this.attendanceSessionQueryService.getMySessions(
      user.userId,
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Danh sách lớp và lịch được giảng viên phụ trách' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer', 'admin')
  @Get('teaching-sections')
  async getTeachingSections(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<
    ApiResponse<
      Awaited<ReturnType<AttendanceSessionQueryService['getTeachingSections']>>
    >
  > {
    const data = await this.attendanceSessionQueryService.getTeachingSections(
      user.userId,
      user.role === 'admin',
    );
    return { success: true, data };
  }

  @ApiOperation({ summary: 'Danh sách lớp hành chính của sinh viên' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer', 'admin')
  @Get('student-cohorts')
  async getParticipantCohorts(): Promise<ApiResponse<string[]>> {
    const data =
      await this.attendanceSessionQueryService.getParticipantCohorts();
    return { success: true, data };
  }

  @ApiOperation({
    summary: 'Danh mục giảng viên và phòng để tạo lớp học phần (admin)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('sections/creation-options')
  async getCourseSectionCreationOptions() {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.getCourseSectionCreationOptions(),
    };
  }

  @ApiOperation({ summary: 'Nhập danh mục mã học phần (admin)' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('courses/import')
  async importCourses(
    @Body() dto: ImportCoursesDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.importCourses(
        dto.courses,
        dto.sections ?? [],
        dto.terms ?? [],
        user.userId,
      ),
    };
  }

  @ApiOperation({ summary: 'Tạo lớp học phần (admin)' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('sections')
  async createCourseSection(
    @Body() dto: CreateCourseSectionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.createCourseSection(
        dto,
        user.userId,
      ),
    };
  }

  @ApiOperation({
    summary: 'Cập nhật danh sách giảng viên được phân công cho lớp (admin)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Patch('sections/:sectionId/lecturers')
  async setCourseSectionLecturers(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Body() dto: UpdateCourseSectionLecturersDto,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.setCourseSectionLecturers(
        sectionId,
        dto.lecturerIds,
      ),
    };
  }

  @ApiOperation({
    summary: 'Bật hoặc tắt quyền quản lý thiết bị của giảng viên trong lớp',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Patch('sections/:sectionId/device-trust-delegation')
  async setSectionDeviceTrustDelegation(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Body() dto: UpdateSectionDeviceTrustDelegationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.setSectionDeviceTrustDelegation(
        sectionId,
        dto.allowOrganizerDeviceTrust,
        user.userId,
      ),
    };
  }

  @ApiOperation({
    summary: 'Danh sách sinh viên đang ghi danh trong lớp học phần (admin)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('section', 'sectionId')
  @Get('sections/:sectionId/roster')
  async getSectionRoster(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.getSectionRoster(
        sectionId,
        user,
      ),
    };
  }

  @ApiOperation({
    summary: 'Tổng hợp điểm danh và các phiên của lớp học phần',
  })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('section', 'sectionId')
  @Get('sections/:sectionId/overview')
  async getSectionOverview(
    @Param('sectionId', ParseIntPipe) sectionId: number,
  ): Promise<
    ApiResponse<
      Awaited<ReturnType<AttendanceSessionQueryService['getSectionOverview']>>
    >
  > {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.getSectionOverview(
        sectionId,
      ),
    };
  }

  @ApiOperation({
    summary: 'Attendance matrix for a course section and academic term',
  })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('section', 'sectionId')
  @Get('sections/:sectionId/attendance-matrix')
  async getSectionAttendanceMatrix(
    @Param('sectionId', ParseIntPipe) sectionId: number,
  ) {
    return {
      success: true,
      data:
        await this.attendanceSessionQueryService.getSectionAttendanceMatrix(
          sectionId,
        ),
    };
  }

  @ApiOperation({
    summary: 'Liệt kê sinh viên vắng từ 3 buổi và trạng thái email xác minh',
  })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('section', 'sectionId')
  @Get('sections/:sectionId/absence-alerts/recipients')
  async listSectionAbsenceFeedbackRecipients(
    @Param('sectionId', ParseIntPipe) sectionId: number,
  ): Promise<ApiResponse<SectionAbsenceAlertCandidate[]>> {
    const overview =
      await this.attendanceSessionQueryService.getSectionOverview(sectionId);
    const recipients = await this.absenceAlertService.listSectionWarningCandidates(
      overview.students.map(({ id, absentCount }) => ({ id, absentCount })),
    );

    return { success: true, data: recipients };
  }

  @ApiOperation({
    summary: 'Gửi phản hồi vắng học cho các sinh viên được chọn trong lớp',
  })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('section', 'sectionId')
  @Post('sections/:sectionId/absence-alerts/send')
  async sendSectionAbsenceFeedback(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Body() dto: SendAbsenceAlertsDto,
  ): Promise<ApiResponse<SendAbsenceAlertsResult>> {
    const overview =
      await this.attendanceSessionQueryService.getSectionOverview(sectionId);
    const result = await this.absenceAlertService.sendSectionWarnings(
      {
        id: sectionId,
        code: overview.section.code,
        courseName: overview.section.course.name,
      },
      overview.students.map(({ id, absentCount }) => ({ id, absentCount })),
      dto.userIds,
    );

    return { success: true, data: result };
  }

  @ApiOperation({
    summary: 'Mở rộng sức chứa lớp học phần lên 10.000 sinh viên (admin)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Patch('sections/:sectionId/capacity')
  async expandCourseSectionCapacity(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Body() dto?: UpdateCourseSectionCapacityDto,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.expandCourseSectionCapacity(
        sectionId,
        dto?.capacity,
      ),
    };
  }

  @ApiOperation({
    summary: 'Gán hoặc đổi phòng học mặc định cho lớp học phần (admin)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Patch('sections/:sectionId/room')
  async updateCourseSectionRoom(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Body() dto: UpdateCourseSectionRoomDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.updateCourseSectionRoom(
        sectionId,
        dto?.roomId ?? null,
        user.userId,
      ),
    };
  }

  @ApiOperation({
    summary: 'Nhập sinh viên và giảng viên vào lớp học phần (admin)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('sections/:sectionId/roster/import')
  async importSectionRoster(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Body() dto: ImportSectionRosterDto,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.importSectionRoster(
        sectionId,
        dto.students ?? dto.studentCodes ?? [],
      ),
    };
  }

  @ApiOperation({
    summary: 'Cập nhật hồ sơ sinh viên trong roster (cập nhật hồ sơ User toàn hệ thống)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Patch('sections/:sectionId/roster/:userId')
  async updateSectionStudent(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: UpdateSectionStudentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.updateSectionStudent(
        sectionId,
        userId,
        user.userId,
        dto,
      ),
    };
  }

  @ApiOperation({
    summary: 'Gỡ sinh viên khỏi roster nhưng giữ lại lịch sử điểm danh',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Delete('sections/:sectionId/roster/:userId')
  async removeSectionStudent(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.removeSectionStudent(
        sectionId,
        userId,
        user.userId,
      ),
    };
  }

  @ApiOperation({
    summary: 'Thêm ca học vào thời khóa biểu lớp học phần',
  })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('section', 'sectionId')
  @Post('sections/:sectionId/timetable')
  async createTimetableSlot(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Body() dto: CreateTimetableSlotDto,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.createTimetableSlot(
        sectionId,
        dto,
      ),
    };
  }

  @ApiOperation({
    summary: 'Cập nhật ca học trong thời khóa biểu lớp học phần (admin)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Patch('sections/:sectionId/timetable/:slotId')
  async updateTimetableSlot(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Param('slotId', ParseIntPipe) slotId: number,
    @Body() dto: UpdateTimetableSlotDto,
  ) {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.updateTimetableSlot(
        sectionId,
        slotId,
        dto,
      ),
    };
  }

  @ApiOperation({
    summary: 'Xóa ca học chưa được sử dụng trong phiên điểm danh (admin)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Delete('sections/:sectionId/timetable/:slotId')
  async deleteTimetableSlot(
    @Param('sectionId', ParseIntPipe) sectionId: number,
    @Param('slotId', ParseIntPipe) slotId: number,
  ) {
    await this.attendanceSessionQueryService.deleteTimetableSlot(
      sectionId,
      slotId,
    );
    return { success: true, data: null };
  }

  @ApiOperation({ summary: 'Danh sách session do chính tôi tạo (lecturer)' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer', 'admin')
  @Get('created-by-me')
  async findMyCreated(
    @CurrentUser() user: { userId: number },
  ): Promise<ApiResponse<AttendanceSessionResponse[]>> {
    const sessions = await this.attendanceSessionsService.findByCreator(
      user.userId,
    );
    return { success: true, data: sessions.map(toAttendanceSessionResponse) };
  }

  @ApiOperation({ summary: 'Cấp token BLE xoay vòng cho phòng học hiện tại' })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('organizer', 'admin')
  @CourseScopeTarget('session', 'sessionId')
  @Get(':sessionId/ble-beacon-token')
  async getBleBeaconToken(
    @Param('sessionId', ParseIntPipe) sessionId: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<BleBeaconToken>> {
    const session = await this.attendanceSessionsService.findCachedByIdForUser(
      sessionId,
      {
        userId: user.userId,
        role: user.role,
      },
    );
    const now = new Date();
    if (
      session.status !== 'open' ||
      now < session.openAt ||
      now > session.closeAt
    ) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.SESSION_NOT_OPEN,
        message: 'Chỉ phiên đang mở mới được phát tín hiệu BLE.',
      });
    }
    if ((session.bleVerificationMode ?? 'OPTIONAL') === 'DISABLED') {
      throw new BadRequestException({
        code: 'BLE_VERIFICATION_DISABLED',
        message: 'Phiên này đã tắt xác minh BLE.',
      });
    }

    return {
      success: true,
      data: this.dynamicBleBeaconService.issueToken(session, now),
    };
  }

  @ApiOperation({ summary: 'Thống kê chuyên cần và sinh viên cần quan tâm' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('organizer', 'admin')
  @Get('analytics')
  async getAnalytics(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<
    ApiResponse<
      Awaited<ReturnType<AttendanceSessionQueryService['getLecturerAnalytics']>>
    >
  > {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.getLecturerAnalytics(
        user.userId,
        user.role === 'admin',
      ),
    };
  }

  @ApiOperation({
    summary: 'Thống kê vắng học theo tiết, sự kiện, khoa và lớp (admin)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('absence-statistics')
  async getAbsenceStatistics(
    @Query() query: AbsenceStatisticsQueryDto,
  ): Promise<
    ApiResponse<
      Awaited<ReturnType<AttendanceSessionQueryService['getAbsenceStatistics']>>
    >
  > {
    return {
      success: true,
      data: await this.attendanceSessionQueryService.getAbsenceStatistics(
        query.from,
        query.to,
      ),
    };
  }

  @ApiOperation({ summary: 'Danh sách session do 1 giảng viên tạo (admin)' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('created-by')
  async findByCreator(
    @Query('userId', ParseIntPipe) userId: number,
  ): Promise<ApiResponse<AttendanceSessionResponse[]>> {
    const sessions = await this.attendanceSessionsService.findByCreator(userId);
    return { success: true, data: sessions.map(toAttendanceSessionResponse) };
  }

  @ApiOperation({ summary: 'Danh sách toàn bộ session' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'organizer')
  @Get()
  async findAll(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<AttendanceSessionResponse[]>> {
    const sessions =
      user.role === 'admin'
        ? await this.attendanceSessionsService.findAll()
        : await this.attendanceSessionsService.findByCreator(user.userId);
    return { success: true, data: sessions.map(toAttendanceSessionResponse) };
  }

  @ApiOperation({
    summary: 'Giảng viên duyệt hoặc từ chối lượt điểm danh cần xem xét',
  })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('session', 'id')
  @Post(':id/attempts/:attemptId/review')
  async reviewAttempt(
    @Param('id', ParseIntPipe) id: number,
    @Param('attemptId', ParseIntPipe) attemptId: number,
    @Body() dto: ReviewAttendanceAttemptDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<null>> {
    await this.attendanceSessionQueryService.reviewAttempt(
      id,
      attemptId,
      user.userId,
      user.role,
      dto.decision,
      dto.note,
      dto.reviewReason,
    );
    return { success: true, data: null };
  }

  @ApiOperation({
    summary: 'Xóa session và toàn bộ dữ liệu điểm danh liên quan',
  })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('session', 'id')
  @Delete(':id')
  async delete(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: { userId: number; role: string },
  ): Promise<ApiResponse<null>> {
    await this.attendanceSessionsService.delete(id, user);
    return { success: true, data: null };
  }

  @ApiOperation({ summary: 'Đóng phiên điểm danh sớm' })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('session', 'id')
  @Post(':id/close')
  async close(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<AttendanceSessionResponse>> {
    const session = await this.attendanceSessionsService.close(id, user);
    return { success: true, data: toAttendanceSessionResponse(session) };
  }

  @ApiOperation({ summary: 'Hủy phiên điểm danh chưa kết thúc' })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('session', 'id')
  @Patch(':id/cancel')
  async cancel(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<AttendanceSessionResponse>> {
    const session = await this.attendanceSessionsService.cancel(id, user);
    return { success: true, data: toAttendanceSessionResponse(session) };
  }

  @ApiOperation({
    summary: 'Cập nhật thủ công trạng thái điểm danh của sinh viên',
  })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('session', 'sessionId')
  @Patch(':sessionId/records/:userId/status')
  async overrideRecordStatus(
    @Param('sessionId', ParseIntPipe) sessionId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: OverrideAttendanceStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<null>> {
    await this.attendanceSessionsService.overrideRecordStatus(
      sessionId,
      userId,
      dto.status,
      dto.reason,
      user,
    );
    return { success: true, data: null };
  }

  // ---- 2. CÁC ROUTE CÓ THAM SỐ PHỤ PHỤC VỤ TRUY VẤN ----

  @ApiOperation({ summary: 'Danh sách session theo userId' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('by-user/:userId')
  async findByUser(
    @Param('userId', ParseIntPipe) userId: number,
  ): Promise<ApiResponse<AttendanceSessionResponse[]>> {
    const sessions = await this.attendanceSessionsService.findByUser(userId);
    return { success: true, data: sessions.map(toAttendanceSessionResponse) };
  }

  @ApiOperation({ summary: 'Trạng thái điểm danh trực tiếp từ Redis' })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('session', 'id')
  @Get(':id/live-attendance')
  async getLiveSnapshot(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res() response: FastifyHttpReply,
  ): Promise<void> {
    const result = await this.attendanceSessionQueryService.getLiveSnapshot(
      id,
      user,
      ifNoneMatch,
    );
    response.header('ETag', result.etag);
    response.header('Cache-Control', 'no-cache');
    if (result.notModified) {
      response.code(304).send();
      return;
    }
    response.code(200).send({ success: true, data: result.snapshot });
  }

  @ApiOperation({ summary: 'Lấy token QR động của phiên đang mở' })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('organizer', 'admin')
  @CourseScopeTarget('session', 'id')
  @Get(':id/dynamic-qr')
  async getDynamicQr(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<{ token: string; expiresAt: string }>> {
    const session = await this.attendanceSessionsService.findByIdForUser(
      id,
      user,
    );
    const now = new Date();
    if (
      session.status !== 'open' ||
      now < session.openAt ||
      now > session.closeAt
    ) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.SESSION_NOT_OPEN,
        message: 'Chỉ phiên đang mở mới có mã QR động',
      });
    }

    return {
      success: true,
      data: this.dynamicQrService.issue(id, now.getTime()),
    };
  }

  // ---- 3. CÁC ROUTE ĐỘNG ':id' ĐẶT Ở CUỐI CÙNG ----

  @ApiOperation({ summary: 'Chi tiết 1 session (kèm danh sách sinh viên)' })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('session', 'id')
  @Get(':id/detail')
  async getDetail(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<AttendanceSessionDetailResponse>> {
    const detail = await this.attendanceSessionQueryService.getDetail(id, user);
    return {
      success: true,
      data: detail,
    };
  }

  @ApiOperation({ summary: 'Lấy thông tin cơ bản 1 session theo id' })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('session', 'id')
  @Patch(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAttendanceSessionDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<AttendanceSessionResponse>> {
    const session = await this.attendanceSessionsService.update(id, dto, user);
    return { success: true, data: toAttendanceSessionResponse(session) };
  }

  @ApiOperation({ summary: 'Lấy thông tin cơ bản 1 session theo id' })
  @UseGuards(JwtAuthGuard, RolesGuard, CourseScopeGuard)
  @Roles('admin', 'organizer')
  @CourseScopeTarget('session', 'id')
  @Get(':id')
  async getById(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<AttendanceSessionResponse>> {
    const session = await this.attendanceSessionsService.findByIdForUser(
      id,
      user,
    );
    return {
      success: true,
      data: toAttendanceSessionResponse(session),
    };
  }
}
