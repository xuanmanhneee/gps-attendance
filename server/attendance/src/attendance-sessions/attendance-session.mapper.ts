import type { AttendanceSessionResponse } from '@gps-attendance/shared';

import { AttendanceSession } from './attendance-session.model';

export function toAttendanceSessionResponse(
  session: AttendanceSession,
): AttendanceSessionResponse {
  return {
    id: session.id,
    title: session.title,
    latitude: session.latitude,
    longitude: session.longitude,
    radius: session.radius,
    gpsAccuracyThreshold: session.gpsAccuracyThreshold ?? null,
    lecturerValidationRadius: session.lecturerValidationRadius ?? null,
    buildingId: session.buildingId ?? null,
    roomId: session.roomId ?? null,
    timetableSlotId: session.timetableSlotId ?? null,
    courseSectionId: session.courseSectionId ?? null,
    locationSource: session.locationSource ?? 'MANUAL',
    bleVerificationMode: session.bleVerificationMode ?? 'OPTIONAL',
    bleRssiThreshold: session.bleRssiThreshold ?? -75,
    location: {
      building: session.building ?? null,
      room: session.room ?? null,
    },
    courseSection: session.courseSection ?? null,
    openAt: session.openAt.toISOString(),
    closeAt: session.closeAt.toISOString(),
    createdAt: session.createdAt.toISOString(),
    status: session.status,
  };
}
