// dto/update-attendance-session.dto.ts
import { PartialType } from '@nestjs/swagger';

import { CreateAttendanceSessionDto } from './create-attendance-session.dto';

// Keep the create shape so the service can explicitly reject locked fields
// instead of silently stripping them before enforcing session-state rules.
export class UpdateAttendanceSessionDto extends PartialType(
  CreateAttendanceSessionDto,
) {}
