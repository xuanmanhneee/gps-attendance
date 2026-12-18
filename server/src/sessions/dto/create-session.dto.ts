import { ApiSchema, ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsOptional,
  IsUUID,
  IsLatitude,
  IsLongitude,
  Matches,
  MaxLength,
  IsNumber,
  Min,
  Max,
  IsString,
  ValidateNested,
} from 'class-validator';

import { UserFilterCriteriaDto } from './user-filter-criteria.dto';

@ApiSchema({ name: 'CreateAttendanceSessionDto' })
export class CreateSessionDto {
  @IsOptional() @IsUUID() seriesId?: string;
  @ApiProperty({ example: 'Điểm danh buổi sáng - Lớp CNTT K20' })
  @IsString()
  @Matches(/\S/)
  @MaxLength(255)
  title!: string;

  @ApiProperty({ example: 21.028511 })
  @IsLatitude()
  latitude!: number;

  @ApiProperty({ example: 105.804817 })
  @IsLongitude()
  longitude!: number;

  @ApiProperty({ example: 50, description: 'Bán kính hợp lệ, đơn vị mét' })
  @IsNumber()
  @Min(0.01)
  @Max(999999.99)
  radius!: number;

  @ApiProperty({ example: '2026-08-16T07:00:00.000Z' })
  @IsDateString({ strict: true })
  openAt!: string;

  @ApiProperty({ example: '2026-08-16T07:15:00.000Z' })
  @IsDateString({ strict: true })
  closeAt!: string;

  @ApiProperty({ type: () => UserFilterCriteriaDto })
  @ValidateNested()
  @Type(() => UserFilterCriteriaDto)
  participantCriteria!: UserFilterCriteriaDto;
}
