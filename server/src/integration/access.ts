import { track } from '../audit-log/request-activity';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
  SetMetadata,
} from '@nestjs/common';
import {
  isActingUser,
  grantKey,
  isPermissionGrant,
  PermissionErrorCode,
  MachinePermissions,
  type MachinePermission,
  type PermissionGrant,
  type Permission,
} from '@gps-attendance/shared';
import { PrismaService } from '../prisma/prisma.service';
import { POLICY, denied, hidden, has } from '../permissions/policy';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';

export const Integration = (action: Permission | MachinePermission) =>
  SetMetadata(POLICY, { action, integration: true });
export function isMachine(action: string): action is MachinePermission {
  return MachinePermissions.some((p) => p === action);
}
export const machineContext = new AsyncLocalStorage<{
  keyId: string;
  action: MachinePermission;
}>();
export function machine(action: MachinePermission) {
  const ctx = machineContext.getStore();
  if (ctx?.action !== action) denied();
  return ctx.keyId;
}
function invalid(): never {
  throw new BadRequestException({
    code: PermissionErrorCode.INVALID_DELEGATION,
    message: 'Ngữ cảnh ủy quyền không hợp lệ',
  });
}
function unauthorized(): never {
  throw new UnauthorizedException({
    code: PermissionErrorCode.UNAUTHENTICATED,
    message: 'Kết nối không hợp lệ',
  });
}
export function delegation(raw: string | undefined, limits: unknown) {
  if (raw === undefined) unauthorized();
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    invalid();
  }
  if (!isActingUser(value)) invalid();
  if (!Array.isArray(limits) || !limits.every(isPermissionGrant)) denied();
  const allowed = new Set(limits.map(grantKey));
  if (value.grants?.some((g) => !allowed.has(grantKey(g)))) denied();
  return value;
}
@Injectable()
export class IntegrationAccess {
  constructor(private readonly db: PrismaService) {}
  async authenticate(
    req: AuthenticatedRequest,
    action: Permission | MachinePermission,
  ) {
    const key = req.get('x-api-key');
    if (!req.secure || !key || !/^[a-f0-9]{64}$/.test(key)) unauthorized();
    if (
      req.get('x-user-code') !== undefined ||
      req.get('authorization') !== undefined
    )
      invalid();
    const link = await this.db.integrationKey.findFirst({
      where: {
        digest: createHash('sha256').update(key).digest('hex'),
        revokedAt: null,
      },
      select: { id: true, machinePermissions: true, delegationLimits: true },
    });
    if (!link) unauthorized();
    track({ connectionId: link.id });
    const raw = req.get('x-attendance-delegation');
    if (isMachine(action)) {
      if (raw !== undefined) invalid();
      if (!link.machinePermissions.includes(action)) denied();
      return link.id;
    }
    const { subject, grants: requested } = delegation(
      raw,
      link.delegationLimits,
    );
    const person = await this.db.user.findFirst({
      where: { code: subject, active: true },
      select: { id: true, access: { select: { grants: true } } },
    });
    if (!person) hidden();
    const stored = person.access?.grants;
    const limits = link.delegationLimits;
    if (
      !Array.isArray(stored) ||
      !stored.every(isPermissionGrant) ||
      !Array.isArray(limits) ||
      !limits.every(isPermissionGrant)
    )
      denied();
    const allowed = new Set(limits.map(grantKey));
    const effective = stored.filter((g) => allowed.has(grantKey(g)));
    const keys = new Set(effective.map(grantKey));
    if (requested?.some((g) => !keys.has(grantKey(g)))) denied();
    const grants = requested ?? effective;
    track({ subject });
    req.user = {
      userId: person.id,
      username: subject,
      subject,
      grants,
    };
    if (!has(req.user, action)) denied();
    return link.id;
  }
}
