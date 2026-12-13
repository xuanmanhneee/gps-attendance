import type {
  SendAbsenceAlertsResult,
  StudentAttendanceHistoryItemDto,
} from '@gps-attendance/shared';

import { httpClient } from './http';

export const attendanceRecordsApi = {
  getStudentHistory(userId: number) {
    return httpClient.getFresh<StudentAttendanceHistoryItemDto[]>(
      `/v0/attendance/records/students/${userId}/history`,
    );
  },

  sendAbsenceAlerts(userIds: number[]) {
    return httpClient.post<SendAbsenceAlertsResult>(
      '/v0/attendance/records/absence-alerts/send',
      { userIds },
    );
  },
};
