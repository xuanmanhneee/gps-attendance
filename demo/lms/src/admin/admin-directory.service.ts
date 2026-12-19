import {
  sameGrants,
  validSelection,
} from "../integration/attendance-grants.ts";
import type {
  ILmsRepository,
  LmsAcademicTerm,
  LmsBuilding,
  LmsCampus,
  LmsClass,
  LmsCourse,
  LmsRoom,
  LmsUnit,
  LmsUnitType,
  LmsUser,
  UpdateLmsClassInput,
  UpdateLmsUserInput,
} from "../database/lms.repository.ts";
import { hashPassword, verifyPassword } from "../auth/password.ts";

export const AdminDirectoryErrorCode = {
  FORBIDDEN: "LMS_ADMIN_FORBIDDEN",
  INVALID_INPUT: "LMS_ADMIN_INVALID_INPUT",
  UNIT_NOT_FOUND: "LMS_ADMIN_UNIT_NOT_FOUND",
  NOT_FOUND: "LMS_ADMIN_NOT_FOUND",
  CONFLICT: "LMS_ADMIN_CONFLICT",
  SYNC_FAILED: "LMS_ADMIN_SYNC_FAILED",
} as const;

export class AdminDirectoryError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const VALID_UNIT_TYPES: ReadonlySet<LmsUnitType> = new Set([
  "school",
  "faculty",
  "major",
  "cohort_class",
]);

export interface CreateLmsUnitInput {
  code?: string;
  name?: string;
  parentCode?: string | null;
  unitType?: string;
}

export interface CreateLmsUserInput {
  grants?: unknown;
  roleName?: string;
  code?: string;
  fullname?: string;
  role?: string;
  unitCode?: string;
  username?: string;
  password?: string;
  email?: string | null;
  phone?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  address?: string | null;
  programName?: string | null;
  cohort?: string | null;
  studyMode?: string | null;
}

export interface CreateLmsClassRequest {
  code?: string;
  name?: string;
  lecturerCode?: string;
  studentCodes?: unknown;
  courseCode?: string | null;
  termId?: number | null;
  roomId?: number | null;
  capacity?: number | null;
}

export interface RosterImportReport {
  importedCodes: string[];
  alreadyEnrolledCodes: string[];
  unknownCodes: string[];
  duplicateCodes: string[];
  capacityExceededCodes: string[];
}

