import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { AuditAction } from '@gps-attendance/shared';

export class ListActivityDto {
  @IsOptional() @IsString() @MaxLength(100) account?: string;
  @IsOptional() @IsString() @MaxLength(64) device?: string;
  @IsOptional() @IsEnum(AuditAction) action?: AuditAction;
  @IsOptional() @IsDateString({ strict: true }) from?: string;
  @IsOptional() @IsDateString({ strict: true }) until?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  sessionId?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  participantId?: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page = 1;
}
