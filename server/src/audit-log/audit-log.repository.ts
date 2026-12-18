import type {
  AuditEntry,
  AuditLogQuery,
  AuditLogRecord,
} from './audit-log.model';

import type { ActivityPage } from '@gps-attendance/shared';
import type { ListActivityDto } from './dto/list-activity.dto';

export interface IAuditLogRepository {
  list(query: ListActivityDto, ownerId: number | null): Promise<ActivityPage>;
  create(entry: AuditEntry, ...related: AuditEntry[]): Promise<void>;
  find(query: AuditLogQuery): Promise<AuditLogRecord[]>;
}