function optionalText(
  value: unknown,
  maxLen: number,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

export class AdminDirectoryService {
  constructor(private readonly repository: ILmsRepository) {}

  // --- Campuses, Buildings (duy nhất lưu GPS), Rooms ---
  campuses(): LmsCampus[] {
    return this.repository.listCampuses();
  }

  saveCampus(input: Partial<LmsCampus>): LmsCampus {
    const code = typeof input?.code === "string"
      ? input.code.trim().toUpperCase()
      : "";
    const name = typeof input?.name === "string" ? input.name.trim() : "";
    if (!code || code.length > 50 || !name || name.length > 150) {
      throw this.invalid("Mã hoặc tên cơ sở không hợp lệ");
    }
    const id = input.id;
    const all = this.campuses();
    if (id !== undefined && !all.some((item) => item.id === id)) {
      throw this.notFound("Không tìm thấy cơ sở");
    }
    if (
      all.some((item) => item.code.toUpperCase() === code && item.id !== id)
    ) {
      throw this.conflict("Mã cơ sở đã tồn tại");
    }
    return this.repository.saveCampus({ code, name }, id);
  }

  buildings(): LmsBuilding[] {
    return this.repository.listBuildings(true);
  }

  saveBuilding(input: Partial<LmsBuilding>): LmsBuilding {
    const code = typeof input?.code === "string"
      ? input.code.trim().toUpperCase()
      : "";
    const name = typeof input?.name === "string" ? input.name.trim() : "";
    let campusId = input.campusId ?? null;
    let campus = typeof input?.campus === "string" ? input.campus.trim() : "";
    if (campusId !== null && campusId !== undefined) {
      const foundCampus = this.repository.findCampus(Number(campusId));
      if (!foundCampus) {
        throw this.invalid("Không tìm thấy cơ sở được chọn");
      }
      campusId = foundCampus.id;
      if (!campus) campus = foundCampus.name;
    } else {
      campusId = null;
    }
    if (
      !code || code.length > 100 || !name || name.length > 150 || !campus ||
      campus.length > 150
    ) {
      throw this.invalid("Cơ sở, mã hoặc tên tòa nhà không hợp lệ");
    }
    const { id, latitude, longitude, radius, active } = input;
    if (
      typeof latitude !== "number" || !Number.isFinite(latitude) ||
      Math.abs(latitude) > 90 ||
      typeof longitude !== "number" || !Number.isFinite(longitude) ||
      Math.abs(longitude) > 180 ||
      typeof radius !== "number" || !Number.isInteger(radius) || radius < 1 ||
      radius > 1000 ||
      (active !== 0 && active !== 1)
    ) throw this.invalid("Tọa độ, bán kính hoặc trạng thái không hợp lệ");
    const buildings = this.buildings();
    if (id !== undefined && !buildings.some((item) => item.id === id)) {
      throw this.invalid("Không tìm thấy tòa nhà");
    }
    if (
      buildings.some((item) =>
        item.code.toUpperCase() === code && item.id !== id
      )
    ) {
      throw this.conflict("Mã tòa nhà đã tồn tại");
    }
    return this.repository.saveBuilding({
      campusId,
      code,
      name,
      campus,
      latitude,
      longitude,
      radius,
      active,
    }, id);
  }

  rooms(): LmsRoom[] {
    return this.repository.listRooms(true);
  }

  saveRoom(input: Partial<LmsRoom>): LmsRoom {
    const code = typeof input?.code === "string"
      ? input.code.trim().toUpperCase()
      : "";
    const name = typeof input?.name === "string" ? input.name.trim() : "";
    const buildingId = Number(input?.buildingId);
    const floor = optionalText(input?.floor, 50) ?? null;
    const capacity = input?.capacity === undefined || input?.capacity === null
      ? null
      : Number(input.capacity);
    const active = input?.active === undefined ? 1 : Number(input.active);
    if (
      !code || code.length > 50 || !name || name.length > 150 ||
      !Number.isInteger(buildingId) || buildingId <= 0 ||
      (capacity !== null &&
        (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000)) ||
      (active !== 0 && active !== 1)
    ) {
      throw this.invalid("Thông tin phòng học không hợp lệ");
    }
    if (!this.buildings().some((item) => item.id === buildingId)) {
      throw this.invalid("Tòa nhà của phòng học không tồn tại");
    }
    const id = input.id;
    const all = this.rooms();
    if (id !== undefined && !all.some((item) => item.id === id)) {
      throw this.notFound("Không tìm thấy phòng học");
    }
    if (
      all.some((item) => item.code.toUpperCase() === code && item.id !== id)
    ) {
      throw this.conflict("Mã phòng học đã tồn tại");
    }
    return this.repository.saveRoom({
      code,
      name,
      buildingId,
      floor,
      capacity,
      active,
    }, id);
  }

  // --- Academic Terms & Courses ---
  terms(): LmsAcademicTerm[] {
    return this.repository.listTerms();
  }

  saveTerm(input: Partial<LmsAcademicTerm>): LmsAcademicTerm {
    const code = typeof input?.code === "string"
      ? input.code.trim().toUpperCase()
      : "";
    const name = typeof input?.name === "string" ? input.name.trim() : "";
    const academicYear = typeof input?.academicYear === "string"
      ? input.academicYear.trim()
      : "";
    const semester = Number(input?.semester);
    const startDate = typeof input?.startDate === "string"
      ? input.startDate.trim()
      : "";
    const endDate = typeof input?.endDate === "string"
      ? input.endDate.trim()
      : "";
    if (
      !code || code.length > 50 || !name || name.length > 150 ||
      !academicYear || academicYear.length > 30 ||
      !Number.isInteger(semester) || semester < 1 || semester > 4 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
      ![startDate, endDate].every((date) =>
        Number.isFinite(Date.parse(date)) &&
        new Date(date).toISOString().slice(0, 10) === date
      ) ||
      startDate >= endDate
    ) {
      throw this.invalid("Thông tin học kỳ không hợp lệ");
    }
    const id = input.id;
    const all = this.terms();
    if (id !== undefined && !all.some((item) => item.id === id)) {
      throw this.notFound("Không tìm thấy học kỳ");
    }
    if (
      all.some((item) => item.code.toUpperCase() === code && item.id !== id)
    ) {
      throw this.conflict("Mã học kỳ đã tồn tại");
    }
    const current = all.find((item) => item.id === id);
    if (
      current && this.repository.listClasses().some((c) => c.termId === id) &&
      (current.code !== code || current.startDate !== startDate ||
        current.endDate !== endDate || current.semester !== semester ||
        current.academicYear !== academicYear)
    ) {
      throw this.conflict(
        "Học kỳ đã được dùng trong lớp học phần, chỉ có thể sửa tên",
      );
    }
    return this.repository.saveTerm({
      code,
      name,
      academicYear,
      semester,
      startDate,
      endDate,
    }, id);
  }

  courses(): LmsCourse[] {
    return this.repository.listCourses(true);
  }

  saveCourse(input: Partial<LmsCourse>): LmsCourse {
    const code = typeof input?.code === "string"
      ? input.code.trim().toUpperCase()
      : "";
    const name = typeof input?.name === "string" ? input.name.trim() : "";
    const credits = Number(input?.credits);
    const totalPeriods =
      input?.totalPeriods === undefined || input?.totalPeriods === null
        ? credits * 15
        : Number(input.totalPeriods);
    const unitCode = optionalText(input?.unitCode, 100) ?? null;
    const active = input?.active === undefined ? 1 : Number(input.active);
    if (
      !code || code.length > 30 || !name || name.length > 180 ||
      !Number.isInteger(credits) || credits < 1 || credits > 20 ||
      !Number.isInteger(totalPeriods) || totalPeriods < 1 ||
      totalPeriods > 300 ||
      (active !== 0 && active !== 1)
    ) {
      throw this.invalid(
        "Thông tin môn học, tín chỉ hoặc số tiết không hợp lệ",
      );
    }
    if (unitCode && !this.repository.findUnit(unitCode)) {
      throw new AdminDirectoryError(
        422,
        AdminDirectoryErrorCode.UNIT_NOT_FOUND,
        "Không tìm thấy khoa/ngành phụ trách môn học",
      );
    }
    const id = input.id;
    const all = this.courses();
    if (id !== undefined && !all.some((item) => item.id === id)) {
      throw this.notFound("Không tìm thấy môn học");
    }
    if (
      all.some((item) => item.code.toUpperCase() === code && item.id !== id)
    ) {
      throw this.conflict("Mã môn học đã tồn tại");
    }
    const current = all.find((item) => item.id === id);
    if (
      current &&
      this.repository.listClasses().some((c) =>
        c.courseCode === current.code
      ) &&
      (current.code !== code || current.totalPeriods !== totalPeriods ||
        current.credits !== credits || current.active !== active)
    ) {
      throw this.conflict(
        "Không thể đổi mã, tín chỉ, số tiết hoặc trạng thái môn đang có lớp",
      );
    }
    return this.repository.saveCourse({
      code,
      name,
      credits,
      totalPeriods,
      unitCode,
      active,
    }, id);
  }

  // --- Units (cây đơn vị phân cấp theo level -> Unit ở Attendance) ---
  createUnit(
    input: CreateLmsUnitInput,
    edit = false,
  ): { created: boolean; unit: LmsUnit } {
    if (
      input.parentCode !== undefined && input.parentCode !== null &&
      typeof input.parentCode !== "string"
    ) throw this.invalid("Mã unit cha không hợp lệ");
    const code = typeof input.code === "string" ? input.code.trim() : "";
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const parentCode = input.parentCode?.trim() || null;
    if (
      !code || code.length > 100 || !name ||
      name.length > 150 || parentCode === code
    ) {
      throw this.invalid("Mã và tên unit không hợp lệ");
    }
    const parent = parentCode ? this.repository.findUnit(parentCode) : null;
    if (parentCode && !parent) {
      throw new AdminDirectoryError(
        422,
        AdminDirectoryErrorCode.UNIT_NOT_FOUND,
        "Không tìm thấy unit cha",
      );
    }
    const rawType = input.unitType ?? "cohort_class";
    if (!VALID_UNIT_TYPES.has(rawType as LmsUnitType)) {
      throw this.invalid("Loại đơn vị không hợp lệ");
    }
    const unit: LmsUnit = {
      code,
      name,
      parentCode,
      level: parent ? parent.level + 1 : 0,
      unitType: rawType as LmsUnitType,
    };

    const existing = this.repository.findUnit(unit.code);
    if (edit) {
      if (!existing) throw this.notFound("Không tìm thấy đơn vị");
      const visited = new Set([unit.code]);
      let ancestor = parent;
      while (ancestor) {
        if (visited.has(ancestor.code)) {
          throw this.invalid("Không thể tạo vòng lặp đơn vị");
        }
        visited.add(ancestor.code);
        ancestor = ancestor.parentCode
          ? this.repository.findUnit(ancestor.parentCode)
          : null;
      }
      this.repository.updateUnit(unit);
      return { created: false, unit };
    }
    if (existing) {
      if (
        existing.name === unit.name && existing.parentCode === unit.parentCode
      ) return { created: false, unit: existing };
      throw this.conflict("Mã unit đã tồn tại với dữ liệu khác");
    }
    this.repository.createUnit(unit);
    return { created: true, unit };
  }

  // --- Users (Sinh viên, Giảng viên) ---
  async account(code: string, input: { active?: boolean; password?: string }) {
    const user = this.repository.findUser(code);
    if (!user || user.role === "admin") {
      throw this.notFound("Không tìm thấy tài khoản");
    }
    if (
      (input.active === undefined && input.password === undefined) ||
      (input.active !== undefined && typeof input.active !== "boolean") ||
      (input.password !== undefined &&
        (typeof input.password !== "string" ||
          input.password.trim().length < 8 || input.password.length > 128))
    ) {
      throw this.invalid(
        "Mật khẩu cần 8–128 ký tự hoặc chọn trạng thái tài khoản",
      );
    }
    this.repository.changeAccount(
      code,
      input.active,
      input.password ? await hashPassword(input.password) : undefined,
    );
  }

  roles() {
    return this.repository.listRoles();
  }
  createRole(input: { name?: unknown; grants?: unknown }) {
    const name = typeof input?.name === "string"
      ? input.name.trim().normalize("NFC")
      : "";
    if (
      !name || name.length > 80 || /[\x00-\x1f]/.test(name) ||
      !validSelection(input.grants) || !input.grants.length
    ) {
      throw this.invalid("Cần tên vai trò và ít nhất một quyền hợp lệ");
    }
    const role = { name, grants: input.grants };
    if (!this.repository.createRole(role)) {
      throw this.conflict("Tên vai trò đã tồn tại");
    }
    return role;
  }

  async createUser(
    input: CreateLmsUserInput,
  ): Promise<{ created: boolean; user: LmsUser }> {
    const role = input.role;
    const user: LmsUser = {
      code: typeof input.code === "string" ? input.code.trim() : "",
      fullname: typeof input.fullname === "string" ? input.fullname.trim() : "",
      role: role === "lecturer" ? "lecturer" : "student",
      unitCode: typeof input.unitCode === "string" ? input.unitCode.trim() : "",
      email: optionalText(input.email, 254) ?? null,
      phone: optionalText(input.phone, 30) ?? null,
      dateOfBirth: optionalText(input.dateOfBirth, 10) ?? null,
      gender: optionalText(input.gender, 30) ?? null,
      address: optionalText(input.address, 255) ?? null,
      programName: optionalText(input.programName, 150) ?? null,
      cohort: optionalText(input.cohort, 50) ?? null,
      studyMode: optionalText(input.studyMode, 50) ?? null,
    };
    const username = typeof input.username === "string"
      ? input.username.trim().toLowerCase()
      : "";
    const password = typeof input.password === "string" ? input.password : "";
    if (
      !user.code || user.code.length > 50 || !user.fullname ||
      user.fullname.length > 150 ||
      !["lecturer", "student"].includes(role ?? "") ||
      !user.unitCode || user.unitCode.length > 100 ||
      !/^[a-z0-9._-]{3,100}$/.test(username) || password.length < 8 ||
      password.length > 128
    ) throw this.invalid("Thông tin user hoặc account không hợp lệ");
    if (!this.repository.findUnit(user.unitCode)) {
      throw new AdminDirectoryError(
        422,
        AdminDirectoryErrorCode.UNIT_NOT_FOUND,
        "Không tìm thấy unit của user",
      );
    }

    const template = this.roles().find((r) =>
      r.name === (input.roleName === undefined ? user.role : input.roleName)
    );
    if (!template) throw this.invalid("Vai trò LMS không tồn tại");
    const grants = input.grants === undefined ? template.grants : input.grants;
    if (!validSelection(grants) || [".", ".."].includes(user.code)) {
      throw this.invalid("Quyền Attendance hoặc mã người dùng không hợp lệ");
    }
    const existingUser = this.repository.findUser(user.code);
    const existingAccount = this.repository.findAccount(username);
    if (existingUser || existingAccount) {
      const unchanged = existingUser?.fullname === user.fullname &&
        existingUser.role === user.role &&
        sameGrants(
          grants,
          this.repository.sync.grants(user.code),
        ) &&
        existingUser.unitCode === user.unitCode &&
        existingAccount?.userCode === user.code &&
        await verifyPassword(password, existingAccount.passwordHash);
      if (unchanged) return { created: false, user: existingUser };
      throw this.conflict("User code hoặc username đã tồn tại");
    }

    this.repository.createUserWithAccount(user, {
      username,
      passwordHash: await hashPassword(password),
      userCode: user.code,
    }, grants);
    return { created: true, user };
  }

  updateUser(code: string, input: UpdateLmsUserInput): LmsUser {
    const existing = this.repository.findUser(code);
    if (!existing) throw this.notFound("Không tìm thấy người dùng");
    if (input.fullname !== undefined) {
      const name = input.fullname.trim();
      if (!name || name.length > 150) {
        throw this.invalid("Họ tên không hợp lệ");
      }
      input.fullname = name;
    }
    if (input.unitCode !== undefined) {
      const unitCode = input.unitCode.trim();
      if (!unitCode || !this.repository.findUnit(unitCode)) {
        throw new AdminDirectoryError(
          422,
          AdminDirectoryErrorCode.UNIT_NOT_FOUND,
          "Không tìm thấy đơn vị",
        );
      }
      input.unitCode = unitCode;
    }
    const updated = this.repository.updateUser(code, {
      fullname: input.fullname,
      unitCode: input.unitCode,
      email: optionalText(input.email, 254),
      phone: optionalText(input.phone, 30),
      dateOfBirth: optionalText(input.dateOfBirth, 10),
      gender: optionalText(input.gender, 30),
      address: optionalText(input.address, 255),
      programName: optionalText(input.programName, 150),
      cohort: optionalText(input.cohort, 50),
      studyMode: optionalText(input.studyMode, 50),
    });
    if (!updated) throw this.notFound("Không tìm thấy người dùng");
    return updated;
  }

  // --- Classes (Lớp học phần -> Tag ở Attendance) & Enrollments ---
  createClass(
    input: CreateLmsClassRequest,
  ): { created: boolean; class: LmsClass } {
    const code = typeof input.code === "string" ? input.code.trim() : "";
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const lecturerCode = typeof input.lecturerCode === "string"
      ? input.lecturerCode.trim()
      : "";
    const rawStudentCodes = Array.isArray(input.studentCodes)
      ? input.studentCodes
      : [];
    const courseCode = optionalText(input.courseCode, 30) ?? null;
    const termId = input.termId === undefined || input.termId === null
      ? null
      : Number(input.termId);
    const roomId = input.roomId === undefined || input.roomId === null
      ? null
      : Number(input.roomId);
    const capacity = input.capacity === undefined || input.capacity === null
      ? 60
      : Number(input.capacity);

    if (
      !code || code.length > 100 || !name || name.length > 150 ||
      !lecturerCode || lecturerCode.length > 50 ||
      rawStudentCodes.length === 0 || rawStudentCodes.length > capacity ||
      rawStudentCodes.some((value) => typeof value !== "string") ||
      (termId !== null && (!Number.isInteger(termId) || termId <= 0)) ||
      (roomId !== null && (!Number.isInteger(roomId) || roomId <= 0)) ||
      !Number.isInteger(capacity) || capacity < 1 || capacity > 500
    ) throw this.invalid("Thông tin lớp hoặc danh sách sinh viên không hợp lệ");
    const studentCodes = rawStudentCodes.map((value) => value.trim());
    if (
      studentCodes.some((studentCode) =>
        !studentCode || studentCode.length > 50
      ) ||
      new Set(studentCodes).size !== studentCodes.length
    ) throw this.invalid("Mã sinh viên phải khác rỗng và không trùng");

    if (courseCode && !this.repository.findCourseByCode(courseCode)) {
      throw this.invalid("Môn học không tồn tại");
    }
    if (termId !== null && !this.repository.findTerm(termId)) {
      throw this.invalid("Học kỳ không tồn tại");
    }
    if (roomId !== null && !this.repository.findRoom(roomId)) {
      throw this.invalid("Phòng học không tồn tại");
    }

    const lecturer = this.repository.findUser(lecturerCode);
    if (lecturer?.role !== "lecturer") {
      throw this.invalid("Lecturer phải tồn tại trong LMS");
    }
    const invalidStudent = studentCodes.find((studentCode) =>
      this.repository.findUser(studentCode)?.role !== "student"
    );
    if (invalidStudent) {
      throw this.invalid(`Student ${invalidStudent} không hợp lệ`);
    }

    const existing = this.repository.findClassByCode(code);
    if (existing) {
      const existingStudentCodes = this.repository.listStudentCodes(
        existing.id,
      );
      const normalizedStudentCodes = [...studentCodes].sort();
      if (
        existing.name === name && existing.lecturerCode === lecturerCode &&
        existing.courseCode === courseCode && existing.termId === termId &&
        existing.roomId === roomId && existing.capacity === capacity &&
        existingStudentCodes.length === studentCodes.length &&
        existingStudentCodes.every((value, index) =>
          value === normalizedStudentCodes[index]
        )
      ) return { created: false, class: existing };
      throw this.conflict("Mã lớp đã tồn tại với dữ liệu khác");
    }

    return {
      created: true,
      class: this.repository.createClassWithEnrollments({
        code,
        name,
        lecturerCode,
        studentCodes,
        courseCode,
        termId,
        roomId,
        capacity,
      }),
    };
  }

  updateClass(id: number, input: UpdateLmsClassInput): LmsClass {
    const existing = this.repository.findClass(id);
    if (!existing) throw this.notFound("Không tìm thấy lớp học phần");
    if (
      this.repository.listSessionsByClass(id).length && (
        (input.termId !== undefined && input.termId !== existing.termId) ||
        (input.courseCode !== undefined &&
          input.courseCode !== existing.courseCode)
      )
    ) {
      throw this.conflict(
        "Lớp đã có phiên điểm danh, không thể đổi môn hoặc học kỳ",
      );
    }
    if (input.name !== undefined) {
      const trimmed = input.name.trim();
      if (!trimmed || trimmed.length > 150) {
        throw this.invalid("Tên lớp học phần không hợp lệ");
      }
      input.name = trimmed;
    }
    if (input.lecturerCode !== undefined) {
      const lecturerCode = input.lecturerCode.trim();
      const lecturer = this.repository.findUser(lecturerCode);
      if (lecturer?.role !== "lecturer") {
        throw this.invalid("Giảng viên phân công không hợp lệ");
      }
      input.lecturerCode = lecturerCode;
    }
    if (input.courseCode !== undefined && input.courseCode !== null) {
      if (!this.repository.findCourseByCode(input.courseCode)) {
        throw this.invalid("Môn học không tồn tại");
      }
    }
    if (input.termId !== undefined && input.termId !== null) {
      if (!this.repository.findTerm(input.termId)) {
        throw this.invalid("Học kỳ không tồn tại");
      }
    }
    if (input.roomId !== undefined && input.roomId !== null) {
      if (!this.repository.findRoom(input.roomId)) {
        throw this.invalid("Phòng học không tồn tại");
      }
    }
    if (input.capacity !== undefined && input.capacity !== null) {
      if (
        !Number.isInteger(input.capacity) || input.capacity < 1 ||
        input.capacity > 500
      ) {
        throw this.invalid("Sĩ số tối đa phải từ 1 đến 500");
      }
    }
    if (
      input.capacity != null &&
      this.repository.listStudentCodes(id).length > input.capacity
    ) throw this.invalid("Sĩ số tối đa nhỏ hơn số đang học");
    this.assertOpen(id);
    const updated = this.repository.updateClass(id, input);
    if (!updated) throw this.notFound("Không tìm thấy lớp học phần");
    return updated;
  }

  private assertOpen(id: number) {
    const termId = this.repository.findClass(id)?.termId;
    const term = termId ? this.repository.findTerm(termId) : null;
    if (
      term &&
      Date.parse(term.endDate + "T00:00:00+07:00") + 86400000 <= Date.now()
    ) throw this.conflict("Học kỳ đã kết thúc");
  }
  transfer(from: number, to: number, code: string) {
    this.assertOpen(from);
    this.assertOpen(to);
    const target = this.repository.findClass(to);
    const before = this.repository.listStudentCodes(from),
      after = this.repository.listStudentCodes(to);
    if (
      !target || before.length <= 1 || !before.includes(code) ||
      after.includes(code) || after.length >= (target.capacity ?? 60)
    ) {
      throw this.invalid(
        "Không thể chuyển lớp. Kiểm tra sĩ số và danh sách hai lớp.",
      );
    }
    this.repository.transferStudent(from, to, code);
  }
  replaceRoster(classId: number, rawStudentCodes: unknown): {
    class: LmsClass;
    studentCodes: string[];
  } {
    this.assertOpen(classId);
    const course = this.repository.findClass(classId);
    if (!course) throw this.notFound("Không tìm thấy lớp học phần");
    if (
      !Array.isArray(rawStudentCodes) ||
      rawStudentCodes.some((item) => typeof item !== "string")
    ) {
      throw this.invalid("Danh sách sinh viên không hợp lệ");
    }
    const studentCodes = [
      ...new Set(
        rawStudentCodes.map((item) => item.trim().toUpperCase()).filter(
          Boolean,
        ),
      ),
    ];
    if (studentCodes.length === 0) {
      throw this.invalid("Lớp học phần phải có ít nhất một sinh viên");
    }
    if (course.capacity && studentCodes.length > course.capacity) {
      throw this.invalid(
        `Số sinh viên (${studentCodes.length}) vượt quá sĩ số tối đa (${course.capacity})`,
      );
    }
    const invalidStudent = studentCodes.find((code) =>
      this.repository.findUser(code)?.role !== "student"
    );
    if (invalidStudent) {
      throw this.invalid(`Sinh viên ${invalidStudent} không hợp lệ`);
    }
    this.repository.replaceEnrollments(classId, studentCodes);
    return { class: course, studentCodes };
  }

  importRoster(
    classId: number,
    rawStudentCodes: unknown,
    preview = false,
    replace = false,
  ): {
    class: LmsClass;
    report: RosterImportReport;
  } {
    this.assertOpen(classId);
    const course = this.repository.findClass(classId);
    if (!course) throw this.notFound("Không tìm thấy lớp học phần");
    if (
      !Array.isArray(rawStudentCodes) ||
      rawStudentCodes.some((item) => typeof item !== "string")
    ) {
      throw this.invalid("Danh sách mã sinh viên không hợp lệ");
    }

    const currentCodes = new Set(this.repository.listStudentCodes(classId));
    const requested = new Set(
      rawStudentCodes.map((code) => code.trim().toUpperCase()),
    );
    const retained =
      [...currentCodes].filter((code) => requested.has(code)).length;
    const capacity = course.capacity ?? 60;
    const seen = new Set<string>();
    const report: RosterImportReport = {
      importedCodes: [],
      alreadyEnrolledCodes: [],
      unknownCodes: [],
      duplicateCodes: [],
      capacityExceededCodes: [],
    };

    for (const raw of rawStudentCodes) {
      const code = raw.trim().toUpperCase();
      if (!code) continue;
      if (seen.has(code)) {
        report.duplicateCodes.push(code);
        continue;
      }
      seen.add(code);
      const user = this.repository.findUser(code);
      if (!user || user.role !== "student") {
        report.unknownCodes.push(code);
        continue;
      }
      if (currentCodes.has(code)) {
        report.alreadyEnrolledCodes.push(code);
        continue;
      }
      if (
        (replace ? retained : currentCodes.size) +
            report.importedCodes.length >= capacity
      ) {
        report.capacityExceededCodes.push(code);
        continue;
      }
      report.importedCodes.push(code);
    }

    if (!preview && report.importedCodes.length > 0) {
      this.repository.addEnrollments(classId, report.importedCodes);
    }
    return { class: course, report };
  }

  private invalid(message: string) {
    return new AdminDirectoryError(
      400,
      AdminDirectoryErrorCode.INVALID_INPUT,
      message,
    );
  }

  private notFound(message: string) {
    return new AdminDirectoryError(
      404,
      AdminDirectoryErrorCode.NOT_FOUND,
      message,
    );
  }

  private conflict(message: string) {
    return new AdminDirectoryError(
      409,
      AdminDirectoryErrorCode.CONFLICT,
      message,
    );
  }
}
