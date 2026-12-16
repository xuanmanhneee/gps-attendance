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

  list(query: ListActivityDto, ownerId: number | null) {
    return this.auditLogRepository.list(query, ownerId);
  }

  record(entry: AuditEntry): Promise<void> {
    return this.auditLogRepository.create({
      ...entry,
      reason: entry.reason?.slice(0, 500),
    });
  }

  find(query: AuditLogQuery): Promise<AuditLogRecord[]> {
    return this.auditLogRepository.find(query);
  }
}
