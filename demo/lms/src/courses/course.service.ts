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

export class CourseService {
  constructor(private readonly repository: ILmsRepository) {}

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
      return {
        ...item,
        credits: subject?.credits ?? null,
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
      const room = slot.roomId ? roomsById.get(slot.roomId) : undefined;
      const building = room ? buildingsById.get(room.buildingId) : undefined;
      return [{
        ...slot,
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
    const roomId = payload.roomId === undefined || payload.roomId === null
      ? cls.roomId ?? null
      : Number(payload.roomId);

    if (
      !Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7 ||
      !Number.isInteger(startMinute) || startMinute < 0 || startMinute >= 1440 ||
      !Number.isInteger(endMinute) || endMinute <= startMinute ||
      endMinute > 1440
    ) {
      throw new TimetableError(
        400,
        "LMS_TIMETABLE_INVALID_INPUT",
        "Thứ hoặc khung giờ học không hợp lệ",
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
    const roomId = payload.roomId !== undefined
      ? (payload.roomId === null ? null : Number(payload.roomId))
      : existing.roomId;

    if (
      !Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7 ||
      !Number.isInteger(startMinute) || startMinute < 0 || startMinute >= 1440 ||
      !Number.isInteger(endMinute) || endMinute <= startMinute ||
      endMinute > 1440
    ) {
      throw new TimetableError(
        400,
        "LMS_TIMETABLE_INVALID_INPUT",
        "Thứ hoặc khung giờ học không hợp lệ",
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
}
