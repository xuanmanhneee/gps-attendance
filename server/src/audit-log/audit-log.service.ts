import { authorize, has } from '../permissions/policy';
import { Inject, Injectable } from '@nestjs/common';
import type {
  AuditEntry,
  AuditLogQuery,
  AuditLogRecord,
} from './audit-log.model';
import type { IAuditLogRepository } from './audit-log.repository';
import { AUDIT_LOG_REPOSITORY } from './audit-log.repository.token';

import type { ListActivityDto } from './dto/list-activity.dto';

@Injectable()
export class AuditLogService {
  constructor(
    @Inject(AUDIT_LOG_REPOSITORY)
    private readonly auditLogRepository: IAuditLogRepository,
  ) {}

  list(
    query: ListActivityDto,
    user: import('../auth/types/authenticated-user.type').AuthenticatedUser,
  ) {
    const actor = authorize('audit.read', user.userId);
    const ownerId = has(actor, 'audit.read', 'all') ? null : actor.userId;
    return this.auditLogRepository.list(query, ownerId);
  }

  record(entry: AuditEntry, ...related: AuditEntry[]): Promise<void> {
    const truncate = (event: AuditEntry) => ({
      ...event,
      reason: event.reason?.slice(0, 500),
    });
    return this.auditLogRepository.create(
      truncate(entry),
      ...related.map(truncate),
    );
  }

  find(query: AuditLogQuery): Promise<AuditLogRecord[]> {
    return this.auditLogRepository.find(query);
  }
}
