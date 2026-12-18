import type { AttendanceSessionResponse } from '@gps-attendance/shared';

import { AttendanceSession } from './session.model';

export function toSessionResponse(
  session: AttendanceSession,
): AttendanceSessionResponse {
  return {
    id: session.id,
    seriesId: session.seriesId,
    title: session.title,
    latitude: session.latitude,
    longitude: session.longitude,
    radius: session.radius,
    openAt: session.openAt.toISOString(),
    closeAt: session.closeAt.toISOString(),
    status: session.status,
  };
}
