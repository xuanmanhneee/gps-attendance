import type {
  AttendanceSummaryService,
  AttendanceWarningStatus,
} from "../attendance-summary/attendance-summary.service.ts";
import type {
  ILmsRepository,
  LmsNotification,
  LmsNotificationType,
} from "../database/lms.repository.ts";
import { createDefaultEmailSender, type EmailSender } from "./email-sender.ts";
import { NotificationHub } from "./notification-hub.ts";

export interface AbsenceRiskEvaluation {
  maxAllowedAbsentPeriods: number;
  absentRate: number;
  remainingSafePeriods: number;
  warningStatus: AttendanceWarningStatus;
}

/**
 * Đánh giá ngưỡng nghỉ học theo tổng số tiết môn học và số tiết mỗi buổi:
 * - Quá 20% tổng số tiết (`absentPeriods > Math.floor(totalPeriods * 0.2)`): `exam_banned` (cấm thi).
 * - Chưa quá 20% nhưng đã nghỉ hết số tiết an toàn (nghỉ thêm 1 buổi sẽ vượt 20%): `warning` (cảnh cáo).
 * - Còn lại: `safe`.
 */
export function evaluateAbsenceRisk(
  absentPeriods: number,
  totalPeriods: number,
  sessionPeriods: number,
): AbsenceRiskEvaluation {
  const safeTotal = Math.max(1, totalPeriods);
  const safeSession = Math.max(1, sessionPeriods);
  const maxAllowedAbsentPeriods = Math.floor(safeTotal * 0.2);
  const absentRate = Math.round((absentPeriods / safeTotal) * 1000) / 10;
  const remainingSafePeriods = Math.max(
    0,
    maxAllowedAbsentPeriods - absentPeriods,
  );

  let warningStatus: AttendanceWarningStatus = "safe";
  if (absentPeriods > maxAllowedAbsentPeriods) {
    warningStatus = "exam_banned";
  } else if (
    absentPeriods > 0 &&
    absentPeriods + safeSession > maxAllowedAbsentPeriods
  ) {
    warningStatus = "warning";
  }

  return {
    maxAllowedAbsentPeriods,
    absentRate,
    remainingSafePeriods,
    warningStatus,
  };
}

export class NotificationService {
  readonly hub: NotificationHub;

  constructor(
    private readonly repository: ILmsRepository,
    private readonly summaries: AttendanceSummaryService,
    private readonly emailSender: EmailSender = createDefaultEmailSender(),
    hub = new NotificationHub(),
  ) {
    this.hub = hub;
  }

  listByClass(classId: number): LmsNotification[] {
    return this.repository.listNotificationsByClass(classId);
  }

  listByStudent(studentCode: string): LmsNotification[] {
    return this.repository.listNotificationsByStudent(studentCode);
  }

  listByStudentAfter(studentCode: string, afterId: number): LmsNotification[] {
    return this.repository
      .listNotificationsByStudent(studentCode)
      .filter((item) => item.id > afterId);
  }

  markRead(id: number, studentCode: string): LmsNotification | null {
    return this.repository.markNotificationRead(id, studentCode);
  }

  async dispatchClassWarnings(
    classId: number,
    options: { forceResend?: boolean } = {},
  ): Promise<
    {
      dispatched: LmsNotification[];
      skippedCount: number;
      notifications: LmsNotification[];
    } | null
  > {
    const summary = await this.summaries.getByClassId(classId);
    if (!summary) return null;

    const dispatched: LmsNotification[] = [];
    let skippedCount = 0;

    for (const student of summary.students) {
      if (
        student.needsVerification || !student.eligibleSessionCount ||
        student.warningStatus === "safe"
      ) continue;

      const type: LmsNotificationType = student.warningStatus === "exam_banned"
        ? "EXAM_BANNED"
        : "ATTENDANCE_WARNING";

      if (
        !options.forceResend &&
        this.repository.findNotificationByStudentClassType(
          student.code,
          classId,
          type,
        )
      ) {
        skippedCount++;
        continue;
      }

      const title = type === "EXAM_BANNED"
        ? `Thông báo cấm thi môn ${summary.class.code}`
        : `Cảnh cáo chuyên cần môn ${summary.class.code}`;

      const message = type === "EXAM_BANNED"
        ? `Sinh viên ${student.fullname} (${student.code}) đã nghỉ ${student.absentPeriods}/${summary.totalPeriods} tiết (${student.absentRate}%), vượt quá giới hạn 20% (${summary.maxAllowedAbsentPeriods} tiết) của lớp ${summary.class.name} và bị cấm thi kết thúc học phần.`
        : `Sinh viên ${student.fullname} (${student.code}) đã nghỉ ${student.absentPeriods}/${summary.totalPeriods} tiết (${student.absentRate}%) lớp ${summary.class.name}. Bạn đã sử dụng hết số tiết nghỉ an toàn (tối đa ${summary.maxAllowedAbsentPeriods} tiết — 20%); nếu nghỉ thêm 1 buổi (${summary.sessionPeriods} tiết) sẽ bị cấm thi.`;

      const profile = this.repository.findUser(student.code);
      const emailTo = profile?.email?.trim() || null;
      const emailStatus = emailTo
        ? await this.emailSender.send({
          to: emailTo,
          subject: `[DLU LMS] ${title}`,
          text: message,
          metadata: {
            studentCode: student.code,
            classId,
            classCode: summary.class.code,
            type,
            absentPeriods: student.absentPeriods,
            totalPeriods: summary.totalPeriods,
            absentRate: student.absentRate,
          },
        })
        : "no_email";

      const created = this.repository.createNotification({
        studentCode: student.code,
        classId,
        type,
        title,
        message,
        absentPeriods: student.absentPeriods,
        totalPeriods: summary.totalPeriods,
        absentRate: student.absentRate,
        emailTo,
        emailStatus,
      });
      this.hub.publish(created);
      dispatched.push(created);
    }

    return {
      dispatched,
      skippedCount,
      notifications: this.repository.listNotificationsByClass(classId),
    };
  }

