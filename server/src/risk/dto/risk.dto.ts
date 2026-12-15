import { Type, Transform } from 'class-transformer';
import {
  IsIn,
  IsString,
  IsInt,
  IsOptional,
  Length,
  Min,
  Max,
} from 'class-validator';
import type { RiskAction } from '@gps-attendance/shared';
export class ListRiskDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page = 1;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  userId?: number;
  @IsOptional() @IsIn(['active', 'all', 'referred', 'high']) view?: string;
}
export class ChangeRiskDto {
  @IsIn(['EXPLAIN', 'REFER', 'CONFIRM', 'DISMISS', 'CLEAR', 'LOCK', 'UNLOCK'])
  action!: RiskAction;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 500)
  note!: string;
}
