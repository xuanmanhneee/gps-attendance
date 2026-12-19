import type { PermissionGrant } from "../integration/attendance-grants.ts";
export interface LmsPermissionRole {
  name: string;
  grants: PermissionGrant[];
}
import type { SyncStore } from "./sync-store.ts";
export type LmsUnitType = "school" | "faculty" | "major" | "cohort_class";

export interface LmsUnit {
  code: string;
  name: string;
  parentCode: string | null;
  level: number;
  unitType: LmsUnitType;
}

export interface LmsUser {
  code: string;
  fullname: string;
  role: "admin" | "lecturer" | "student";
  unitCode: string;
  email?: string | null;
  phone?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  address?: string | null;
  programName?: string | null;
  cohort?: string | null;
  studyMode?: string | null;
}

export interface UpdateLmsUserInput {
  fullname?: string;
  unitCode?: string;
  email?: string | null;
  phone?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  address?: string | null;
  programName?: string | null;
  cohort?: string | null;
  studyMode?: string | null;
}

export interface LmsAccount {
  username: string;
  passwordHash: string;
  userCode: string;
}

export interface LmsCampus {
  id: number;
  code: string;
  name: string;
}

export interface LmsBuilding {
  id: number;
  campusId?: number | null;
  campus: string;
  code: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  active: number;
}

export interface LmsRoom {
  id: number;
  code: string;
  name: string;
  buildingId: number;
  floor: string | null;
  capacity: number | null;
  active: number;
}

export interface LmsAcademicTerm {
  id: number;
  code: string;
  name: string;
  academicYear: string;
  semester: number;
  startDate: string;
  endDate: string;
}

export interface LmsCourse {
  id: number;
  code: string;
  name: string;
  credits: number;
  totalPeriods: number;
  unitCode: string | null;
  active: number;
}

export interface LmsClass {
  id: number;
  code: string;
  name: string;
  lecturerCode: string;
  courseCode?: string | null;
  termId?: number | null;
  roomId?: number | null;
  capacity?: number | null;
}

export interface CreateLmsClassInput {
  code: string;
  name: string;
  lecturerCode: string;
  studentCodes: string[];
  courseCode?: string | null;
  termId?: number | null;
  roomId?: number | null;
  capacity?: number | null;
}

export interface UpdateLmsClassInput {
  name?: string;
  lecturerCode?: string;
  courseCode?: string | null;
  termId?: number | null;
  roomId?: number | null;
  capacity?: number | null;
}

export interface LmsTimetableSlot {
  id: number;
  classId: number;
  dayOfWeek: number;
  scheduledDate: string | null;
  startMinute: number;
  endMinute: number;
  periods: number;
  roomId: number | null;
}

export interface SaveLmsTimetableSlotInput {
  classId: number;
  dayOfWeek: number;
  scheduledDate: string | null;
  startMinute: number;
  endMinute: number;
  periods: number;
  roomId: number | null;
}

export type LmsNotificationType =
  | "ATTENDANCE_WARNING"
  | "EXAM_BANNED"
  | "ATTENDANCE_OPENED";
export type LmsEmailDeliveryStatus =
  | "sent"
  | "simulated"
  | "failed"
  | "no_email";

export interface LmsNotification {
  id: number;
  studentCode: string;
  classId: number;
  type: LmsNotificationType;
  title: string;
  message: string;
  absentPeriods: number;
  totalPeriods: number;
  absentRate: number;
  emailTo: string | null;
  emailStatus: LmsEmailDeliveryStatus;
  readAt: string | null;
  createdAt: string;
}

export interface CreateLmsNotificationInput {
  studentCode: string;
  classId: number;
  type: LmsNotificationType;
  title: string;
  message: string;
  absentPeriods: number;
  totalPeriods: number;
  absentRate: number;
  emailTo: string | null;
  emailStatus: LmsEmailDeliveryStatus;
}

export interface LmsClassGrade {
  needsVerification?: number;
  classId: number;
  studentCode: string;
  attendanceScore: number | null;
  midtermScore: number | null;
  finalExamScore: number | null;
  finalScore: number | null;
  letterGrade: string | null;
  note: string | null;
  updatedAt: string;
}

export interface CreateLmsSessionInput {
  organizerCode?: string;
  participantCodes?: string[];
  classId: number | null;
  title: string;
  latitude: number;
  longitude: number;
  radius: number;
  openAt: string;
  closeAt: string;
  buildingId: number;
  periods?: number;
}

export interface LmsSession extends CreateLmsSessionInput {
  syncState?: "PENDING" | "SYNCED" | "FAILED";
  id: number;
  externalId: string;
  createdAt: string;
}