  /**
   * Phát thông báo real-time tới ứng dụng sinh viên (SSE + Long Polling)
   * khi giảng viên mở phiên điểm danh (lớp học phần, phiên chung, hoặc phiên hẹn giờ đến giờ mở).
   */
  notifyAttendanceOpened(input: {
    classId: number | null;
    classCode?: string | null;
    sessionTitle: string;
    buildingName: string;
    roomName?: string | null;
    openAt: string;
    closeAt: string;
    studentCodes: string[];
  }): LmsNotification[] {
    const fmtTime = (iso: string) => {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return iso;
      return date.toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      });
    };
    const title = input.classCode
      ? `Mở điểm danh ${input.classCode}`
      : `Mở điểm danh: ${input.sessionTitle}`;
    const place = input.roomName
      ? `${input.roomName} (${input.buildingName})`
      : input.buildingName;
    const message =
      `Phiên "${input.sessionTitle}" tại ${place} đang mở điểm danh từ ${
        fmtTime(input.openAt)
      } đến ${fmtTime(input.closeAt)}. Vào mục Điểm danh để check-in GPS.`;

    const createdList: LmsNotification[] = [];
    for (const studentCode of [...new Set(input.studentCodes)]) {
      const previous = input.classId === null
        ? null
        : this.repository.findNotificationByStudentClassType(
          studentCode,
          input.classId,
          "ATTENDANCE_OPENED",
        );
      if (
        previous?.message === message &&
        Date.parse(previous.createdAt) >= Date.parse(input.openAt)
      ) continue;
      const created = this.repository.createNotification({
        studentCode,
        classId: input.classId ?? 0,
        type: "ATTENDANCE_OPENED",
        title,
        message,
        absentPeriods: 0,
        totalPeriods: 0,
        absentRate: 0,
        emailTo: null,
        emailStatus: "no_email",
      });
      this.hub.publish(created);
      createdList.push(created);
    }
    return createdList;
  }

  /**
   * Quét toàn bộ lớp học phần và tự động phát cảnh báo/cấm thi (App + Email)
   * cho sinh viên vượt ngưỡng số tiết vắng mà chưa được thông báo.
   */
  async dispatchAllClasses(classIds: number[]): Promise<number> {
    let totalDispatched = 0;
    for (const classId of classIds) {
      try {
        const res = await this.dispatchClassWarnings(classId, {
          forceResend: false,
        });
        if (res) totalDispatched += res.dispatched.length;
      } catch (error) {
        console.error(
          `[LMS-NOTIFY] Auto-trigger failed for class ${classId}:`,
          error instanceof Error ? error.message : error,
        );
      }
    }
    return totalDispatched;
  }

  /**
   * Chạy bộ giám sát định kỳ trên server LMS để tự động trigger cảnh báo
   * ngay khi có sinh viên chạm ngưỡng cảnh cáo hoặc cấm thi (>20% số tiết).
   */
  startAutoMonitor(
    getClassIds: () => number[],
    intervalMs = 30_000,
  ): () => void {
    const run = async () => {
      const sent = await this.dispatchAllClasses(getClassIds());
      if (sent > 0) {
        console.info(
          `[LMS-NOTIFY][auto-trigger] Đã tự động gửi ${sent} cảnh báo/cấm thi mới.`,
        );
      }
    };
    void run();
    const timer = setInterval(() => void run(), Math.max(5_000, intervalMs));
    return () => clearInterval(timer);
  }
}
