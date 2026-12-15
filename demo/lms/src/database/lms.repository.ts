export interface LmsUnit {
  code: string;
  name: string;
  parentCode: string | null;
}

export interface LmsUser {
  code: string;
  fullname: string;
  role: "admin" | "lecturer" | "student";
  unitCode: string;
}
export interface LmsAccount {
  username: string;
  passwordHash: string;
  userCode: string;
}

export interface LmsClass {
  id: number;
  code: string;
  name: string;
  lecturerCode: string;
}
export interface CreateLmsClassInput {
  code: string;
  name: string;
  lecturerCode: string;
  studentCodes: string[];
}
export interface LmsBuilding {
  campus: string;
  radius: number;
  active: number;
  id: number;
  code: string;
  name: string;
  latitude: number;
  longitude: number;
}

export interface CreateLmsSessionInput {
  classId: number | null;
  title: string;
  latitude: number;
  longitude: number;
  radius: number;
  openAt: string;
  closeAt: string;
  buildingId: number;
}

export interface LmsSession extends CreateLmsSessionInput {
  id: number;
  externalId: string;
  createdAt: string;
}

export interface ILmsRepository {
  seed(): void;
  listClasses(): LmsClass[];
  findClass(id: number): LmsClass | null;
  findClassByCode(code: string): LmsClass | null;
  createClassWithEnrollments(input: CreateLmsClassInput): LmsClass;
  listStudentCodes(classId: number): string[];
  listStudents(classId: number): LmsUser[];
  createSession(input: CreateLmsSessionInput): LmsSession;
  listUnits(): LmsUnit[];
  findUnit(code: string): LmsUnit | null;
  createUnit(unit: LmsUnit): void;
  listUsers(): LmsUser[];
  listBuildings(includeInactive?: boolean): LmsBuilding[];
  saveBuilding(input: Omit<LmsBuilding, "id">, id?: number): LmsBuilding;
  findBuilding(id: number): LmsBuilding | null;
  findAccount(username: string): LmsAccount | null;
  findUser(code: string): LmsUser | null;
  createUserWithAccount(user: LmsUser, account: LmsAccount): void;
}
