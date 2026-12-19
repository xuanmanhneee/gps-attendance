import { createAttendanceClient } from '@gps-attendance/attendance-client';

import { buildDeviceInfo } from '../services/device-info';
import { isMockLocationForced } from '../services/dev-mode';
import { getIntegrity } from '../modules/integrity';
import { getCurrentLocation } from '../services/location';
import { httpClient } from './http';

// LMS exposes its own mobile routes and resolves the logged-in student.
const lmsPath = (path: string) => path.replace(/^\/v2\//, '/v0/');
export const attendanceApi = createAttendanceClient({
  get: <T>(path: string) => httpClient.get<T>(lmsPath(path)),
  post: <T>(path: string, body?: unknown) => httpClient.post<T>(lmsPath(path), body),
}, {
  getLocation: async () => {
    const location = await getCurrentLocation();
    return isMockLocationForced()
      ? { ...location, isMockLocation: true }
      : location;
  },
  getDevice: buildDeviceInfo,
  getIntegrity,
});
