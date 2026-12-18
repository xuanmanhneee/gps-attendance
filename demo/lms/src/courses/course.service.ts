import type {
  CreateLmsSessionInput,
  ILmsRepository,
  LmsAcademicTerm,
  LmsBuilding,
  LmsClass,
  LmsCourse,
  LmsRoom,
  LmsSession,
  LmsTimetableSlot,
  LmsUser,
} from "../database/lms.repository.ts";

export interface EnrichedLmsClass extends LmsClass {
  credits: number | null;
  totalPeriods: number;
  sessionPeriods: number;
  termName: string | null;
  roomCode: string | null;
  roomName: string | null;
  buildingId: number | null;
  buildingName: string | null;
  studentCount: number;
}

export interface EnrichedTimetableSlot extends LmsTimetableSlot {
  classCode: string;
  className: string;
  lecturerCode: string;
  roomCode: string | null;
  roomName: string | null;
  buildingId: number | null;
  buildingName: string | null;
}

export interface TimetableSlotPayload {
  dayOfWeek?: number;
  scheduledDate?: string | null;
  startMinute?: number;
  endMinute?: number;
  periods?: number;
  roomId?: number | null;
}

export class TimetableError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ScheduleTimetableSessionsPayload {
  startDate?: string;
  weeks?: number;
  openTime?: string;
  closeTime?: string;
  radius?: number;
  buildingId?: number | null;
  titlePrefix?: string;
  timezoneOffsetMinutes?: number;
}

export interface PlannedScheduledSession {
  date: string;
  title: string;
  openAt: string;
  closeAt: string;
  building: LmsBuilding;
  room: LmsRoom | null;
  radius: number;
  periods: number;
}

function parseTimeToMinutesStrict(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function formatDateYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function toIsoFromLocalDateAndMinutes(
  ymd: string,
  totalMinutes: number,
  tzOffsetMinutes: number,
): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  // tzOffsetMinutes follows Date.getTimezoneOffset() convention (VN UTC+7 = -420)
  const utcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0) + tzOffsetMinutes * 60_000;
  return new Date(utcMs).toISOString();
}

export class CourseService {
  constructor(readonly repository: ILmsRepository) {}

  list(): LmsClass[] {
    return this.repository.listClasses();
  }

  listEnriched(): EnrichedLmsClass[] {
    const coursesByCode = new Map(
      this.repository.listCourses(true).map((item) => [item.code, item]),
    );
    const termsById = new Map(
      this.repository.listTerms().map((item) => [item.id, item]),
    );
    const roomsById = new Map(
      this.repository.listRooms(true).map((item) => [item.id, item]),
    );
    const buildingsById = new Map(
      this.repository.listBuildings(true).map((item) => [item.id, item]),
    );

    return this.repository.listClasses().map((item) => {
      const subject = item.courseCode
        ? coursesByCode.get(item.courseCode)
        : undefined;
      const term = item.termId ? termsById.get(item.termId) : undefined;
      const room = item.roomId ? roomsById.get(item.roomId) : undefined;
      const building = room ? buildingsById.get(room.buildingId) : undefined;
      const slots = this.repository.listTimetableSlots(item.id);
      const sessionPeriods = slots[0]?.periods ?? 3;
      const totalPeriods = subject?.totalPeriods ??
        ((subject?.credits ?? 3) * 15);
      return {
        ...item,
        credits: subject?.credits ?? null,
        totalPeriods,
        sessionPeriods,
        termName: term?.name ?? null,
        roomCode: room?.code ?? null,
        roomName: room?.name ?? null,
        buildingId: building?.id ?? null,
        buildingName: building?.name ?? null,
        studentCount: this.repository.listStudentCodes(item.id).length,
      };
    });
  }

  find(id: number): LmsClass | null {
    return this.repository.findClass(id);
  }

  findEnriched(id: number): EnrichedLmsClass | null {
    return this.listEnriched().find((item) => item.id === id) ?? null;
  }

  students(id: number): string[] {
    return this.repository.listStudentCodes(id);
  }

  studentDetails(id: number): LmsUser[] {
    return this.repository.listStudents(id);
  }

