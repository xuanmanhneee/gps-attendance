// dto/update-attendance-session.dto.ts
import { PartialType, OmitType } from '@nestjs/swagger';

import { CreateAttendanceSessionDto } from './create-attendance-session.dto';

export class UpdateAttendanceSessionDto extends PartialType(
  OmitType(CreateAttendanceSessionDto, ['seriesId'] as const),
  { skipNullProperties: false },
) {}
