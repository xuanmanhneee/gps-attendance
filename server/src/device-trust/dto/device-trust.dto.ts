import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  DeviceTrustStatus,
  type ReplaceDevicePayload,
} from '@gps-attendance/shared';

import { RegisterDeviceDto } from '../../check-in/attendance-check-in.dto';

export class CreateDeviceRequestDto extends RegisterDeviceDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  previousId?: number;
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}

export class ResolveDeviceRequestDto {
  @IsIn(['APPROVED', 'REJECTED'])
  status!: 'APPROVED' | 'REJECTED';
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  note!: string;
}

export class ListDevicesDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  search?: string;

  @IsOptional()
  @IsEnum(DeviceTrustStatus)
  trustStatus?: DeviceTrustStatus;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000000)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;
}

export class DeviceNoteDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class UpdateDeviceTrustDto extends DeviceNoteDto {
  @IsEnum(DeviceTrustStatus)
  trustStatus!: DeviceTrustStatus;
}

export class ReplaceDeviceDto
  extends DeviceNoteDto
  implements ReplaceDevicePayload
{
  @IsString()
  @Matches(/\S/)
  @MaxLength(255)
  newDeviceId!: string;

  @IsEnum(DeviceTrustStatus)
  trustStatus: DeviceTrustStatus = 'TRUSTED';
}
