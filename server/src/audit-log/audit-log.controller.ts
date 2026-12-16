import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { AuditLogService } from './audit-log.service';
import { ListActivityDto } from './dto/list-activity.dto';

@ApiTags('audit-logs')
@ApiBearerAuth()
@Controller('v0/audit-logs')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'organizer')
export class AuditLogController {
  constructor(private readonly audit: AuditLogService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListActivityDto,
  ) {
    return this.audit.list(query, user.role === 'admin' ? null : user.userId);
  }
}
