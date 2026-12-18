import { ApiSchema } from '@nestjs/swagger';
import {
  IsOptional,
  IsIn,
  IsInt,
  Min,
  Max,
  IsString,
  MaxLength,
  Matches,
  IsDateString,
} from 'class-validator';
import { Type } from 'class-transformer';
import type {
  CorrectAttendanceRequest,
  AttendanceStatus,
} from '@gps-attendance/shared';

@ApiSchema({ name: 'CorrectAttendanceDto' })
export class CorrectRecordDto implements CorrectAttendanceRequest {
  @IsIn(['present', 'absent', 'late', 'excused']) status!: AttendanceStatus;
  @IsString() @MaxLength(500) @Matches(/\S/) reason!: string;
}

export class SessionRangeDto {
  @IsOptional() @IsDateString({ strict: true }) from?: string;
  @IsOptional() @IsDateString({ strict: true }) until?: string;
}

export class MySessionsDto extends SessionRangeDto {
  @IsOptional() @IsIn(['current', 'history', 'calendar', 'report']) scope?:
    'current' | 'history' | 'calendar' | 'report';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) before?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class StatisticsDto extends SessionRangeDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) sessionId?: number;
  @IsOptional() @IsString() @MaxLength(100) code?: string;
}

export class ReadNoticeDto {
  @IsString() @MaxLength(150) version!: string;
}
