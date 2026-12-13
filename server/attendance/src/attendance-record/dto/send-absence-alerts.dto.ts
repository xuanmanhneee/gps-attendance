import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  Min,
} from 'class-validator';
import type { SendAbsenceAlertsRequest } from '@gps-attendance/shared';

export class SendAbsenceAlertsDto implements SendAbsenceAlertsRequest {
  @ApiProperty({
    type: [Number],
    minItems: 1,
    maxItems: 1000,
    uniqueItems: true,
    example: [2312631, 2312686],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  userIds!: number[];
}
