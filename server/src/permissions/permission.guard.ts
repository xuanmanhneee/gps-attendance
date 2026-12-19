import {
  IntegrationAccess,
  isMachine,
  machineContext,
} from '../integration/access';
import {
  localAccess,
  checkLocalRequest,
  type LocalAction,
} from '../auth/local-access';
import { runtimeSource } from '../prisma/runtime-source';
import type { MachinePermission, Permission } from '@gps-attendance/shared';
import {
  ExecutionContext,
  Injectable,
  Inject,
  type NestInterceptor,
  type CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CheckInLoadGuard } from '../check-in/check-in-load.guard';
import {
  POLICY,
  riskPermission,
  denied,
  has,
  rejectGrants,
  runAs,
  type Policy,
} from './policy';
import {
  PERMISSION_REPOSITORY,
  type PermissionRepository,
} from './permission.repository';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import type { PermissionScope } from '@gps-attendance/shared';
import { track } from '../audit-log/request-activity';

@Injectable()
export class PermissionGuard {
  constructor(
    private readonly load: CheckInLoadGuard,
    private readonly jwt: JwtAuthGuard,
    private readonly integration?: IntegrationAccess,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const policy = Reflect.getMetadata(POLICY, ctx.getHandler()) as
      | {
          action: Policy;
          scope?: PermissionScope;
          integration?: false;
          local?: false;
        }
      | { local: true; action: LocalAction; integration?: false; scope?: never }
      | {
          integration: true;
          action: Permission | MachinePermission;
          local?: false;
          scope?: never;
        }
      | undefined;
    if (!policy) denied();
    const { action, scope, integration, local } = policy;
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (
      !integration &&
      ['x-api-key', 'x-attendance-delegation', 'x-user-code'].some(
        (h) => req.headers?.[h] !== undefined,
      )
    )
      denied();
    if (action === 'public') {
      rejectGrants(req.body);
      return true;
    }
    track({
      operation: action,
      resource: String(
        req.params.externalId ??
          req.params.id ??
          req.params.sessionId ??
          req.params.tagId ??
          req.params.userId ??
          (typeof req.body?.sessionId === 'number'
            ? req.body.sessionId
            : undefined) ??
          req.route?.path,
      ),
    });
    if (action === 'attendance.checkin' && !(await this.load.canActivate(ctx)))
      return false;
    if (integration) {
      if (!this.integration) denied();
      const sourceId = await this.integration.authenticate(req, action);
      track({ sourceId, subject: req.user?.subject });
      if (action !== 'integration.permissions.write') rejectGrants(req.body);
      rejectGrants(req.query);
      return true;
    }
    if (runtimeSource() !== 1 || isMachine(action)) denied();
    if (!(await this.jwt.canActivate(ctx))) denied();
    const actor = req.user;
    track({ sourceId: actor.sourceId, subject: actor.subject });
    if (local) {
      checkLocalRequest(actor, action, req.body);
      rejectGrants(req.query);
      return true;
    }
    rejectGrants(req.body);
    rejectGrants(req.query);
    if (action === 'authenticated') return true;
    if (action === 'risk.list')
      return (
        has(actor, 'risk.read') || has(actor, 'risk.readSession') || denied()
      );
    if (action === 'risk.change') {
      const permission = riskPermission(req.body?.action);
      track({ operation: permission });
      return has(actor, permission) || denied();
    }
    return has(actor, action, scope) || denied();
  }
}

@Injectable()
export class PermissionContext implements NestInterceptor {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly repository: PermissionRepository,
  ) {}
  intercept(ctx: ExecutionContext, next: CallHandler) {
    if (Reflect.getMetadata(POLICY, ctx.getHandler())?.action === 'public')
      return next.handle();
    const policy = Reflect.getMetadata(POLICY, ctx.getHandler());
    if (policy.integration && isMachine(policy.action))
      return new Observable((subscriber) =>
        machineContext.run(
          { sourceId: this.repository.sourceId, action: policy.action },
          () => next.handle().subscribe(subscriber),
        ),
      );
    const { user } = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (policy.local)
      return new Observable((subscriber) =>
        localAccess.run(user, () => next.handle().subscribe(subscriber)),
      );
    return new Observable((subscriber) =>
      runAs(user, this.repository, () => next.handle().subscribe(subscriber)),
    );
  }
}
