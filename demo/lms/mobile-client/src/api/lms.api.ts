import { httpClient } from './http';

export interface MobileTimetableSlot {
  id: number;
  classId: number;
  dayOfWeek: number;
  scheduledDate: string | null;
  startMinute: number;
  endMinute: number;
  roomId: number | null;
  classCode: string;
  className: string;
  lecturerCode: string;
  roomCode: string | null;
  roomName: string | null;
  buildingId: number | null;
  buildingName: string | null;
}

export interface MobileCourseGrade {
  classId: number;
  classCode: string;
  className: string;
  credits: number | null;
  termName: string | null;
  lecturerCode: string;
  roomName: string | null;
  finalizedSessionCount: number;
  totalPeriods: number;
  sessionPeriods: number;
  maxAllowedAbsentPeriods: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  attendanceRate: number | null;
  needsVerification: boolean;
  eligibleSessionCount: number;
  lessons: {
    externalId: string;
    title: string;
    openAt: string;
    periods: number;
    status: 'present' | 'late' | 'absent' | 'excused' | 'pending' | 'unmarked';
    finalized: boolean;
  }[];
  asOf: string | null;
  absentPeriods: number;
  absentRate: number;
  remainingSafePeriods: number;
  warningStatus: 'safe' | 'warning' | 'exam_banned';
  attendanceScore: number | null;
  midtermScore: number | null;
  finalExamScore: number | null;
  finalScore: number | null;
  letterGrade: string | null;
}

export interface MobileLmsNotification {
  id: number;
  studentCode: string;
  classId: number;
  type: 'ATTENDANCE_WARNING' | 'EXAM_BANNED' | 'ATTENDANCE_OPENED';
  title: string;
  message: string;
  absentPeriods: number;
  totalPeriods: number;
  absentRate: number;
  emailTo: string | null;
  emailStatus: 'sent' | 'simulated' | 'failed' | 'no_email';
  readAt: string | null;
  createdAt: string;
}

export interface MobileLmsProfile {
  code: string;
  fullname: string;
  role: 'admin' | 'lecturer' | 'student';
  unitCode: string;
  email: string | null;
  phone: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  address: string | null;
  programName: string | null;
  cohort: string | null;
  studyMode: string | null;
}

export interface UpdateMobileLmsProfileInput {
  fullname?: string;
  email?: string | null;
  phone?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  address?: string | null;
  programName?: string | null;
  cohort?: string | null;
  studyMode?: string | null;
}

export const lmsMobileApi = {
  getMyTimetable(): Promise<MobileTimetableSlot[]> {
    return httpClient.get<MobileTimetableSlot[]>('/v0/timetable/me');
  },
  getMyGrades(): Promise<MobileCourseGrade[]> {
    return httpClient.get<MobileCourseGrade[]>('/v0/lms/grades/me');
  },
  getMyProfile(): Promise<MobileLmsProfile> {
    return httpClient.get<MobileLmsProfile>('/v0/lms/profile/me');
  },
  updateMyProfile(
    input: UpdateMobileLmsProfileInput,
  ): Promise<MobileLmsProfile> {
    return httpClient.patch<MobileLmsProfile>('/v0/lms/profile/me', input);
  },
  getMyNotifications(): Promise<MobileLmsNotification[]> {
    return httpClient.get<MobileLmsNotification[]>('/v0/lms/notifications/me');
  },
  pollMyNotifications(
    afterId: number,
    timeoutMs = 25_000,
  ): Promise<{ items: MobileLmsNotification[]; latestId: number }> {
    return httpClient.get<{ items: MobileLmsNotification[]; latestId: number }>(
      `/v0/lms/notifications/poll?afterId=${afterId}&timeout=${timeoutMs}`,
    );
  },
  markNotificationRead(id: number): Promise<MobileLmsNotification> {
    return httpClient.patch<MobileLmsNotification>(
      `/v0/lms/notifications/${id}/read`,
      {},
    );
  },
};
