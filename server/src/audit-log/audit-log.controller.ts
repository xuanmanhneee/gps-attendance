import { Require } from '../permissions/policy';
import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { AuditLogService } from './audit-log.service';
import { ListActivityDto } from './dto/list-activity.dto';

@ApiTags('audit-logs')
@ApiBearerAuth()
@Controller('v2/audit-logs')
export class AuditLogController {
  constructor(private readonly audit: AuditLogService) {}
  @Require('audit.read')
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListActivityDto,
  ) {
    return this.audit.list(query, user);
  }
}
