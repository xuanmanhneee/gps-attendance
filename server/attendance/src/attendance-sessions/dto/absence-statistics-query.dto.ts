import { IsDateString, IsOptional } from 'class-validator';

export class AbsenceStatisticsQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}
