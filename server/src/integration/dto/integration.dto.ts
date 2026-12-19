import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  Min,
  Max,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class IntegrationUnitDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^\S(?:.*\S)?$/)
  @MaxLength(100)
  externalCode!: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\S(?:.*\S)?$/)
  @MaxLength(150)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  parentCode?: string | null;
}

export class SyncIntegrationUnitsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => IntegrationUnitDto)
  units!: IntegrationUnitDto[];
}

export class IntegrationUserDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^\S(?:.*\S)?$/)
  @MaxLength(50)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\S(?:.*\S)?$/)
  @MaxLength(150)
  fullname!: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\S(?:.*\S)?$/)
  @MaxLength(100)
  unitCode!: string;
}

export class SyncIntegrationUsersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => IntegrationUserDto)
  users!: IntegrationUserDto[];
}

export class IntegrationTagDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^\S(?:.*\S)?$/)
  @MaxLength(100)
  externalCode!: string;
  @IsString()
  @IsNotEmpty()
  @Matches(/^\S(?:.*\S)?$/)
  @MaxLength(100)
  name!: string;
  @IsString()
  @IsNotEmpty()
  @Matches(/^\S(?:.*\S)?$/)
  @MaxLength(50)
  organizerCode!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5000)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(/^\S(?:.*\S)?$/, { each: true })
  @MaxLength(50, { each: true })
  participantCodes!: string[];
}

export class SyncIntegrationTagsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => IntegrationTagDto)
  tags!: IntegrationTagDto[];
}

export class CreateIntegrationSessionDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^\S(?:.*\S)?$/)
  @MaxLength(100)
  externalId!: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\S(?:.*\S)?$/)
  @MaxLength(255)
  title!: string;

  @IsLatitude()
  latitude!: number;

  @IsLongitude()
  longitude!: number;

  @IsNumber()
  @ApiProperty({ minimum: 0.01, maximum: 999999.99 })
  @Min(0.01)
  @Max(999999.99)
  radius!: number;

  @IsDateString({ strict: true })
  openAt!: string;

  @IsDateString({ strict: true })
  closeAt!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5000)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(/^\S(?:.*\S)?$/, { each: true })
  @MaxLength(50, { each: true })
  participantCodes!: string[];
}

export class IntegrationAnalyticsDto {
  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(100, { each: true })
  externalIds!: string[];

  @IsIn(['all', 'finalized'])
  scope!: 'all' | 'finalized';

  @IsInt()
  @Min(0)
  @Max(2147483647)
  skip = 0;
}