  createSession(input: CreateLmsSessionInput): LmsSession {
    return this.repository.createSession(input);
  }

  listSessions(classId: number): LmsSession[] {
    return this.repository.listSessionsByClass(classId);
  }

  buildings(): LmsBuilding[] {
    return this.repository.listBuildings();
  }

  building(id: number): LmsBuilding | null {
    return this.repository.findBuilding(id);
  }

  rooms(): LmsRoom[] {
    return this.repository.listRooms();
  }

  room(id: number): LmsRoom | null {
    return this.repository.findRoom(id);
  }

  /**
   * Phòng học không lưu GPS — suy ra tòa nhà chứa phòng để chụp tọa độ GPS gửi sang Attendance.
   */
  resolveBuildingForRoom(roomId: number): LmsBuilding | null {
    const room = this.repository.findRoom(roomId);
    if (!room) return null;
    return this.repository.findBuilding(room.buildingId);
  }

  terms(): LmsAcademicTerm[] {
    return this.repository.listTerms();
  }

  courses(): LmsCourse[] {
    return this.repository.listCourses();
  }

  // --- Timetable ---
  listTimetable(classId?: number): EnrichedTimetableSlot[] {
    const classesById = new Map(
      this.repository.listClasses().map((item) => [item.id, item]),
    );
    const roomsById = new Map(
      this.repository.listRooms(true).map((item) => [item.id, item]),
    );
    const buildingsById = new Map(
      this.repository.listBuildings(true).map((item) => [item.id, item]),
    );
    return this.repository.listTimetableSlots(classId).flatMap((slot) => {
      const cls = classesById.get(slot.classId);
      if (!cls) return [];
      // Kế thừa phòng học mặc định của lớp học phần nếu ca học không ghi đè; tọa độ GPS luôn lấy từ tòa nhà.
      const effectiveRoomId = slot.roomId ?? cls.roomId ?? null;
      const room = effectiveRoomId ? roomsById.get(effectiveRoomId) : undefined;
      const building = room ? buildingsById.get(room.buildingId) : undefined;
      return [{
        ...slot,
        roomId: effectiveRoomId,
        classCode: cls.code,
        className: cls.name,
        lecturerCode: cls.lecturerCode,
        roomCode: room?.code ?? null,
        roomName: room?.name ?? null,
        buildingId: building?.id ?? null,
        buildingName: building?.name ?? null,
      }];
    });
  }

  createTimetableSlot(
    classId: number,
    payload: TimetableSlotPayload,
  ): LmsTimetableSlot {
    const cls = this.repository.findClass(classId);
    if (!cls) {
      throw new TimetableError(
        404,
        "LMS_TIMETABLE_CLASS_NOT_FOUND",
        "Không tìm thấy lớp học phần",
      );
    }
    const scheduledDate = payload.scheduledDate?.trim() || null;
    let dayOfWeek = Number(payload.dayOfWeek);
    if (scheduledDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) {
        throw new TimetableError(
          400,
          "LMS_TIMETABLE_INVALID_INPUT",
          "Ngày học không hợp lệ (YYYY-MM-DD)",
        );
      }
      const parsed = new Date(`${scheduledDate}T00:00:00Z`);
      const jsDay = parsed.getUTCDay();
      dayOfWeek = jsDay === 0 ? 7 : jsDay;
    }
    const startMinute = Number(payload.startMinute);
    const endMinute = Number(payload.endMinute);
    const periods = payload.periods === undefined ? 3 : Number(payload.periods);
    const roomId = payload.roomId === undefined || payload.roomId === null
      ? cls.roomId ?? null
      : Number(payload.roomId);

