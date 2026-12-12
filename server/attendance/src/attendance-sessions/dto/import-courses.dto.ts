import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';

class ImportCourseItemDto {
  @ApiProperty({ example: 'CNTT101' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  code!: string;

  @ApiPropertyOptional({ example: 'Nhập môn Công nghệ thông tin' })
  @IsOptional()
  @IsString()
  @MaxLength(180)
  name?: string;

  @ApiPropertyOptional({ example: 3 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(30)
  credits?: number;
}

class ImportCourseSectionDto {
  @ApiProperty({ example: '23120CT110103' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  code!: string;

  @ApiProperty({ example: 'CT1101' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  courseCode!: string;

  @ApiProperty({ example: '231' })
  @IsString()
  @Matches(/^\d{3}$/)
  termCode!: string;
}

class ImportCourseTermDto {
  @ApiProperty({ example: '231' })
  @IsString()
  @Matches(/^\d{3}$/)
  termCode!: string;

  @ApiProperty({ example: '2023-09-01' })
  @IsDateString()
  startDate!: string;

  @ApiProperty({ example: '2024-01-31' })
  @IsDateString()
  endDate!: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  updateExisting?: boolean;
}

export class ImportCoursesDto {
  @ApiProperty({ type: [ImportCourseItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => ImportCourseItemDto)
  courses!: ImportCourseItemDto[];

  @ApiPropertyOptional({ type: [ImportCourseSectionDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => ImportCourseSectionDto)
  sections?: ImportCourseSectionDto[];

  @ApiPropertyOptional({ type: [ImportCourseTermDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ImportCourseTermDto)
  terms?: ImportCourseTermDto[];
}
