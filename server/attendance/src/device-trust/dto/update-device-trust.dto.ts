import { ApiProperty } from '@nestjs/swagger';
import { DeviceTrustStatus } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class UpdateDeviceTrustDto {
  @ApiProperty({ enum: ['UNVERIFIED', 'TRUSTED', 'BLOCKED'] })
  @IsEnum(DeviceTrustStatus)
  trustStatus!: DeviceTrustStatus;

  @ApiProperty({ required: false, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiProperty({
    required: false,
    description: 'Bắt buộc khi cấp ngoại lệ TRUSTED',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  sessionId?: number;
}