    if (
      !Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7 ||
      !Number.isInteger(startMinute) || startMinute < 0 ||
      startMinute >= 1440 ||
      !Number.isInteger(endMinute) || endMinute <= startMinute ||
      endMinute > 1440 ||
      !Number.isInteger(periods) || periods < 1 || periods > 10
    ) {
      throw new TimetableError(
        400,
        "LMS_TIMETABLE_INVALID_INPUT",
        "Thứ, khung giờ hoặc số tiết học không hợp lệ",
      );
    }
    if (roomId !== null && !this.repository.findRoom(roomId)) {
      throw new TimetableError(
        400,
        "LMS_TIMETABLE_INVALID_INPUT",
        "Phòng học không tồn tại",
      );
    }
    return this.repository.createTimetableSlot({
      classId,
      dayOfWeek,
      scheduledDate,
      startMinute,
      endMinute,
      periods,
      roomId,
    });
  }

  updateTimetableSlot(
    classId: number,
    slotId: number,
    payload: TimetableSlotPayload,
  ): LmsTimetableSlot {
    const existing = this.repository.findTimetableSlot(slotId);
    if (!existing || existing.classId !== classId) {
      throw new TimetableError(
        404,
        "LMS_TIMETABLE_NOT_FOUND",
        "Không tìm thấy ca học",
      );
    }
    const scheduledDate = payload.scheduledDate !== undefined
      ? (payload.scheduledDate?.trim() || null)
      : existing.scheduledDate;
    let dayOfWeek = payload.dayOfWeek !== undefined
      ? Number(payload.dayOfWeek)
      : existing.dayOfWeek;
    if (scheduledDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) {
        throw new TimetableError(
          400,
          "LMS_TIMETABLE_INVALID_INPUT",
          "Ngày học không hợp lệ (YYYY-MM-DD)",
        );
      }
      const parsed = new Date(`${scheduledDate}T00:00:00Z`);
      const jsDay = parsed.getUTCDay();
      dayOfWeek = jsDay === 0 ? 7 : jsDay;
    }
    const startMinute = payload.startMinute !== undefined
      ? Number(payload.startMinute)
      : existing.startMinute;
    const endMinute = payload.endMinute !== undefined
      ? Number(payload.endMinute)
      : existing.endMinute;
    const periods = payload.periods !== undefined
      ? Number(payload.periods)
      : existing.periods;
    const roomId = payload.roomId !== undefined
      ? (payload.roomId === null ? null : Number(payload.roomId))
      : existing.roomId;

    if (
      !Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7 ||
      !Number.isInteger(startMinute) || startMinute < 0 ||
      startMinute >= 1440 ||
      !Number.isInteger(endMinute) || endMinute <= startMinute ||
      endMinute > 1440 ||
      !Number.isInteger(periods) || periods < 1 || periods > 10
    ) {
      throw new TimetableError(
        400,
        "LMS_TIMETABLE_INVALID_INPUT",
        "Thứ, khung giờ hoặc số tiết học không hợp lệ",
      );
    }
    if (roomId !== null && !this.repository.findRoom(roomId)) {
      throw new TimetableError(
        400,
        "LMS_TIMETABLE_INVALID_INPUT",
        "Phòng học không tồn tại",
      );
    }
    const updated = this.repository.updateTimetableSlot(slotId, {
      dayOfWeek,
      scheduledDate,
      startMinute,
      endMinute,
      periods,
      roomId,
    });
    if (!updated) {
      throw new TimetableError(
        404,
        "LMS_TIMETABLE_NOT_FOUND",
        "Không tìm thấy ca học",
      );
    }
    return updated;
  }

  deleteTimetableSlot(classId: number, slotId: number): void {
    const existing = this.repository.findTimetableSlot(slotId);
    if (!existing || existing.classId !== classId) {
      throw new TimetableError(
        404,
        "LMS_TIMETABLE_NOT_FOUND",
        "Không tìm thấy ca học",
      );
    }
    this.repository.deleteTimetableSlot(slotId);
  }

  /**
   * Tính toán danh sách các buổi điểm danh hẹn giờ cố định từ một ca thời khóa biểu.
   * Phòng học dùng để hiển thị; tọa độ GPS luôn suy ra từ tòa nhà chứa phòng học đó.
   */
  planScheduledSessions(
    classId: number,
    slotId: number,
    payload: ScheduleTimetableSessionsPayload,
  ): PlannedScheduledSession[] {
    const cls = this.repository.findClass(classId);
    if (!cls) {
      throw new TimetableError(
        404,
        "LMS_TIMETABLE_CLASS_NOT_FOUND",
        "Không tìm thấy lớp học phần",
      );
    }
    const slot = this.repository.findTimetableSlot(slotId);
    if (!slot || slot.classId !== classId) {
      throw new TimetableError(
        404,
        "LMS_TIMETABLE_NOT_FOUND",
        "Không tìm thấy ca học",
      );
    }

    const effectiveRoomId = slot.roomId ?? cls.roomId ?? null;
    const room = effectiveRoomId
      ? this.repository.findRoom(effectiveRoomId)
      : null;
    let building: LmsBuilding | null = room
      ? this.repository.findBuilding(room.buildingId)
      : null;
    if (!building && payload.buildingId) {
      building = this.repository.findBuilding(Number(payload.buildingId));
    }
    if (!building) {
      throw new TimetableError(
        400,
        "LMS_TIMETABLE_INVALID_INPUT",
        "Ca học chưa có phòng học/tòa nhà GPS để đặt lịch điểm danh",
      );
    }

    const openMinute = payload.openTime !== undefined
      ? parseTimeToMinutesStrict(payload.openTime)
      : slot.startMinute;
    const closeMinute = payload.closeTime !== undefined
      ? parseTimeToMinutesStrict(payload.closeTime)
      : Math.min(slot.startMinute + 30, slot.endMinute);

    if (
      openMinute === null ||
      closeMinute === null ||
      closeMinute <= openMinute
    ) {
      throw new TimetableError(
        400,
        "LMS_TIMETABLE_INVALID_INPUT",
        "Giờ mở và giờ đóng điểm danh cố định không hợp lệ",
      );
    }

    const radius = payload.radius !== undefined
      ? Number(payload.radius)
      : building.radius;
    if (!Number.isFinite(radius) || radius < 1 || radius > 1000) {
      throw new TimetableError(
        400,
        "LMS_TIMETABLE_INVALID_INPUT",
        "Bán kính GPS phải từ 1 đến 1000 mét",
      );
    }

    const tzOffset = payload.timezoneOffsetMinutes !== undefined &&
        Number.isFinite(Number(payload.timezoneOffsetMinutes))
      ? Number(payload.timezoneOffsetMinutes)
      : -420; // mặc định giờ Việt Nam UTC+7

    const titlePrefix = typeof payload.titlePrefix === "string" &&
        payload.titlePrefix.trim()
      ? payload.titlePrefix.trim().slice(0, 180)
      : `${cls.code} — Điểm danh định kỳ`;

    const dates: string[] = [];
    if (slot.scheduledDate) {
      dates.push(slot.scheduledDate);
    } else {
      const weeks = payload.weeks === undefined ? 5 : Number(payload.weeks);
      if (!Number.isInteger(weeks) || weeks < 1 || weeks > 20) {
        throw new TimetableError(
          400,
          "LMS_TIMETABLE_INVALID_INPUT",
          "Số tuần đặt lịch phải từ 1 đến 20",
        );
      }
      const startYmd = typeof payload.startDate === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(payload.startDate.trim())
        ? payload.startDate.trim()
        : formatDateYmd(new Date(Date.now() - tzOffset * 60_000));
      const startDate = new Date(`${startYmd}T00:00:00Z`);
      const jsDay = startDate.getUTCDay();
      const startIsoDay = jsDay === 0 ? 7 : jsDay; // 1=Mon..7=Sun
      const deltaDays = (slot.dayOfWeek - startIsoDay + 7) % 7;
      for (let i = 0; i < weeks; i++) {
        const current = new Date(
          startDate.getTime() + (deltaDays + i * 7) * 86_400_000,
        );
        dates.push(formatDateYmd(current));
      }
    }

    return dates.map((date) => ({
      date,
      title: `${titlePrefix} (${date})`,
      openAt: toIsoFromLocalDateAndMinutes(date, openMinute, tzOffset),
      closeAt: toIsoFromLocalDateAndMinutes(date, closeMinute, tzOffset),
      building,
      room,
      radius,
      periods: slot.periods,
    }));
  }
}
