export type LmsUnitType = 'school' | 'faculty' | 'major' | 'cohort_class';

export type LmsUnit = {
  code: string;
  name: string;
  parentCode: string | null;
  level?: number;
  unitType?: LmsUnitType;
};

export type LmsUser = {
  active?: boolean;
  code: string;
  fullname: string;
  role: 'admin' | 'lecturer' | 'student';
  unitCode: string;
  email?: string | null;
  phone?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  address?: string | null;
  programName?: string | null;
  cohort?: string | null;
  studyMode?: string | null;
};

export type Campus = {
  id: number;
  code: string;
  name: string;
};

export type Building = {
  id: number;
  campusId?: number | null;
  campus: string;
  radius: number;
  active: number;
  code: string;
  name: string;
  latitude: number;
  longitude: number;
};

export type Room = {
  id: number;
  code: string;
  name: string;
  buildingId: number;
  floor: string | null;
  capacity: number | null;
  active: number;
};

export type AcademicTerm = {
  id: number;
  code: string;
  name: string;
  academicYear: string;
  semester: number;
  startDate: string;
  endDate: string;
};

export type SubjectCourse = {
  id: number;
  code: string;
  name: string;
  credits: number;
  totalPeriods: number;
  unitCode: string | null;
  active: number;
};

export type Course = {
  id: number;
  code: string;
  name: string;
  lecturerCode: string;
  courseCode?: string | null;
  credits?: number | null;
  totalPeriods?: number;
  sessionPeriods?: number;
  termId?: number | null;
  termName?: string | null;
  roomId?: number | null;
  roomCode?: string | null;
  roomName?: string | null;
  buildingId?: number | null;
  buildingName?: string | null;
  capacity?: number | null;
  studentCount?: number;
};

export type TimetableSlot = {
  id: number;
  classId: number;
  dayOfWeek: number;
  scheduledDate: string | null;
  startMinute: number;
  endMinute: number;
  periods: number;
  roomId: number | null;
  classCode: string;
  className: string;
  lecturerCode: string;
  roomCode: string | null;
  roomName: string | null;
  buildingId: number | null;
  buildingName: string | null;
};

export type RosterImportReport = {
  importedCodes: string[];
  alreadyEnrolledCodes: string[];
  unknownCodes: string[];
  duplicateCodes: string[];
  capacityExceededCodes: string[];
};

export type AttendanceOptions = { units: LmsUnit[]; students: LmsUser[] };

export type CourseDetail = {
  course: Course;
  students: LmsUser[];
  timetable?: TimetableSlot[];
};

export type AttendanceSession = {
  syncState?: string;
  externalId: string;
  status: string;
  participantCount: number;
  finalized: boolean;
};

export type LmsScheduledSession = {
  syncState?: string;
  id: number;
  externalId: string;
  classId: number | null;
  title: string;
  latitude: number;
  longitude: number;
  radius: number;
  openAt: string;
  closeAt: string;
  buildingId: number;
  periods?: number;
  createdAt: string;
};

export type ScheduleTimetableSessionsResult = {
  created: Array<{
    session: LmsScheduledSession;
    attendance: AttendanceSession;
  }>;
  skippedCount: number;
  building: Building | null;
  room: Room | null;
  sessions: LmsScheduledSession[];
};

export type CallReport = {
  endpoint: string;
  source: 'attendance';
  ok: boolean;
  message?: string;
  at: string;
};

export type AttendanceWarningStatus = 'safe' | 'warning' | 'exam_banned';

export type LmsNotification = {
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
};

export type StudentGradeSummary = {
  code: string;
  fullname: string;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  attendedCount: number;
  attendanceRate: number | null;
  rawAttendanceRate: number | null;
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
  manualAttendanceScore: number | null;
  absentPeriods: number;
  absentRate: number;
  remainingSafePeriods: number;
  warningStatus: AttendanceWarningStatus;
  attendanceScore: number | null;
  midtermScore: number | null;
  finalExamScore: number | null;
  finalScore: number | null;
  letterGrade: string | null;
  note: string | null;
};

export type AttendanceSummary = {
  source: 'attendance';
  pendingSessionCount: number;
  asOf: string | null;
  class: { id: number; code: string; name: string };
  finalizedSessionCount: number;
  totalPeriods: number;
  sessionPeriods: number;
  maxAllowedAbsentPeriods: number;
  weights: { attendance: number; midterm: number; finalExam: number };
  students: StudentGradeSummary[];
};
