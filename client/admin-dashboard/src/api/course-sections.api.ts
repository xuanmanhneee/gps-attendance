import { httpClient } from './http';
import type { TeachingSectionOption } from './attendance-sessions.api';
import type {
  SectionAbsenceAlertCandidate,
  SendAbsenceAlertsRequest,
  SendAbsenceAlertsResult,
} from '@gps-attendance/shared';

export interface CourseSectionStudent {
  id: number;
  code: string;
  fullname: string;
  email: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  cohort: string | null;
  academicYear?: string | null;
  studyMode?: string | null;
  enrolledAt: string;
}

export interface CourseSectionRoster {
  section: {
    id: number;
    code: string;
    capacity: number | null;
    lecturer: {
      id: number;
      code: string;
      fullname: string;
      homeroomClass: string | null;
    } | null;
    lecturers: Array<{
      id: number;
      code: string;
      fullname: string;
      homeroomClass: string | null;
    }>;
    course: { code: string; name: string };
    term: { name: string; academicYear: string; semester: number };
  };
  students: CourseSectionStudent[];
}

export interface CourseSectionLecturerAssignment {
  id: number;
  lecturerIds: number[];
  lecturers: Array<{ id: number; code: string; fullname: string }>;
}

export interface CourseSectionAttendanceOverview {
  section: {
    id: number;
    code: string;
    lecturerId: number | null;
    course: { code: string; name: string };
    term: {
      name: string;
      academicYear: string;
      semester: number;
      startDate: string;
      endDate: string;
    };
    allowOrganizerDeviceTrust: boolean;
  };
  taughtSessionCount: number;
  sessions: Array<{
    id: number;
    title: string;
    status: string;
    createdByCode: string | null;
    openAt: string;
    closeAt: string;
    isCompleted: boolean;
    presentCount: number;
    lateCount: number;
    absentCount: number;
    excusedCount: number;
    totalRecords: number;
  }>;
  students: Array<{
    id: number;
    code: string;
    fullname: string;
    email: string | null;
    cohort?: string | null;
    enrolledAt: string;
    presentCount: number;
    lateCount: number;
    absentCount: number;
    excusedCount: number;
    totalRecords: number;
    attendanceRate: number;
    absenceRate: number;
    absentSessions?: Array<{
      sessionId: number;
      title: string;
      openAt: string;
      periodLabel: string | null;
      note: string | null;
    }>;
  }>;
}

export interface CourseSectionAttendanceMatrix {
  section: {
    id: number;
    code: string;
    course: { code: string; name: string };
    term: { name: string; academicYear: string; semester: number };
  };
  sessions: Array<{
    id: number;
    title: string;
    openAt: string;
    closeAt: string;
  }>;
  students: Array<{
    userId: number;
    code: string;
    fullname: string;
    enrollmentStatus: 'active' | 'withdrawn' | 'completed';
    records: Array<{
      sessionId: number;
      status: 'present' | 'late' | 'absent' | 'excused' | null;
      checkedInAt: string | null;
    }>;
  }>;
}

export interface RosterImportResult {
  totalRows: number;
  studentsEnrolled: number;
  lecturersAssigned: number;
  createdAccounts: number;
  updatedAccounts: number;
  errors: Array<{ row: number; code: string; reason: string }>;
  importedCodes: string[];
  alreadyEnrolledCodes: string[];
  unknownCodes: string[];
  duplicateCodes: string[];
  capacityExceededCodes: string[];
  createdAccountCodes: string[];
  oneTimeCredentials: Array<{
    studentCode: string;
    username: string;
    temporaryPassword: string;
  }>;
  usernameConflictCodes: string[];
  missingAccountDataCodes: string[];
  conflictingCodes: string[];
}

export interface ImportSectionStudent {
  row?: number;
  studentCode: string;
  role?: string;
  username?: string;
  password?: string;
  fullname?: string;
  middleName?: string;
  firstName?: string;
  email?: string;
  dateOfBirth?: string;
  gender?: string;
  cohort?: string;
  academicYear?: string;
  studyMode?: string;
}

export interface CourseSectionCreationOptions {
  lecturers: Array<{ id: number; code: string; fullname: string }>;
  rooms: Array<{ id: number; code: string; name: string }>;
  courses: Array<{
    id: number;
    code: string;
    name: string;
    credits: number | null;
  }>;
  terms: Array<{
    academicYear: string;
    semester: number;
    name: string;
    startDate: string;
    endDate: string;
    isDateRangeDefault: boolean;
  }>;
}

export interface TimetableSlotInput {
  dayOfWeek?: number;
  scheduledDate?: string;
  startMinute: number;
  endMinute: number;
  roomId?: number;
}

export interface UpdateTimetableSlotInput {
  scheduledDate?: string | null;
  dayOfWeek?: number;
  startMinute?: number;
  endMinute?: number;
  roomId?: number | null;
}

export interface ImportCourseItem {
  code: string;
  name?: string;
  credits?: number;
}

export interface ImportCoursesInput {
  courses: ImportCourseItem[];
}

export interface CourseImportResult {
  createdCodes: string[];
  existingCodes: string[];
  duplicateCodes: string[];
  createdCourses: Array<{
    code: string;
    name: string;
    credits: number | null;
    createdByCode: string | null;
    createdAt: string;
  }>;
}

