import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { RoomStatus } from '@prisma/client';

export class UpdateRegistryRoomDto {
  @IsOptional()
  @IsInt()
  @IsPositive()
  @Type(() => Number)
  buildingId?: number;

  @IsOptional()
  @IsString()
  @Matches(/^-?\d+$/, { message: 'Tầng chỉ được chứa số nguyên.' })
  @MaxLength(30)
  floor?: string | null;

  @IsOptional()
  @IsEnum(RoomStatus)
  status?: RoomStatus;
}
