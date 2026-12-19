import { CourseService } from "../courses/course.service.ts";
import { createDatabase } from "../database/database.ts";
import { StudentService } from "../students/student.service.ts";
import { mapLmsUserToAttendance, validSelection } from "./attendance-grants.ts";
import { RealAttendanceGateway } from "./attendance.gateway.ts";
import { AttendanceIntegration } from "./attendance.integration.ts";

export async function seedDemoPermissions(
  integration: AttendanceIntegration,
  repo: CourseService["repository"],
) {
  const templates = new Map(
    repo.attendanceTemplates().map((t) => [t.name, t.grants]),
  );
  let created = 0;
  for (const user of repo.listUsers()) {
    const name = user.code === "ADMIN" && user.role === "admin"
      ? "Xem báo cáo"
      : /^GV00[1-3]$/.test(user.code) && user.role === "lecturer"
      ? "Giảng viên"
      : /^SV0(0[1-9]|1[0-9]|20)$/.test(user.code) && user.role === "student"
      ? "Sinh viên"
      : null;
    if (!name || await integration.attendance.permissions(user.code)) continue;
    const grants = templates.get(name);
    if (!validSelection(grants) || !grants.length) {
      throw new Error("Mẫu quyền không hợp lệ: " + name);
    }
    if (!created) await integration.syncUnits();
    const result = await integration.attendance.syncUsers([
      mapLmsUserToAttendance(user),
    ]);
    if (result.failed.length) throw new Error(result.failed[0].message);
    if (result.created !== 1) continue;
    if (!await integration.setPermissions(user, grants, true, [])) {
      throw new Error("Quyền đã thay đổi: " + user.code);
    }
    created++;
  }
  return created;
}

if (import.meta.main) {
  const path = Deno.env.get("LMS_DATABASE_PATH") ?? "./lms.sqlite";
  await Deno.stat(path);
  const db = createDatabase(path);
  try {
    const repo = db.repository;
    const integration = new AttendanceIntegration(
      new StudentService(repo),
      new CourseService(repo),
      new RealAttendanceGateway(),
    );
    console.log(
      "Số người dùng demo mới đã cấp quyền:",
      await seedDemoPermissions(integration, repo),
    );
  } finally {
    db.close();
  }
}
