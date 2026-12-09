import { ApiProperty } from '@nestjs/swagger';
import {
  IsDateString,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsPositive,
  IsString,
  IsIn,
  Min,
  Max,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import type { CreateAttendanceSessionRequest } from '@gps-attendance/shared';
import { UserFilterCriteriaDto } from './user-filter-criteria.dto';

export class CreateAttendanceSessionDto implements CreateAttendanceSessionRequest {
  @ApiProperty({ example: 'Điểm danh buổi sáng - Lớp CNTT K20' })
  @IsString()
  @IsNotEmpty()
  title!: string;

  @ApiProperty({ example: 21.028511 })
  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @ApiProperty({ example: 105.804817 })
  @IsOptional()
  @IsLongitude()
  longitude?: number;

  @ApiProperty({
    example: 50,
    description: 'Bán kính hợp lệ, đơn vị mét',
  })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  radius?: number;

  @ApiProperty({ example: '2026-08-16T07:00:00.000Z' })
  @IsDateString()
  openAt!: string;

  @ApiProperty({ example: '2026-08-16T07:15:00.000Z' })
  @IsDateString()
  closeAt!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @IsPositive()
  courseSectionId?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @IsPositive()
  timetableSlotId?: number;

  @ApiProperty({
    required: false,
    type: () => UserFilterCriteriaDto,
    example: {
      codeFilter: {
        addCodes: ['2312686', '2312682', '2312716'],
      },
    },
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => UserFilterCriteriaDto)
  participantCriteria?: CreateAttendanceSessionRequest['participantCriteria'];

  @ApiProperty({
    required: false,
    enum: ['DISABLED', 'OPTIONAL', 'REQUIRED'],
    default: 'OPTIONAL',
  })
  @IsOptional()
  @IsIn(['DISABLED', 'OPTIONAL', 'REQUIRED'])
  bleVerificationMode?: 'DISABLED' | 'OPTIONAL' | 'REQUIRED';

  @ApiProperty({ required: false, minimum: -100, maximum: -30, default: -80 })
  @IsOptional()
  @IsInt()
  @Min(-100)
  @Max(-30)
  bleRssiThreshold?: number;
}
