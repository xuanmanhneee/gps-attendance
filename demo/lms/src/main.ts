import { createDatabase } from "./database/database.ts";
import { CourseService } from "./courses/course.service.ts";
import { AttendanceIntegration } from "./integration/attendance.integration.ts";
import { RealAttendanceGateway } from "./integration/attendance.gateway.ts";
import { createLmsRouter } from "./http/lms-router.ts";
import { StudentService } from "./students/student.service.ts";
import { AuthService } from "./auth/auth.service.ts";
import { MobileAttendanceIntegration } from "./integration/mobile-attendance.integration.ts";
import { AttendanceSummaryService } from "./attendance-summary/attendance-summary.service.ts";
import { AdminDirectoryService } from "./admin/admin-directory.service.ts";
import { NotificationService } from "./notifications/notification.service.ts";

const database = createDatabase(
  Deno.env.get("LMS_DATABASE_PATH") ?? "./lms.sqlite",
);
const courses = new CourseService(database.repository);
const students = new StudentService(database.repository);
const integration = new AttendanceIntegration(
  students,
  courses,
  new RealAttendanceGateway(),
);
setInterval(
  () => void integration.drain().catch(() => console.error("LMS_SYNC_FAILED")),
  5000,
);
const auth = new AuthService(database.repository);
const mobileAttendance = new MobileAttendanceIntegration();
const attendanceSummaries = new AttendanceSummaryService(
  courses,
  database.repository,
  integration.attendance,
);
const adminDirectory = new AdminDirectoryService(database.repository);
const notifications = new NotificationService(
  database.repository,
  attendanceSummaries,
);

// Tự động quét và phát cảnh báo/cấm thi (App + Email) khi sinh viên vượt ngưỡng số tiết
const warningPollMs = Number(Deno.env.get("LMS_WARNING_POLL_MS") ?? 30_000);
notifications.startAutoMonitor(
  () => courses.list().map((cls) => cls.id),
  Number.isFinite(warningPollMs) ? warningPollMs : 30_000,
);

// Tự động phát thông báo tới app sinh viên khi phiên điểm danh hẹn giờ trước tới giờ mở
const notifiedOpenSessionIds = new Set<string>();
setInterval(() => {
  const now = Date.now();
  for (const cls of courses.listEnriched()) {
    for (const session of courses.listSessions(cls.id)) {
      if (
        session.syncState !== "SYNCED" ||
        database.repository.sync.get("cancel", session.externalId)
      ) continue;
      if (notifiedOpenSessionIds.has(session.externalId)) continue;
      const openMs = Date.parse(session.openAt);
      const closeMs = Date.parse(session.closeAt);
      // Chỉ thông báo cho các phiên mới mở gần đây (trong khung 2 phút quanh openAt) và chưa đóng
      if (
        Number.isFinite(openMs) &&
        Number.isFinite(closeMs) &&
        now >= openMs &&
        now <= openMs + 120_000 &&
        now < closeMs
      ) {
        notifiedOpenSessionIds.add(session.externalId);
        const building = session.buildingId == null
          ? null
          : courses.building(session.buildingId);
        notifications.notifyAttendanceOpened({
          classId: cls.id,
          classCode: cls.code,
          sessionTitle: session.title,
          buildingName: building?.name ?? cls.buildingName ?? "Khuôn viên DLU",
          roomName: cls.roomName,
          openAt: session.openAt,
          closeAt: session.closeAt,
          studentCodes: session.participantCodes ?? courses.students(cls.id),
        });
      }
    }
  }
}, 15_000);

Deno.serve(
  {
    port: Number(Deno.env.get("PORT") ?? 3100),
    onListen: ({ port }) =>
      console.log(`LMS server listening on http://localhost:${port}`),
  },
  createLmsRouter(
    courses,
    integration,
    auth,
    mobileAttendance,
    attendanceSummaries,
    adminDirectory,
    students,
    notifications,
  ),
);
