import { ApiSchema, PartialType, OmitType } from '@nestjs/swagger';

import { CreateSessionDto } from './create-session.dto';

@ApiSchema({ name: 'UpdateAttendanceSessionDto' })
export class UpdateSessionDto extends PartialType(
  OmitType(CreateSessionDto, ['seriesId'] as const),
  { skipNullProperties: false },
) {}
