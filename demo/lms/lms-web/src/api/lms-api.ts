import type {
  PermissionGrant,
  UserPermissions,
} from '../../../src/integration/attendance-grants.ts';
import { request } from './http-client';
import type {
  AcademicTerm,
  AttendanceOptions,
  AttendanceSession,
  AttendanceSummary,
  Building,
  CallReport,
  Campus,
  Course,
  CourseDetail,
  LmsNotification,
  LmsScheduledSession,
  LmsUnit,
  LmsUser,
  Room,
  RosterImportReport,
  ScheduleTimetableSessionsResult,
  SubjectCourse,
  TimetableSlot,
} from '../types';

export type CreateSessionInput = {
  title: string;
  buildingId: number;
  radius: number;
  openAt: string;
  closeAt: string;
  periods?: number;
};

export type CreateGeneralSessionInput = CreateSessionInput & {
  unitCodes: string[];
  studentCodes: string[];
};

export type CreateClassInput = {
  code: string;
  name: string;
  lecturerCode: string;
  studentCodes: string[];
  courseCode?: string | null;
  termId?: number | null;
  roomId?: number | null;
  capacity?: number | null;
};

export type UpdateClassInput = {
  name?: string;
  lecturerCode?: string;
  courseCode?: string | null;
  termId?: number | null;
  roomId?: number | null;
  capacity?: number | null;
};

export type CreateTimetableSlotInput = {
  dayOfWeek?: number;
  scheduledDate?: string | null;
  startMinute: number;
  endMinute: number;
  periods?: number;
  roomId?: number | null;
};

export type ScheduleTimetableSessionsInput = {
  startDate: string;
  weeks: number;
  openTime: string;
  closeTime: string;
  radius?: number;
  buildingId?: number | null;
  titlePrefix?: string;
  timezoneOffsetMinutes?: number;
};

export type GradeEntryInput = {
  studentCode: string;
  attendanceScore?: number | null;
  midtermScore?: number | null;
  finalExamScore?: number | null;
  note?: string | null;
};

