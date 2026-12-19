import { type Lesson, loadReport } from "../integration/attendance-report.ts";
import type { AttendanceGateway } from "../integration/attendance.gateway.ts";
import type { CourseService } from "../courses/course.service.ts";
import type {
  ILmsRepository,
  LmsClassGrade,
} from "../database/lms.repository.ts";
import { evaluateAbsenceRisk } from "../notifications/notification.service.ts";

export type AttendanceWarningStatus = "safe" | "warning" | "exam_banned";

export const AttendanceSummaryErrorCode = {
  NOT_FOUND: "LMS_ATTENDANCE_SUMMARY_NOT_FOUND",
  INVALID_GRADE: "LMS_GRADE_INVALID_INPUT",
} as const;

export class GradeInputError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface StudentAttendanceSummary {
  code: string;
  fullname: string;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  attendedCount: number;
  attendanceRate: number | null;
  rawAttendanceRate: number | null;
  eligibleSessionCount: number;
  lessons: Lesson[];
  needsVerification: boolean;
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
}

export interface ClassAttendanceSummary {
  source: "attendance";
  asOf: string | null;
  pendingSessionCount: number;
  class: { id: number; code: string; name: string };
  finalizedSessionCount: number;
  totalPeriods: number;
  sessionPeriods: number;
  maxAllowedAbsentPeriods: number;
  weights: { attendance: number; midterm: number; finalExam: number };
  students: StudentAttendanceSummary[];
}

export interface UpsertGradeEntryInput {
  confirmPrevious?: boolean;
  studentCode: string;
  attendanceScore?: number | null;
  midtermScore?: number | null;
  finalExamScore?: number | null;
  note?: string | null;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function computeLetterGrade(score: number | null): string | null {
  if (score === null) return null;
  if (score >= 8.5) return "A";
  if (score >= 8.0) return "B+";
  if (score >= 7.0) return "B";
  if (score >= 6.5) return "C+";
  if (score >= 5.5) return "C";
  if (score >= 5.0) return "D+";
  if (score >= 4.0) return "D";
  return "F";
}

function computeFinalScore(
  attendanceScore: number | null,
  midtermScore: number | null,
  finalExamScore: number | null,
): number | null {
  if (
    attendanceScore === null || midtermScore === null ||
    finalExamScore === null
  ) {
    return null;
  }
  return round1(
    attendanceScore * 0.1 + midtermScore * 0.3 + finalExamScore * 0.6,
  );
}

function parseScore(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === "") return null;
  const num = typeof value === "number" ? value : NaN;
  if (!Number.isFinite(num) || num < 0 || num > 10) {
    throw new GradeInputError(
      400,
      AttendanceSummaryErrorCode.INVALID_GRADE,
      `${label} phải nằm trong khoảng 0 đến 10`,
    );
  }
  return round1(num);
}

export class AttendanceSummaryService {
  constructor(
    private readonly courses: CourseService,
    private readonly repository: ILmsRepository = courses.repository,
    private readonly gateway?: Pick<AttendanceGateway, "analytics">,
  ) {}

