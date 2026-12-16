// server/unit/dto/create-unit.dto.ts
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
import { CreateUnitRequest } from '@gps-attendance/shared';

export class CreateUnitDto implements CreateUnitRequest {
  @IsString()
  @Matches(/\S/)
  @MaxLength(150)
  name!: string;

  @ValidateIf((_, value) => value !== null)
  @IsOptional()
  @IsInt()
  @IsPositive()
  @Max(2147483647)
  parentId?: number | null;
}
