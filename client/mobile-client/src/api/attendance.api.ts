import { createAttendanceClient } from '@gps-attendance/attendance-client';

import { buildDeviceInfo } from '../services/device-info';
import { getPublicKey } from '../services/device-proof';
import { isMockLocationForced } from '../services/dev-mode';
import { getSessionVersion } from '../services/token';
import { getIntegrity, prepareIntegrity } from '../services/integrity';
import { ensureLocationPermission, readLocation } from '../services/location';
import { httpClient } from './http';

export const prefetchEnabled =
  process.env.EXPO_PUBLIC_CHECK_IN_PREFETCH !== 'false';

export const attendanceApi = createAttendanceClient(httpClient, {
  getPublicKey,
  report(metrics) {
    if (process.env.EXPO_PUBLIC_CHECK_IN_METRICS === 'true')
      console.info(
        'attendance.performance',
        JSON.stringify({ ...metrics, prefetchEnabled }),
      );
  },
  sessionVersion: getSessionVersion,
  prepareCheckIn: async () => {
    await ensureLocationPermission();
    void prepareIntegrity();
  },
  getLocation: async () => {
    const location = await readLocation();
    return isMockLocationForced()
      ? { ...location, isMockLocation: true }
      : location;
  },
  getDevice: buildDeviceInfo,
  getIntegrity,
});
