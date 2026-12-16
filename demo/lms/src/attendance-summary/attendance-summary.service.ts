import type { CourseService } from "../courses/course.service.ts";
import type { ILmsRepository, LmsClassGrade } from "../database/lms.repository.ts";
import { evaluateAbsenceRisk } from "../notifications/notification.service.ts";

export type AttendanceWarningStatus = "safe" | "warning" | "exam_banned";

const MOCK_FINALIZED_SESSION_COUNT = 12;

// shortcut: generated summaries are UI fixtures, replace them with finalized Attendance records when wiring real reports.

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
  attendanceRate: number;
  absentPeriods: number;
  absentRate: number;
  remainingSafePeriods: number;
  warningStatus: AttendanceWarningStatus;
  attendanceScore: number;
  midtermScore: number | null;
  finalExamScore: number | null;
  finalScore: number | null;
  letterGrade: string | null;
  note: string | null;
}

export interface ClassAttendanceSummary {
  source: "mock";
  class: { id: number; code: string; name: string };
  finalizedSessionCount: number;
  totalPeriods: number;
  sessionPeriods: number;
  maxAllowedAbsentPeriods: number;
  weights: { attendance: number; midterm: number; finalExam: number };
  students: StudentAttendanceSummary[];
}

export interface UpsertGradeEntryInput {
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
  const num = Number(value);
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
    private readonly repository?: ILmsRepository,
  ) {}

  getByClassId(classId: number): ClassAttendanceSummary | null {
    const course = this.courses.findEnriched(classId);
    if (!course) return null;

    const totalPeriods = course.totalPeriods;
    const sessionPeriods = course.sessionPeriods;
    const maxAllowedAbsentPeriods = Math.floor(totalPeriods * 0.2);

    const savedGrades = new Map<string, LmsClassGrade>(
      (this.repository?.listClassGrades(classId) ?? []).map((grade) => [
        grade.studentCode,
        grade,
      ]),
    );

    return {
      source: "mock",
      class: { id: course.id, code: course.code, name: course.name },
      finalizedSessionCount: MOCK_FINALIZED_SESSION_COUNT,
      totalPeriods,
      sessionPeriods,
      maxAllowedAbsentPeriods,
      weights: { attendance: 0.1, midterm: 0.3, finalExam: 0.6 },
      students: this.courses.studentDetails(classId).map((student, index) => {
        const lateCount = index % 3;
        const absentCount = index % 5;
        const excusedCount = index % 2;
        const presentCount = Math.max(
          0,
          MOCK_FINALIZED_SESSION_COUNT - lateCount - absentCount - excusedCount,
        );
        const attendedCount = presentCount + lateCount;
        const attendanceRate = Math.round(
          attendedCount / MOCK_FINALIZED_SESSION_COUNT * 1000,
        ) / 10;
        const absentPeriods = absentCount * sessionPeriods;
        const risk = evaluateAbsenceRisk(
          absentPeriods,
          totalPeriods,
          sessionPeriods,
        );
        const defaultAttendanceScore = round1(attendanceRate / 10);
        const saved = savedGrades.get(student.code);
        const attendanceScore = saved?.attendanceScore ??
          defaultAttendanceScore;
        const midtermScore = saved?.midtermScore ?? null;
        const finalExamScore = saved?.finalExamScore ?? null;
        const finalScore = saved?.finalScore ??
          computeFinalScore(attendanceScore, midtermScore, finalExamScore);
        const letterGrade = saved?.letterGrade ??
          computeLetterGrade(finalScore);

        return {
          code: student.code,
          fullname: student.fullname,
          presentCount,
          lateCount,
          absentCount,
          excusedCount,
          attendedCount,
          attendanceRate,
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

  saveGrades(
    classId: number,
    entries: unknown,
  ): ClassAttendanceSummary {
    const summary = this.getByClassId(classId);
    if (!summary) {
      throw new GradeInputError(
        404,
        AttendanceSummaryErrorCode.NOT_FOUND,
        "Không tìm thấy lớp học phần",
      );
    }
    if (!this.repository) {
      throw new GradeInputError(
        500,
        AttendanceSummaryErrorCode.INVALID_GRADE,
        "Repository điểm chưa được khởi tạo",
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
      const attendanceScore = entry.attendanceScore === undefined
        ? current.attendanceScore
        : (parseScore(entry.attendanceScore, "Điểm chuyên cần") ??
          round1(current.attendanceRate / 10));
      const midtermScore = entry.midtermScore === undefined
        ? current.midtermScore
        : parseScore(entry.midtermScore, "Điểm giữa kỳ");
      const finalExamScore = entry.finalExamScore === undefined
        ? current.finalExamScore
        : parseScore(entry.finalExamScore, "Điểm cuối kỳ");
      const finalScore = computeFinalScore(
        attendanceScore,
        midtermScore,
        finalExamScore,
      );
      const letterGrade = computeLetterGrade(finalScore);
      const note = entry.note === undefined
        ? current.note
        : (typeof entry.note === "string" ? entry.note.trim().slice(0, 250) || null : null);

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

    return this.getByClassId(classId)!;
  }
}
