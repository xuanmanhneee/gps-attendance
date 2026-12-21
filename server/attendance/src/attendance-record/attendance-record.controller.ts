import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Body,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ApiResponse,
  AttendanceHistoryEventDto,
  SendAbsenceAlertsResult,
  StudentAttendanceHistoryItemDto,
  StudentAttendanceSummary,
} from '@gps-attendance/shared';
import { AttendanceRecordsService } from './attendance-records.service';
import { AbsenceAlertService } from './absence-alert.service';
import { SendAbsenceAlertsDto } from './dto/send-absence-alerts.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { CourseScopeGuard } from '../course-scope/course-scope.guard';
import { CourseScopeTarget } from '../course-scope/course-scope.decorator';

@ApiTags('attendance-records')
@ApiBearerAuth()
@Controller('v0/attendance/records')
export class AttendanceRecordController {
  constructor(
    private readonly attendanceRecordsService: AttendanceRecordsService,
    private readonly absenceAlertService: AbsenceAlertService,
  ) {}

  @ApiOperation({
    summary: 'Lấy lịch sử điểm danh chi tiết của sinh viên hiện tại',
  })
  @UseGuards(JwtAuthGuard)
  @Get('mine')
  async findMine(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<StudentAttendanceHistoryItemDto[]>> {
    const records =
      await this.attendanceRecordsService.findDetailedHistoryByUser(user.userId);

    return {
      success: true,
      data: records,
    };
  }

  @ApiOperation({
    summary: 'Lấy tổng quan chuyên cần của sinh viên hiện tại',
  })
  @UseGuards(JwtAuthGuard)
  @Get('summary')
  async getSummary(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<StudentAttendanceSummary>> {
    const summary = await this.attendanceRecordsService.getMySummary(user.userId);

    return {
      success: true,
      data: summary,
    };
  }

  @ApiOperation({ summary: 'Lấy nhật ký sự kiện điểm danh của sinh viên hiện tại' })
  @UseGuards(JwtAuthGuard)
  @Get('events/mine')
  async findMyHistoryEvents(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<AttendanceHistoryEventDto[]>> {
    const events = await this.attendanceRecordsService.findHistoryEventsByUser(
      user.userId,
    );
    return { success: true, data: events };
  }

  @ApiOperation({
    summary: 'Lấy lịch sử điểm danh của một sinh viên (admin)',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('students/:userId/history')
  async findStudentHistory(
    @Param('userId', ParseIntPipe) userId: number,
  ): Promise<ApiResponse<StudentAttendanceHistoryItemDto[]>> {
    const records =
      await this.attendanceRecordsService.findDetailedHistoryByUser(userId);

    return {
      success: true,
      data: records,
    };
  }

  @ApiOperation({
    summary: 'Gửi thủ công cảnh báo vắng học cho các sinh viên được chọn',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('absence-alerts/send')
  async sendAbsenceAlerts(
    @Body() dto: SendAbsenceAlertsDto,
  ): Promise<ApiResponse<SendAbsenceAlertsResult>> {
    const result = await this.absenceAlertService.sendManualWarnings(
      dto.userIds,
    );

    return {
      success: true,
      data: result,
    };
  }

  @ApiOperation({
    summary: 'Lấy chi tiết một bản ghi điểm danh theo ID',
  })
  @UseGuards(JwtAuthGuard, CourseScopeGuard)
  @CourseScopeTarget('record', 'id')
  @Get(':id')
  async findById(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ApiResponse<StudentAttendanceHistoryItemDto>> {
    const record = await this.attendanceRecordsService.findById(id);

    if (!record) {
      throw new NotFoundException({
        code: 'RECORD_NOT_FOUND',
        message: 'Không tìm thấy bản ghi điểm danh',
      });
    }

    if (user.role === 'participant') {
      const userRecord = await this.attendanceRecordsService.getBySessionAndUser(
        record.sessionId,
        user.userId,
      );
      if (!userRecord) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Bạn không có quyền truy cập bản ghi điểm danh này',
        });
      }
    }

    return {
      success: true,
      data: record,
    };
  }
}
