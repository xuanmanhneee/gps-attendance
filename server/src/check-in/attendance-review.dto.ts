import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Equals,
  IsUUID,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import type { ResolveAttendanceReviewRequest } from '@gps-attendance/shared';

export class ResolveAttendanceReviewDto implements ResolveAttendanceReviewRequest {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  reviewId!: string;

  @ApiPropertyOptional()
  @ValidateIf((dto: ResolveAttendanceReviewDto) => dto.decision === 'approve')
  @Equals(true)
  confirmedInPerson?: boolean;

  @ApiProperty({ enum: ['approve', 'reject'] })
  @IsIn(['approve', 'reject'])
  decision!: 'approve' | 'reject';

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  trustDeviceReviewId?: string;
}