  async getByClassId(
    classId: number,
    subject?: string,
  ): Promise<ClassAttendanceSummary | null> {
    const course = this.courses.findEnriched(classId);
    if (!course) return null;

    const classVersion = this.repository.sync.get("class", String(classId))?.id;
    const sessions = this.courses.listSessions(classId);
    const cancelVersions = sessions.map((s) =>
      this.repository.sync.get("cancel", s.externalId)
    );
    if (
      cancelVersions.some((job) => job && job.state !== "SYNCED")
    ) throw new Error("LMS_CANCEL_PENDING");
    if (sessions.length && !this.gateway) {
      throw new Error("LMS_MISSING_GATEWAY");
    }
    const report = await loadReport(
      this.gateway!,
      sessions,
      course.lecturerCode,
      subject,
    );
    if (
      classVersion !== this.repository.sync.get("class", String(classId))?.id ||
      sessions.length !== this.courses.listSessions(classId).length ||
      sessions.some((s, i) =>
        cancelVersions[i]?.id !==
          this.repository.sync.get("cancel", s.externalId)?.id
      )
    ) throw new Error("LMS_REPORT_CHANGED");
    const totalPeriods = course.totalPeriods;
    const sessionPeriods = course.sessionPeriods;
    const maxAllowedAbsentPeriods = Math.floor(totalPeriods * 0.2);

    const savedGrades = new Map<string, LmsClassGrade>(
      this.repository.listClassGrades(classId).map((grade) => [
        grade.studentCode,
        grade,
      ]),
    );

    return {
      source: "attendance",
      asOf: report.asOf,
      pendingSessionCount: report.pending,
      class: { id: course.id, code: course.code, name: course.name },
      finalizedSessionCount: report.finalized,
      totalPeriods,
      sessionPeriods,
      maxAllowedAbsentPeriods,
      weights: { attendance: 0.1, midterm: 0.3, finalExam: 0.6 },
      students: this.courses.studentDetails(classId).map((student) => {
        const lessons = (report.byUser.get(student.code) ?? []).sort((a, b) =>
          b.openAt.localeCompare(a.openAt)
        );
        const final = lessons.filter((l) => l.finalized);
        const presentCount = final.filter((l) => l.status === "present").length;
        const lateCount = final.filter((l) => l.status === "late").length;
        const absent = final.filter((l) => l.status === "absent");
        const absentCount = absent.length;
        const excusedCount = final.filter((l) => l.status === "excused").length;
        const attendedCount = presentCount + lateCount;
        const eligibleSessionCount = final.length - excusedCount;
        const attendanceRate = eligibleSessionCount
          ? round1(100 * attendedCount / eligibleSessionCount)
          : null;
        const absentPeriods = absent.reduce((sum, l) => sum + l.periods, 0);
        const risk = evaluateAbsenceRisk(
          absentPeriods,
          totalPeriods,
          sessionPeriods,
        );
        const defaultAttendanceScore = eligibleSessionCount
          ? round1(10 * attendedCount / eligibleSessionCount)
          : null;
        const saved = savedGrades.get(student.code);
        const needsVerification = !!saved?.needsVerification;
        const manualAttendanceScore = saved?.attendanceScore ?? null;
        const attendanceScore = needsVerification
          ? null
          : manualAttendanceScore ?? defaultAttendanceScore;
        const midtermScore = saved?.midtermScore ?? null;
        const finalExamScore = saved?.finalExamScore ?? null;
        const finalScore = computeFinalScore(
          attendanceScore,
          midtermScore,
          finalExamScore,
        );
        const letterGrade = computeLetterGrade(finalScore);

        return {
          code: student.code,
          fullname: student.fullname,
          presentCount,
          lateCount,
          absentCount,
          excusedCount,
          attendedCount,
          attendanceRate,
          rawAttendanceRate: final.length
            ? round1(100 * attendedCount / final.length)
            : null,
          lessons,
          eligibleSessionCount,
          needsVerification,
          manualAttendanceScore,
          absentPeriods,
          absentRate: risk.absentRate,
          remainingSafePeriods: risk.remainingSafePeriods,
          warningStatus: risk.warningStatus,
          attendanceScore,
          midtermScore,
          finalExamScore,
          finalScore,
          letterGrade,
          note: saved?.note ?? null,
        };
      }),
    };
  }

  async saveGrades(
    classId: number,
    entries: unknown,
  ): Promise<ClassAttendanceSummary> {
    const summary = await this.getByClassId(classId);
    if (!summary) {
      throw new GradeInputError(
        404,
        AttendanceSummaryErrorCode.NOT_FOUND,
        "Không tìm thấy lớp học phần",
      );
    }

    if (!Array.isArray(entries) || entries.length === 0) {
      throw new GradeInputError(
        400,
        AttendanceSummaryErrorCode.INVALID_GRADE,
        "Danh sách điểm cần lưu không hợp lệ",
      );
    }

    const byStudent = new Map(
      summary.students.map((student) => [student.code, student]),
    );
    const now = new Date().toISOString();

    this.repository.sync.transaction(() => {
      for (const raw of entries) {
        const entry = raw as UpsertGradeEntryInput;
        const studentCode = typeof entry?.studentCode === "string"
          ? entry.studentCode.trim()
          : "";
        const current = byStudent.get(studentCode);
        if (!current) {
          throw new GradeInputError(
            400,
            AttendanceSummaryErrorCode.INVALID_GRADE,
            `Sinh viên ${studentCode || "(trống)"} không thuộc lớp học phần`,
          );
        }
        if (current.needsVerification && entry.confirmPrevious !== true) {
          throw new GradeInputError(
            409,
            "LMS_GRADE_REVIEW",
            "Cần xác minh điểm cũ trước khi sửa",
          );
        }
        const attendanceScore = entry.attendanceScore === undefined
          ? current.manualAttendanceScore
          : parseScore(entry.attendanceScore, "Điểm chuyên cần");
        const midtermScore = entry.midtermScore === undefined
          ? current.midtermScore
          : parseScore(entry.midtermScore, "Điểm giữa kỳ");
        const finalExamScore = entry.finalExamScore === undefined
          ? current.finalExamScore
          : parseScore(entry.finalExamScore, "Điểm cuối kỳ");
        const effectiveScore = attendanceScore ??
          (current.eligibleSessionCount
            ? round1(10 * current.attendedCount / current.eligibleSessionCount)
            : null);
        const finalScore = computeFinalScore(
          effectiveScore,
          midtermScore,
          finalExamScore,
        );
        const letterGrade = computeLetterGrade(finalScore);
        const note = entry.note === undefined
          ? current.note
          : (typeof entry.note === "string"
            ? entry.note.trim().slice(0, 250) || null
            : null);

        Object.assign(current, {
          manualAttendanceScore: attendanceScore,
          attendanceScore: effectiveScore,
          midtermScore,
          finalExamScore,
          finalScore,
          letterGrade,
          note,
          needsVerification: false,
        });
        this.repository.upsertClassGrade({
          classId,
          studentCode,
          attendanceScore,
          midtermScore,
          finalExamScore,
          finalScore,
          letterGrade,
          note,
          updatedAt: now,
        });
      }
    });
    return summary;
  }
}
