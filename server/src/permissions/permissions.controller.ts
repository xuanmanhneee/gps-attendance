import { Controller, Get } from '@nestjs/common';
import { PermissionScopes } from '@gps-attendance/shared';
import { Require } from './policy';
@Controller('v2/permissions')
export class PermissionsController {
  @Get()
  @Require('authenticated')
  catalog() {
    return PermissionScopes;
  }
}
