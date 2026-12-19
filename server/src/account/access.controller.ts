import {
  Controller,
  Get,
  Put,
  Param,
  ParseIntPipe,
  Body,
  Inject,
  BadRequestException,
} from '@nestjs/common';
import { LoginPermissions, validGrants } from '@gps-attendance/shared';
import { Local } from '../auth/local-access';
import {
  ACCESS_REPOSITORY,
  type AccessRepository,
  type AccessInput,
} from './access.repository';
@Controller('v2/admin/permissions')
export class AccessController {
  constructor(
    @Inject(ACCESS_REPOSITORY) private readonly repo: AccessRepository,
  ) {}
  @Get()
  @Local('permission.read')
  catalog() {
    return this.repo.catalog();
  }
  @Put('assignments/:session/:user')
  @Local('permission.assign')
  assignment(
    @Param('session', ParseIntPipe) session: number,
    @Param('user', ParseIntPipe) user: number,
    @Body() body: { assigned: boolean },
  ) {
    if (
      !body ||
      Object.keys(body).length !== 1 ||
      typeof body.assigned !== 'boolean' ||
      ![session, user].every((n) => n > 0 && n <= 2147483647)
    )
      throw new BadRequestException();
    return this.repo.assignment(session, user, body.assigned);
  }
  @Put(':user')
  @Local('permission.manage')
  replace(
    @Param('user', ParseIntPipe) user: number,
    @Body() body: AccessInput,
  ) {
    if (
      !body ||
      user < 1 ||
      user > 2147483647 ||
      Object.keys(body).length !== 2 ||
      !Array.isArray(body.permissions) ||
      !body.permissions.every((p) => LoginPermissions.includes(p)) ||
      new Set(body.permissions).size !== body.permissions.length ||
      !validGrants(body.grants)
    )
      throw new BadRequestException();
    return this.repo.replace(user, body);
  }
}
