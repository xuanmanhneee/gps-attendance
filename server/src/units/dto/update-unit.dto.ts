import {
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  Matches,
  Max,
  ValidateIf,
} from 'class-validator';
import { UpdateUnitRequest } from '@gps-attendance/shared';

export class UpdateUnitDto implements UpdateUnitRequest {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(150)
  name?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(32)
  confirmation?: string;

  // null nghĩa là chuyển Unit lên làm gốc nên được phép; khác null thì phải
  // là id nguyên dương.
  @ValidateIf((_, value) => value !== null)
  @IsOptional()
  @IsInt()
  @IsPositive()
  @Max(2147483647)
  parentId?: number | null;
}
