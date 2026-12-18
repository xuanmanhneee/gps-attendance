import type {
  DeviceListResponse,
  DeviceRequest,
  DeviceTrustStatus,
  ReplaceDevicePayload,
} from '@gps-attendance/shared';
import { httpClient } from './http';

const path = '/v2/admin/devices';

export const deviceTrustApi = {
  requests() {
    return httpClient.getFresh<DeviceRequest[]>(path + '/requests');
  },
  decide(id: number, status: 'APPROVED' | 'REJECTED', note: string) {
    return httpClient.post(path + '/requests/' + id + '/decision', {
      status,
      note,
    });
  },
  list(page: number, search: string, status: string) {
    const query = new URLSearchParams({ page: String(page), limit: '15' });
    if (search.trim()) query.set('search', search.trim());
    if (status) query.set('trustStatus', status);
    return httpClient.getFresh<DeviceListResponse>(`${path}?${query}`);
  },
  updateTrust(id: number, trustStatus: DeviceTrustStatus, note?: string) {
    return httpClient.patch(`${path}/${id}/trust`, { trustStatus, note });
  },
  replaceDevice(id: number, payload: ReplaceDevicePayload) {
    return httpClient.post(`${path}/${id}/replace`, payload);
  },
  resetDevice(id: number, note?: string) {
    return httpClient.delete(
      `${path}/${id}${note ? '?note=' + encodeURIComponent(note) : ''}`,
    );
  },
};
