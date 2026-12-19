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
  sourceId: number;
  action: MachinePermission;
}>();
export function machine(action: MachinePermission, sourceId: number) {
  const ctx = machineContext.getStore();
  if (ctx?.action !== action || ctx.sourceId !== sourceId || sourceId === 1)
    denied();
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
    if (
      !req.secure ||
      this.db.sourceId === 1 ||
      !key ||
      !/^[a-f0-9]{64}$/.test(key)
    )
      unauthorized();
    if (
      req.get('x-user-code') !== undefined ||
      req.get('authorization') !== undefined
    )
      invalid();
    const link = await this.db.integrationKey.findFirst({
      where: {
        digest: createHash('sha256').update(key).digest('hex'),
        revokedAt: null,
        sourceId: this.db.sourceId,
        source: { active: true },
      },
      select: { id: true, source: true },
    });
    if (!link) unauthorized();
    const sourceId = link.source.id;
    track({ sourceId, connectionId: link.id });
    const raw = req.get('x-attendance-delegation');
    if (isMachine(action)) {
      if (raw !== undefined) invalid();
      if (!link.source.machinePermissions.includes(action)) denied();
      return sourceId;
    }
    const { subject, grants: requested } = delegation(
      raw,
      link.source.delegationLimits,
    );
    const person = await this.db.user.findFirst({
      where: { sourceId, code: subject, active: true },
      select: { id: true, access: { select: { grants: true } } },
    });
    if (!person) hidden();
    const stored = person.access?.grants;
    const limits = link.source.delegationLimits;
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
      sourceId,
      grants,
    };
    if (!has(req.user, action)) denied();
    return sourceId;
  }
}