export interface ILmsRepository {
  readonly sync: SyncStore;
  accountState(code: string): boolean;
  changeAccount(code: string, active?: boolean, passwordHash?: string): void;
  sessionOwner(
    externalId: string,
  ): { classId: number | null; organizerCode: string | null } | undefined;
  transferStudent(from: number, to: number, code: string): void;
  updateUnit(unit: LmsUnit): void;
  seed(): void;
  listRoles(): LmsPermissionRole[];
  createRole(role: LmsPermissionRole): boolean;

  // Units (khoa, ngành, lớp hành chính -> ánh xạ thành Unit ở Attendance)
  listUnits(): LmsUnit[];
  findUnit(code: string): LmsUnit | null;
  createUnit(unit: LmsUnit): void;

  // Users & Accounts (sinh viên, giảng viên)
  listUsers(): LmsUser[];
  findUser(code: string): LmsUser | null;
  findAccount(username: string): LmsAccount | null;
  createUserWithAccount(
    user: LmsUser,
    account: LmsAccount,
    grants?: unknown[],
  ): void;
  updateUser(code: string, input: UpdateLmsUserInput): LmsUser | null;

  // Facilities: Campus, Building (duy nhất lưu GPS), Room (không lưu GPS)
  listCampuses(): LmsCampus[];
  findCampus(id: number): LmsCampus | null;
  findCampusByCode(code: string): LmsCampus | null;
  saveCampus(input: Omit<LmsCampus, "id">, id?: number): LmsCampus;
  listBuildings(includeInactive?: boolean): LmsBuilding[];
  saveBuilding(input: Omit<LmsBuilding, "id">, id?: number): LmsBuilding;
  findBuilding(id: number): LmsBuilding | null;
  listRooms(includeInactive?: boolean): LmsRoom[];
  findRoom(id: number): LmsRoom | null;
  findRoomByCode(code: string): LmsRoom | null;
  saveRoom(input: Omit<LmsRoom, "id">, id?: number): LmsRoom;

  // Academic Terms & Courses (học kỳ, môn học, tín chỉ)
  listTerms(): LmsAcademicTerm[];
  findTerm(id: number): LmsAcademicTerm | null;
  findTermByCode(code: string): LmsAcademicTerm | null;
  saveTerm(input: Omit<LmsAcademicTerm, "id">, id?: number): LmsAcademicTerm;
  listCourses(includeInactive?: boolean): LmsCourse[];
  findCourseByCode(code: string): LmsCourse | null;
  saveCourse(input: Omit<LmsCourse, "id">, id?: number): LmsCourse;

  // Course Sections (lớp học phần -> ánh xạ thành Tag ở Attendance) & Enrollments (đăng ký học phần)
  listClasses(): LmsClass[];
  findClass(id: number): LmsClass | null;
  findClassByCode(code: string): LmsClass | null;
  createClassWithEnrollments(input: CreateLmsClassInput): LmsClass;
  updateClass(id: number, input: UpdateLmsClassInput): LmsClass | null;
  listStudentCodes(classId: number): string[];
  listStudents(classId: number): LmsUser[];
  replaceEnrollments(classId: number, studentCodes: string[]): void;
  addEnrollments(classId: number, studentCodes: string[]): void;
  removeEnrollment(classId: number, studentCode: string): void;

  // Timetable (thời khóa biểu, lịch học)
  listTimetableSlots(classId?: number): LmsTimetableSlot[];
  findTimetableSlot(id: number): LmsTimetableSlot | null;
  createTimetableSlot(input: SaveLmsTimetableSlotInput): LmsTimetableSlot;
  updateTimetableSlot(
    id: number,
    input: Partial<Omit<SaveLmsTimetableSlotInput, "classId">>,
  ): LmsTimetableSlot | null;
  deleteTimetableSlot(id: number): boolean;

  // Grades (điểm chuyên cần, điểm tổng kết)
  listClassGrades(classId: number): LmsClassGrade[];
  upsertClassGrade(grade: LmsClassGrade): LmsClassGrade;

  // Notifications (cảnh cáo chuyên cần & cấm thi qua App + Email)
  listNotificationsByClass(classId: number): LmsNotification[];
  listNotificationsByStudent(studentCode: string): LmsNotification[];
  findNotificationByStudentClassType(
    studentCode: string,
    classId: number,
    type: LmsNotificationType,
  ): LmsNotification | null;
  createNotification(input: CreateLmsNotificationInput): LmsNotification;
  markNotificationRead(id: number, studentCode: string): LmsNotification | null;

  // Attendance sessions
  createSession(input: CreateLmsSessionInput): LmsSession;
  listSessionsByClass(classId: number): LmsSession[];
}
