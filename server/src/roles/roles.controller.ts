import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  ParseIntPipe,
  Body,
  Inject,
  BadRequestException,
} from '@nestjs/common';
import { isPermissionGrant } from '@gps-attendance/shared';
import { Local } from '../auth/local-access';
import {
  ROLE_REPOSITORY,
  type RoleRepository,
  type RoleInput,
} from './role.repository';

function fields(body: unknown, keys: string[]) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(body, k))
  )
    throw new BadRequestException();
}
function ids(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.every((n) => Number.isSafeInteger(n) && n > 0 && n <= 2147483647) &&
    new Set(value).size === value.length
  );
}
function validate(body: RoleInput) {
  fields(body, ['name', 'clients', 'rules']);
  const { name, clients, rules } = body;
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 80 ||
    !Array.isArray(clients) ||
    new Set(clients).size !== clients.length ||
    !clients.every((c) => c === 'dashboard.login' || c === 'mobile.login') ||
    !Array.isArray(rules) ||
    rules.length > 100 ||
    !rules.every(isPermissionGrant)
  )
    throw new BadRequestException();
  return body;
}
@Controller('v2/admin/roles')
export class RolesController {
  constructor(@Inject(ROLE_REPOSITORY) private readonly repo: RoleRepository) {}
  @Get()
  @Local('role.read')
  catalog() {
    return this.repo.catalog();
  }
  @Post()
  @Local('role.manage')
  create(@Body() body: RoleInput) {
    return this.repo.save(undefined, validate(body));
  }
  @Put('assignments/:session/:user')
  @Local('role.assign')
  assignment(
    @Param('session', ParseIntPipe) session: number,
    @Param('user', ParseIntPipe) user: number,
    @Body() body: { assigned: boolean },
  ) {
    fields(body, ['assigned']);
    if (!ids([session]) || !ids([user]) || typeof body.assigned !== 'boolean')
      throw new BadRequestException();
    return this.repo.assignment(session, user, body.assigned);
  }
  @Put(':id/members')
  @Local('role.assign')
  members(
    @Param('id') id: string,
    @Body() body: { add: number[]; remove: number[] },
  ) {
    fields(body, ['add', 'remove']);
    if (
      !ids(body.add) ||
      !ids(body.remove) ||
      body.add.some((n) => body.remove.includes(n))
    )
      throw new BadRequestException();
    return this.repo.members(id, body.add, body.remove);
  }
  @Put(':id')
  @Local('role.manage')
  update(@Param('id') id: string, @Body() body: RoleInput) {
    return this.repo.save(id, validate(body));
  }
  @Delete(':id')
  @Local('role.manage')
  delete(@Param('id') id: string) {
    return this.repo.save(id, null);
  }
}
