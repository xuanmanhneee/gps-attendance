import type { ActivityPage } from '@gps-attendance/shared';
import { httpClient } from './http';

export interface ActivityFilters {
  participantId?: string;
  account: string;
  device: string;
  sessionId: string;
  action: string;
  from: string;
  until: string;
}

export const activityApi = {
  list(page: number, filters: ActivityFilters) {
    const query = new URLSearchParams({ page: String(page) });
    for (const [key, value] of Object.entries(filters)) {
      if (!value.trim()) continue;
      if (key === 'from' || key === 'until') {
        const date = new Date(value + 'T00:00:00');
        if (key === 'until') date.setDate(date.getDate() + 1);
        query.set(key, date.toISOString());
      } else query.set(key, value.trim());
    }
    return httpClient.getFresh<ActivityPage>('/v2/audit-logs?' + query);
  },
};
