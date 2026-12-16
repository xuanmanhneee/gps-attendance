import type {
  AttendanceParticipantResponse,
  AttendanceStatus,
} from '@gps-attendance/shared';

import { attendanceBucket } from '@gps-attendance/shared';
export { attendanceSummary as summarizeAttendanceRecords } from '@gps-attendance/shared';

export type AttendanceRecordStatusFilter =
  'all' | AttendanceStatus | 'pending' | 'unmarked';

export const filterAttendanceRecords = (
  participants: AttendanceParticipantResponse[],
  query: string,
  status: AttendanceRecordStatusFilter,
): AttendanceParticipantResponse[] => {
  const normalizedQuery = query.trim().toLocaleLowerCase();

  return participants.filter((participant) => {
    if (status !== 'all' && attendanceBucket(participant) !== status)
      return false;
    if (!normalizedQuery) return true;

    return [participant.user.code, participant.user.fullname].some((value) =>
      value.toLocaleLowerCase().includes(normalizedQuery),
    );
  });
};