export type AttendanceAccess = {
  code: string;
  fullname: string;
  userId: number | null;
  grants: PermissionGrant[];
};
const permissionPath = '/api/admin/attendance-permissions';
export const lmsApi = {
  attendanceTemplates: () =>
    request<{ name: string; grants: PermissionGrant[] }[]>('/api/admin/attendance-templates'),
  attendancePermissions: () => request<AttendanceAccess[]>(permissionPath, { cache: 'no-store' }),
  setAttendancePermissions: (code: string, grants: PermissionGrant[], expected: PermissionGrant[]) =>
    request<UserPermissions>(permissionPath, {
      method: 'PUT',
      body: JSON.stringify({ code, grants, expected }),
    }),
  login: (username: string, password: string) =>
    request<{ token: string; user: LmsUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  me: () => request<LmsUser>('/api/auth/me'),
  logout: () => request('/api/auth/logout', { method: 'POST' }),

  // Units & Users
  units: () => request<LmsUnit[]>('/api/admin/units'),
  users: () => request<LmsUser[]>('/api/admin/users'),
  userProfiles: () => request<LmsUser[]>('/api/admin/user-profiles'),
  createUnit: (input: LmsUnit) =>
    request<{ unit: LmsUnit }>('/api/admin/units', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  createUser: (
    input: LmsUser & {
      role: 'lecturer' | 'student';
      grants: PermissionGrant[];
      username: string;
      password: string;
    },
  ) =>
    request<{
      user: LmsUser;
      sync: string;
      attendance: UserPermissions | null;
    }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateUser: (code: string, input: Partial<LmsUser>) =>
    request<{ user: LmsUser }>(`/api/admin/users/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  // Campuses, Buildings (GPS), Rooms (non-GPS)
  campuses: () => request<Campus[]>('/api/admin/campuses'),
  saveCampus: (input: Omit<Campus, 'id'> & { id?: number }) =>
    request<Campus>('/api/admin/campuses', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  adminBuildings: () => request<Building[]>('/api/admin/buildings'),
  saveBuilding: (input: Omit<Building, 'id'> & { id?: number }) =>
    request<Building>('/api/admin/buildings', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  buildings: () => request<Building[]>('/api/buildings'),
  adminRooms: () => request<Room[]>('/api/admin/rooms'),
  rooms: () => request<Room[]>('/api/rooms'),
  saveRoom: (input: Omit<Room, 'id'> & { id?: number }) =>
    request<Room>('/api/admin/rooms', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  // Academic Terms & Courses (Môn học, tín chỉ, học kỳ)
  adminTerms: () => request<AcademicTerm[]>('/api/admin/terms'),
  terms: () => request<AcademicTerm[]>('/api/terms'),
  saveTerm: (input: Omit<AcademicTerm, 'id'> & { id?: number }) =>
    request<AcademicTerm>('/api/admin/terms', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  adminSubjects: () => request<SubjectCourse[]>('/api/admin/courses'),
  subjects: () => request<SubjectCourse[]>('/api/courses'),
  saveSubject: (input: Omit<SubjectCourse, 'id'> & { id?: number }) =>
    request<SubjectCourse>('/api/admin/courses', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  // Course Sections (Lớp học phần -> Tag) & Roster (Đăng ký học phần)
  createClass: (input: CreateClassInput) =>
    request<{ class: Course }>('/api/admin/classes', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateClass: (id: number, input: UpdateClassInput) =>
    request<{ class: Course }>(`/api/admin/classes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  replaceRoster: (id: number, studentCodes: string[]) =>
    request<{ class: Course; studentCodes: string[] }>(
      `/api/admin/classes/${id}/roster`,
      { method: 'PUT', body: JSON.stringify({ studentCodes }) },
    ),
  importRoster: (id: number, studentCodes: string[]) =>
    request<{ class: Course; report: RosterImportReport }>(
      `/api/admin/classes/${id}/roster/import`,
      { method: 'POST', body: JSON.stringify({ studentCodes }) },
    ),
  courses: () => request<Course[]>('/api/classes'),
  course: (id: number) => request<CourseDetail>(`/api/classes/${id}`),

  // Timetable (Thời khóa biểu, lịch học)
  timetable: (classId?: number) =>
    request<TimetableSlot[]>(
      classId ? `/api/timetable?classId=${classId}` : '/api/timetable',
    ),
  classTimetable: (classId: number) =>
    request<TimetableSlot[]>(`/api/classes/${classId}/timetable`),
  createTimetableSlot: (classId: number, input: CreateTimetableSlotInput) =>
    request<TimetableSlot>(`/api/classes/${classId}/timetable`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  deleteTimetableSlot: (classId: number, slotId: number) =>
    request<{ deleted: boolean }>(
      `/api/classes/${classId}/timetable/${slotId}`,
      {
        method: 'DELETE',
      },
    ),
  scheduleTimetableSessions: (
    classId: number,
    slotId: number,
    input: ScheduleTimetableSessionsInput,
  ) =>
    request<ScheduleTimetableSessionsResult>(
      `/api/classes/${classId}/timetable/${slotId}/schedule-sessions`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    ),
  classSessions: (classId: number) =>
    request<LmsScheduledSession[]>(`/api/classes/${classId}/sessions`),

  // Attendance summary, Grades & Warnings (Email + App)
  attendanceSummary: (id: number) =>
    request<AttendanceSummary>(`/api/classes/${id}/attendance-summary`),
  saveGrades: (id: number, grades: GradeEntryInput[]) =>
    request<AttendanceSummary>(`/api/classes/${id}/grades`, {
      method: 'PUT',
      body: JSON.stringify({ grades }),
    }),
  classNotifications: (id: number) =>
    request<LmsNotification[]>(`/api/classes/${id}/notifications`),
  dispatchWarnings: (id: number, forceResend = false) =>
    request<{
      dispatched: LmsNotification[];
      skippedCount: number;
      notifications: LmsNotification[];
    }>(`/api/classes/${id}/warnings/dispatch`, {
      method: 'POST',
      body: JSON.stringify({ forceResend }),
    }),

  // Attendance sessions & integration
  attendanceOptions: () =>
    request<AttendanceOptions>('/api/attendance-options'),
  createSession: (classId: number, input: CreateSessionInput) =>
    request<{ session: { externalId: string } }>(
      `/api/classes/${classId}/sessions`,
      { method: 'POST', body: JSON.stringify(input) },
    ),
  createGeneralSession: (input: CreateGeneralSessionInput) =>
    request<{ session: { externalId: string }; participantCount: number }>(
      '/api/sessions',
      { method: 'POST', body: JSON.stringify(input) },
    ),
  session: (externalId: string) =>
    request<AttendanceSession>(
      `/api/integration/sessions/${encodeURIComponent(externalId)}`,
    ),
  cancelSession: (externalId: string) =>
    request<AttendanceSession>(
      `/api/integration/sessions/${encodeURIComponent(externalId)}/cancel`,
      { method: 'POST' },
    ),
  integrationReport: () => request<CallReport[]>('/api/integration/report'),
  sync: () =>
    request<{ report: CallReport[] }>('/api/integration/sync', {
      method: 'POST',
    }),
};