export interface CreateCourseSectionInput {
  courseCode: string;
  courseName: string;
  sectionCode: string;
  credits?: number;
  academicYear: string;
  semester: number;
  termName: string;
  startDate: string;
  endDate: string;
  lecturerId?: number;
  roomId?: number;
  capacity?: number;
}

export interface CreatedCourseSection {
  id: number;
  code: string;
  course: { code: string; name: string };
  term: { name: string; academicYear: string; semester: number };
}

export const courseSectionsApi = {
  list() {
    return httpClient.get<TeachingSectionOption[]>(
      '/v0/attendance-sessions/teaching-sections',
    );
  },

  getRoster(sectionId: number) {
    return httpClient.get<CourseSectionRoster>(
      `/v0/attendance-sessions/sections/${sectionId}/roster`,
    );
  },

  setLecturers(sectionId: number, lecturerIds: number[]) {
    return httpClient.patch<CourseSectionLecturerAssignment>(
      `/v0/attendance-sessions/sections/${sectionId}/lecturers`,
      { lecturerIds },
    );
  },

  getAttendanceOverview(sectionId: number) {
    return httpClient.get<CourseSectionAttendanceOverview>(
      `/v0/attendance-sessions/sections/${sectionId}/overview`,
    );
  },

  getAttendanceMatrix(sectionId: number) {
    return httpClient.get<CourseSectionAttendanceMatrix>(
      `/v0/attendance-sessions/sections/${sectionId}/attendance-matrix`,
    );
  },

  listAbsenceFeedbackRecipients(sectionId: number) {
    return httpClient.get<SectionAbsenceAlertCandidate[]>(
      `/v0/attendance-sessions/sections/${sectionId}/absence-alerts/recipients`,
    );
  },

  sendAbsenceFeedback(sectionId: number, userIds: number[]) {
    return httpClient.post<SendAbsenceAlertsResult>(
      `/v0/attendance-sessions/sections/${sectionId}/absence-alerts/send`,
      { userIds } satisfies SendAbsenceAlertsRequest,
    );
  },

  importRoster(sectionId: number, students: ImportSectionStudent[]) {
    return httpClient.post<RosterImportResult>(
      `/v0/attendance-sessions/sections/${sectionId}/roster/import`,
      { students },
    );
  },

  setCapacity(sectionId: number, capacity: number) {
    return httpClient.patch<{ id: number; capacity: number }>(
      `/v0/attendance-sessions/sections/${sectionId}/capacity`,
      { capacity },
    );
  },

  updateStudent(
    sectionId: number,
    studentId: number,
    profile: Pick<
      CourseSectionStudent,
      'fullname' | 'dateOfBirth' | 'gender' | 'cohort' | 'email'
    >,
  ) {
    return httpClient.patch<CourseSectionStudent>(
      `/v0/attendance-sessions/sections/${sectionId}/roster/${studentId}`,
      profile,
    );
  },

  removeStudent(sectionId: number, studentId: number) {
    return httpClient.delete<{ courseSectionId: number; userId: number; status: string }>(
      `/v0/attendance-sessions/sections/${sectionId}/roster/${studentId}`,
    );
  },

  setDeviceTrustDelegation(
    sectionId: number,
    allowOrganizerDeviceTrust: boolean,
  ) {
    return httpClient.patch<{
      id: number;
      code: string;
      allowOrganizerDeviceTrust: boolean;
    }>(
      `/v0/attendance-sessions/sections/${sectionId}/device-trust-delegation`,
      {
        allowOrganizerDeviceTrust,
      },
    );
  },

  getCreationOptions() {
    return httpClient.get<CourseSectionCreationOptions>(
      '/v0/attendance-sessions/sections/creation-options',
    );
  },

  importCourses(input: ImportCoursesInput) {
    return httpClient.post<CourseImportResult>(
      '/v0/attendance-sessions/courses/import',
      input,
    );
  },

  create(input: CreateCourseSectionInput) {
    return httpClient.post<CreatedCourseSection>(
      '/v0/attendance-sessions/sections',
      input,
    );
  },

  updateRoom(sectionId: number, roomId: number | null) {
    return httpClient.patch<{
      id: number;
      code: string;
      roomId: number | null;
      room: { id: number; code: string; name: string; floor: string | null; status: string } | null;
    }>(`/v0/attendance-sessions/sections/${sectionId}/room`, { roomId });
  },

  createTimetableSlot(sectionId: number, input: TimetableSlotInput) {
    return httpClient.post<{ id: number }>(
      `/v0/attendance-sessions/sections/${sectionId}/timetable`,
      input,
    );
  },

  updateTimetableSlot(
    sectionId: number,
    slotId: number,
    input: UpdateTimetableSlotInput,
  ) {
    return httpClient.patch(
      `/v0/attendance-sessions/sections/${sectionId}/timetable/${slotId}`,
      input,
    );
  },

  deleteTimetableSlot(sectionId: number, slotId: number) {
    return httpClient.delete(
      `/v0/attendance-sessions/sections/${sectionId}/timetable/${slotId}`,
    );
  },
};
