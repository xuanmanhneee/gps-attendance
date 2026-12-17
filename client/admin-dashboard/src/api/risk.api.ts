import type { RiskAction, RiskPage } from '@gps-attendance/shared';
import { httpClient } from './http';
const path = '/v0/risk-flags';
export const riskApi = {
  alerts: () => httpClient.getFresh<number>(path + '/alerts'),
  list(page: number, view: string, userId?: number) {
    const query = new URLSearchParams({ page: String(page), view });
    if (userId) query.set('userId', String(userId));
    return httpClient.getFresh<RiskPage>(path + '?' + query);
  },
  change(id: number, action: RiskAction, note: string) {
    return httpClient.patch<null>(path + '/' + id, { action, note });
  },
};
