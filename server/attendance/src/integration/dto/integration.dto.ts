import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type {
  CreateIntegrationSessionRequest,
  IntegrationUnitInput,
  IntegrationUserInput,
} from '@gps-attendance/shared';

export class IntegrationUnitDto implements IntegrationUnitInput {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  externalCode!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  parentCode?: string | null;

  @IsInt()
  @Min(1)
  @Max(3)
  level!: 1 | 2 | 3;
}

export class SyncUnitsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => IntegrationUnitDto)
  units!: IntegrationUnitDto[];
}

export class IntegrationUserDto implements IntegrationUserInput {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullname!: string;

  @IsIn(['participant', 'organizer'])
  role!: 'participant' | 'organizer';

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  unitCode!: string;
}

export class SyncUsersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => IntegrationUserDto)
  users!: IntegrationUserDto[];
}

export class CreateIntegrationSessionDto
  implements CreateIntegrationSessionRequest
{
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  externalId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  lecturerCode!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title!: string;

  @IsNumber()
  @IsLatitude()
  latitude!: number;

  @IsNumber()
  @IsLongitude()
  longitude!: number;

  @IsNumber()
  @IsPositive()
  radius!: number;

  @IsDateString({ strict: true, strictSeparator: true })
  openAt!: string;

  @IsDateString({ strict: true, strictSeparator: true })
  closeAt!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5000)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(50, { each: true })
  studentCodes!: string[];
}
