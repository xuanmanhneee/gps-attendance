import {
  validGrants,
  validSelection,
} from "../integration/attendance-grants.ts";
import type { StudentService } from "../students/student.service.ts";
import {
  type CourseService,
  type ScheduleTimetableSessionsPayload,
  TimetableError,
  type TimetableSlotPayload,
} from "../courses/course.service.ts";
import type { AttendanceIntegration } from "../integration/attendance.integration.ts";
import type { AuthService } from "../auth/auth.service.ts";
import type { MobileAttendanceIntegration } from "../integration/mobile-attendance.integration.ts";
import {
  AttendanceSummaryErrorCode,
  type AttendanceSummaryService,
  GradeInputError,
} from "../attendance-summary/attendance-summary.service.ts";
import {
  AdminDirectoryError,
  AdminDirectoryErrorCode,
  type AdminDirectoryService,
  type CreateLmsClassRequest,
  type CreateLmsUnitInput,
  type CreateLmsUserInput,
} from "../admin/admin-directory.service.ts";
import type {
  UpdateLmsClassInput,
  UpdateLmsUserInput,
} from "../database/lms.repository.ts";
import type { NotificationService } from "../notifications/notification.service.ts";

const LmsSessionErrorCode = {
  FORBIDDEN: "LMS_SESSION_FORBIDDEN",
  INVALID_INPUT: "LMS_SESSION_INVALID_INPUT",
} as const;

interface SessionRequestInput {
  title: string;
  buildingId: number;
  radius: number;
  openAt: string;
  closeAt: string;
  periods: number;
}

class LmsSessionRequestError extends Error {}

function parseSessionInput(
  value: unknown,
  courses: CourseService,
): SessionRequestInput {
  const input = value as Record<string, unknown>;
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  let buildingId = Number(input?.buildingId);
  if ((!Number.isInteger(buildingId) || buildingId <= 0) && input?.roomId) {
    const resolved = courses.resolveBuildingForRoom(Number(input.roomId));
    if (resolved) buildingId = resolved.id;
  }
  const radius = Number(input?.radius);
  const openAt = typeof input?.openAt === "string" ? input.openAt : "";
  const closeAt = typeof input?.closeAt === "string" ? input.closeAt : "";
  const periods = input?.periods === undefined ? 3 : Number(input.periods);
  if (
    !title || title.length > 255 || !Number.isInteger(buildingId) ||
    buildingId <= 0 ||
    !Number.isFinite(radius) || radius < 1 || radius > 1000 ||
    !Number.isInteger(periods) || periods < 1 || periods > 10 ||
    !Number.isFinite(Date.parse(openAt)) ||
    !Number.isFinite(Date.parse(closeAt)) ||
    Date.parse(openAt) >= Date.parse(closeAt)
  ) {
    throw new LmsSessionRequestError("Thông tin phiên điểm danh không hợp lệ");
  }
  return { title, buildingId, radius, openAt, closeAt, periods };
}

function parseCodes(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new LmsSessionRequestError(`${field} không hợp lệ`);
  }
  return [...new Set(value.map((item) => item.trim()).filter(Boolean))];
}

export function createLmsRouter(
  courses: CourseService,
  integration: AttendanceIntegration,
  auth: AuthService,
  mobileAttendance: MobileAttendanceIntegration,
  attendanceSummaries: AttendanceSummaryService,
  adminDirectory: AdminDirectoryService,
  students: StudentService,
  notifications?: NotificationService,
) {
  const repo = courses.repository;
  const json = (data: unknown, status = 200) =>
    Response.json(
      status >= 400 && data && typeof data === "object" && !("success" in data)
        ? { success: false, code: "LMS_REQUEST_" + status, ...data }
        : data,
      {
        status,
        headers: { "access-control-allow-origin": "*" },
      },
    );
  return async function router(request: Request): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
          "access-control-allow-headers": "content-type, authorization",
        },
      });
    }
    const url = new URL(request.url);
    try {
      if (
        request.method === "POST" && url.pathname === "/v0/user/auth/login"
      ) {
        const body = await request.json() as {
          username?: string;
          password?: string;
        };
        const session = await auth.loginStudent(
          body.username ?? "",
          body.password ?? "",
        );
        return session ? json({ success: true, data: session }) : json({
          success: false,
          code: "LMS_INVALID_CREDENTIALS",
          message: "Tên đăng nhập hoặc mật khẩu không đúng",
        }, 401);
      }
      if (
        request.method === "POST" && url.pathname === "/v0/user/auth/refresh"
      ) {
        const body = await request.json() as { refreshToken?: string };
        const session = auth.refreshStudent(body.refreshToken ?? "");
        return session ? json({ success: true, data: session }) : json({
          success: false,
          code: "LMS_INVALID_TOKEN",
          message: "Refresh token không hợp lệ",
        }, 401);
      }
      if (
        request.method === "POST" && url.pathname === "/v0/user/auth/logout"
      ) {
        auth.logoutStudent(request);
        return json({ success: true, data: null });
      }

      const mobileUser = auth.authenticateStudent(request);
      const mobileNotificationReadPath = url.pathname.match(
        /^\/v0\/lms\/notifications\/(\d+)\/read$/,
      );
      if (
        url.pathname === "/v0/timetable/me" ||
        url.pathname === "/v0/lms/grades/me" ||
        url.pathname === "/v0/lms/profile/me" ||
        url.pathname === "/v0/lms/notifications/me" ||
        url.pathname === "/v0/lms/notifications/poll" ||
        url.pathname === "/v0/lms/notifications/stream" ||
        Boolean(mobileNotificationReadPath)
      ) {
        if (!mobileUser) {
          return json({
            success: false,
            code: "LMS_UNAUTHORIZED",
            message: "Bạn cần đăng nhập",
          }, 401);
        }
        if (
          request.method === "GET" &&
          url.pathname === "/v0/lms/notifications/me"
        ) {
          return json({
            success: true,
            data: notifications?.listByStudent(mobileUser.code) ?? [],
          });
        }
        // Long Polling cho React Native / Expo: trả ngay nếu có thông báo mới, hoặc giữ kết nối tối đa 25s
        if (
          request.method === "GET" &&
          url.pathname === "/v0/lms/notifications/poll"
        ) {
          const afterId = Math.max(
            0,
            Number(url.searchParams.get("afterId") ?? 0) || 0,
          );
          const requestedTimeout = Number(
            url.searchParams.get("timeout") ?? 25_000,
          );
          const timeoutMs = Math.min(
            30_000,
            Math.max(
              500,
              Number.isFinite(requestedTimeout) ? requestedTimeout : 25_000,
            ),
          );
          const existing = notifications?.listByStudentAfter(
            mobileUser.code,
            afterId,
          ) ?? [];
          if (existing.length > 0) {
            const latestId = Math.max(afterId, ...existing.map((i) => i.id));
            return json({
              success: true,
              data: { items: existing, latestId },
            });
          }
          const incoming = notifications
            ? await notifications.hub.waitForNew(
              mobileUser.code,
              timeoutMs,
              request.signal,
            )
            : [];
          const fresh = incoming.filter((item) => item.id > afterId);
          const latestId = fresh.length > 0
            ? Math.max(afterId, ...fresh.map((i) => i.id))
            : afterId;
          return json({
            success: true,
            data: { items: fresh, latestId },
          });
        }
        // SSE stream cho client hỗ trợ Server-Sent Events
        if (
          request.method === "GET" &&
          url.pathname === "/v0/lms/notifications/stream"
        ) {
          const encoder = new TextEncoder();
          let cleanup = () => {};
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              const sendEvent = (event: string, data: unknown) => {
                controller.enqueue(
                  encoder.encode(
                    `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
                  ),
                );
              };
              sendEvent("connected", {
                studentCode: mobileUser.code,
                at: new Date().toISOString(),
              });
              const unsub = notifications?.hub.subscribe(
                mobileUser.code,
                (item) => sendEvent("notification", item),
              ) ?? (() => {});
              const heartbeat = setInterval(() => {
                try {
                  controller.enqueue(encoder.encode(": keepalive\n\n"));
                } catch {
                  // stream closed
                }
              }, 20_000);
              cleanup = () => {
                clearInterval(heartbeat);
                unsub();
              };
              request.signal.addEventListener("abort", () => {
                cleanup();
                try {
                  controller.close();
                } catch {
                  // already closed
                }
              }, { once: true });
            },
            cancel() {
              cleanup();
            },
          });
          return new Response(stream, {
            headers: {
              "content-type": "text/event-stream; charset=utf-8",
              "cache-control": "no-cache, no-transform",
              "connection": "keep-alive",
              "access-control-allow-origin": "*",
            },
          });
        }
        if (request.method === "PATCH" && mobileNotificationReadPath) {
          const updated = notifications?.markRead(
            Number(mobileNotificationReadPath[1]),
            mobileUser.code,
          );
          return updated ? json({ success: true, data: updated }) : json({
            success: false,
            code: "LMS_NOTIFICATION_NOT_FOUND",
            message: "Không tìm thấy thông báo",
          }, 404);
        }
        if (request.method === "GET" && url.pathname === "/v0/timetable/me") {
          const enrolledClassIds = new Set(
            courses.list()
              .filter((cls) =>
                courses.students(cls.id).includes(mobileUser.code)
              )
              .map((cls) => cls.id),
          );
          return json({
            success: true,
            data: courses.listTimetable().filter((slot) =>
              enrolledClassIds.has(slot.classId)
            ),
          });
        }
        if (request.method === "GET" && url.pathname === "/v0/lms/grades/me") {
          const enrolled = courses.listEnriched().filter((cls) =>
            courses.students(cls.id).includes(mobileUser.code)
          );
          const data = (await Promise.all(enrolled.map(async (cls) => {
            const summary = await attendanceSummaries.getByClassId(cls.id);
            const row = summary?.students.find((s) =>
              s.code === mobileUser.code
            );
            if (!summary || !row) return [];
            return [{
              classId: cls.id,
              classCode: cls.code,
              className: cls.name,
              credits: cls.credits,
              termName: cls.termName,
              lecturerCode: cls.lecturerCode,
              roomName: cls.roomName,
              lessons: row.lessons,
              eligibleSessionCount: row.eligibleSessionCount,
              needsVerification: row.needsVerification,
              asOf: summary.asOf,
              finalizedSessionCount: summary.finalizedSessionCount,
              totalPeriods: summary.totalPeriods,
              sessionPeriods: summary.sessionPeriods,
              maxAllowedAbsentPeriods: summary.maxAllowedAbsentPeriods,
              presentCount: row.presentCount,
              lateCount: row.lateCount,
              absentCount: row.absentCount,
              excusedCount: row.excusedCount,
              attendanceRate: row.attendanceRate,
              absentPeriods: row.absentPeriods,
              absentRate: row.absentRate,
              remainingSafePeriods: row.remainingSafePeriods,
              warningStatus: row.warningStatus,
              attendanceScore: row.attendanceScore,
              midtermScore: row.midtermScore,
              finalExamScore: row.finalExamScore,
              finalScore: row.finalScore,
              letterGrade: row.letterGrade,
            }];
          }))).flat();
          return json({ success: true, data });
        }
        if (url.pathname === "/v0/lms/profile/me") {
          if (request.method === "GET") {
            const profile = students.userProfiles().find((u) =>
              u.code === mobileUser.code
            );
            return profile ? json({ success: true, data: profile }) : json({
              success: false,
              code: AdminDirectoryErrorCode.NOT_FOUND,
              message: "Không tìm thấy hồ sơ sinh viên",
            }, 404);
          }
          if (request.method === "PATCH") {
            const body = await request.json() as UpdateLmsUserInput;
            const updated = adminDirectory.updateUser(mobileUser.code, {
              fullname: body.fullname,
              email: body.email,
              phone: body.phone,
              dateOfBirth: body.dateOfBirth,
              gender: body.gender,
              address: body.address,
              programName: body.programName,
              cohort: body.cohort,
              studyMode: body.studyMode,
            });
            await integration.drain();
            return json({ success: true, data: updated });
          }
        }
      }

      const mobileResponse = await mobileAttendance.proxy(
        request,
        mobileUser?.code ?? null,
      );
      if (mobileResponse) return mobileResponse;

      if (request.method === "POST" && url.pathname === "/api/auth/login") {
        const body = await request.json() as {
          username?: string;
          password?: string;
        };
        const session = await auth.login(
          body.username ?? "",
          body.password ?? "",
        );
        return session
          ? json(session)
          : json({ message: "Tên đăng nhập hoặc mật khẩu không đúng" }, 401);
      }
      const user = auth.authenticate(request);
      if (!user) return json({ message: "Bạn cần đăng nhập" }, 401);
      if (url.pathname.startsWith("/api/admin/") && user.role !== "admin") {
        return json({
          success: false,
          code: AdminDirectoryErrorCode.FORBIDDEN,
          message: "Chỉ admin LMS được phép thực hiện thao tác này",
        }, 403);
      }

      if (
        request.method === "GET" &&
        url.pathname === "/api/admin/attendance-templates"
      ) {
        return json({ success: true, data: repo.attendanceTemplates() });
      }
      if (url.pathname === "/api/admin/attendance-permissions") {
        if (request.method === "GET") {
          return json({ success: true, data: await integration.permissions() });
        }
        if (request.method === "PUT") {
          const input = await request.json();
          if (
            typeof input?.code !== "string" ||
            Object.keys(input).some((key) =>
              !["code", "grants", "expected"].includes(key)
            ) ||
            !validSelection(input.grants) ||
            (input.expected !== undefined && !validGrants(input.expected))
          ) {
            throw new AdminDirectoryError(
              400,
              AdminDirectoryErrorCode.INVALID_INPUT,
              "Quyền điểm danh không hợp lệ",
            );
          }
          const target = repo.findUser(input.code);
          if (!target) {
            throw new AdminDirectoryError(
              404,
              AdminDirectoryErrorCode.NOT_FOUND,
              "Không tìm thấy người dùng",
            );
          }
          const saved = await integration.setPermissions(
            target,
            input.grants,
            false,
            input.expected,
          );
          if (!saved) {
            throw new AdminDirectoryError(
              409,
              AdminDirectoryErrorCode.CONFLICT,
              "Quyền đã thay đổi. Hãy tải lại trước khi lưu.",
            );
          }
          return json({ success: true, data: saved });
        }
      }

      // --- Admin: Campuses, Buildings (GPS), Rooms ---
      if (url.pathname === "/api/admin/campuses") {
        if (request.method === "GET") {
          return json({ success: true, data: adminDirectory.campuses() });
        }
        if (request.method === "POST") {
          const input = await request.json();
          const data = adminDirectory.saveCampus(input);
          return json(
            { success: true, data },
            input.id === undefined ? 201 : 200,
          );
        }
      }
      if (url.pathname === "/api/admin/buildings") {
        if (request.method === "GET") {
          return json({ success: true, data: adminDirectory.buildings() });
        }
        if (request.method === "POST") {
          const input = await request.json();
          const data = adminDirectory.saveBuilding(input);
          return json(
            { success: true, data },
            input.id === undefined ? 201 : 200,
          );
        }
      }
      if (url.pathname === "/api/admin/rooms") {
        if (request.method === "GET") {
          return json({ success: true, data: adminDirectory.rooms() });
        }
        if (request.method === "POST") {
          const input = await request.json();
          const data = adminDirectory.saveRoom(input);
          return json(
            { success: true, data },
            input.id === undefined ? 201 : 200,
          );
        }
      }

      // --- Admin: Academic Terms & Courses (Môn học, tín chỉ, học kỳ) ---
      if (url.pathname === "/api/admin/terms") {
        if (request.method === "GET") {
          return json({ success: true, data: adminDirectory.terms() });
        }
        if (request.method === "POST") {
          const input = await request.json();
          const data = adminDirectory.saveTerm(input);
          return json(
            { success: true, data },
            input.id === undefined ? 201 : 200,
          );
        }
      }
      if (url.pathname === "/api/admin/courses") {
        if (request.method === "GET") {
          return json({ success: true, data: adminDirectory.courses() });
        }
        if (request.method === "POST") {
          const input = await request.json();
          const data = adminDirectory.saveCourse(input);
          return json(
            { success: true, data },
            input.id === undefined ? 201 : 200,
          );
        }
      }

      if (url.pathname === "/api/admin/sync-jobs" && request.method === "GET") {
        return json({
          success: true,
          data: {
            jobs: repo.sync.jobs().map(({ payload: _, ...job }) => job),
            review: repo.sync.review(),
          },
        });
      }
      const retry = url.pathname.match(
        /^\/api\/admin\/sync-jobs\/(\d+)\/retry$/,
      );
      if (retry && request.method === "POST") {
        if (!repo.sync.retry(Number(retry[1]))) {
          return json({ message: "Không tìm thấy công việc" }, 404);
        }
        await integration.drain();
        return json({ success: true, data: null });
      }
      const account = url.pathname.match(
        /^\/api\/admin\/users\/([^/]+)\/account$/,
      );
      if (account && request.method === "PATCH") {
        const code = decodeURIComponent(account[1]);
        await adminDirectory.account(code, await request.json());
        auth.revoke(code);
        return json({
          success: true,
          data: { active: repo.accountState(code) },
        });
      }
      if (url.pathname === "/api/admin/units" && request.method === "PATCH") {
        const result = adminDirectory.createUnit(await request.json(), true);
        await integration.drain();
        return json({ success: true, data: result });
      }
      const rosterAction = url.pathname.match(
        /^\/api\/admin\/classes\/(\d+)\/roster\/(preview|transfer|history)$/,
      );
      if (rosterAction) {
        const id = Number(rosterAction[1]);
        if (request.method === "GET" && rosterAction[2] === "history") {
          return json({ success: true, data: repo.sync.history(id) });
        }
        if (request.method === "POST") {
          const input = await request.json();
          if (rosterAction[2] === "preview") {
            const { report } = adminDirectory.importRoster(
              id,
              input.studentCodes,
              true,
              input.replace === true,
            );
            const removed = input.replace
              ? courses.students(id).filter((code) =>
                !report.alreadyEnrolledCodes.includes(code)
              )
              : [];
            return json({ success: true, data: { ...report, removed } });
          }
          if (rosterAction[2] === "transfer") {
            adminDirectory.transfer(id, Number(input.to), input.code);
            await integration.drain();
            return json({ success: true, data: null });
          }
        }
      }
      // --- Admin: Units (Khoa, Ngành, Lớp -> Unit) & Users (SV, GV) ---
      if (request.method === "GET" && url.pathname === "/api/admin/units") {
        return json({ success: true, data: students.units() });
      }
      if (request.method === "GET" && url.pathname === "/api/admin/users") {
        return json({ success: true, data: students.users() });
      }
      if (
        request.method === "GET" && url.pathname === "/api/admin/user-profiles"
      ) {
        return json({
          success: true,
          data: students.userProfiles().map((u) => ({
            ...u,
            active: repo.accountState(u.code),
          })),
        });
      }
      if (request.method === "POST" && url.pathname === "/api/admin/units") {
        const result = adminDirectory.createUnit(
          await request.json() as CreateLmsUnitInput,
        );
        await integration.drain();
        const sync = repo.sync.get("units", "all")?.state;
        return json(
          { success: true, data: { unit: result.unit, sync } },
          result.created ? 201 : 200,
        );
      }
      if (request.method === "POST" && url.pathname === "/api/admin/users") {
        const result = await adminDirectory.createUser(
          await request.json() as CreateLmsUserInput,
        );
        await integration.drain();
        const sync = repo.sync.get("user", result.user.code)?.state;
        let attendance = null;
        if (sync === "SYNCED") {
          try {
            attendance = result.created
              ? await integration.setPermissions(
                result.user,
                result.grants,
                true,
              )
              : await integration.attendance.permissions(result.user.code);
          } catch {
            // Tài khoản đã tạo. Quản trị viên có thể cấp lại quyền từ màn hình phân quyền.
          }
        }
        return json(
          { success: true, data: { user: result.user, sync, attendance } },
          result.created ? 201 : 200,
        );
      }
      const adminUserPath = url.pathname.match(
        /^\/api\/admin\/users\/([^/]+)$/,
      );
      if (request.method === "PATCH" && adminUserPath) {
        const updated = adminDirectory.updateUser(
          decodeURIComponent(adminUserPath[1]),
          await request.json() as UpdateLmsUserInput,
        );
        await integration.drain();
        const sync = repo.sync.get("user", updated.code)?.state;
        return json({ success: true, data: { user: updated, sync } });
      }

      // --- Admin: Classes (Lớp học phần -> Tag) & Roster (Đăng ký học phần) ---
      if (request.method === "POST" && url.pathname === "/api/admin/classes") {
        const result = adminDirectory.createClass(
          await request.json() as CreateLmsClassRequest,
        );
        await integration.drain();
        const sync = repo.sync.get("class", String(result.class.id))?.state;
        return json(
          { success: true, data: { class: result.class, sync } },
          result.created ? 201 : 200,
        );
      }
      const adminClassPath = url.pathname.match(
        /^\/api\/admin\/classes\/(\d+)$/,
      );
      if (request.method === "PATCH" && adminClassPath) {
        const updated = adminDirectory.updateClass(
          Number(adminClassPath[1]),
          await request.json() as UpdateLmsClassInput,
        );
        await integration.drain();
        const sync = repo.sync.get("class", String(updated.id))?.state;
        return json({ success: true, data: { class: updated, sync } });
      }
      const adminRosterPath = url.pathname.match(
        /^\/api\/admin\/classes\/(\d+)\/roster$/,
      );
      if (request.method === "PUT" && adminRosterPath) {
        const body = await request.json() as { studentCodes?: unknown };
        const result = adminDirectory.replaceRoster(
          Number(adminRosterPath[1]),
          body.studentCodes,
        );
        await integration.drain();
        const sync = repo.sync.get("class", String(result.class.id))?.state;
        return json({
          success: true,
          data: {
            class: result.class,
            studentCodes: result.studentCodes,
            sync,
          },
        });
      }
      const adminRosterImportPath = url.pathname.match(
        /^\/api\/admin\/classes\/(\d+)\/roster\/import$/,
      );
      if (request.method === "POST" && adminRosterImportPath) {
        const body = await request.json() as { studentCodes?: unknown };
        const result = adminDirectory.importRoster(
          Number(adminRosterImportPath[1]),
          body.studentCodes,
        );
        await integration.drain();
        const sync = repo.sync.get("class", String(result.class.id))?.state;
        return json({
          success: true,
          data: { class: result.class, report: result.report, sync },
        });
      }

      const canAccessClass = (cls: { lecturerCode: string }) =>
        user.role === "admin" || cls.lecturerCode === user.code;
      const forbiddenClassResponse = () =>
        json({
          success: false,
          code: AdminDirectoryErrorCode.FORBIDDEN,
          message: "Bạn không có quyền truy cập lớp học phần này",
        }, 403);

      // --- Authenticated read & lecturer routes ---
      if (request.method === "GET" && url.pathname === "/api/auth/me") {
        return json(user);
      }
      if (request.method === "POST" && url.pathname === "/api/auth/logout") {
        auth.logout(request);
        return json({ loggedOut: true });
      }
      if (request.method === "GET" && url.pathname === "/api/classes") {
        const allClasses = courses.listEnriched();
        return json(
          user.role === "admin"
            ? allClasses
            : allClasses.filter((cls) => cls.lecturerCode === user.code),
        );
      }
      if (request.method === "GET" && url.pathname === "/api/buildings") {
        return json(courses.buildings());
      }
      if (request.method === "GET" && url.pathname === "/api/rooms") {
        return json({ success: true, data: courses.rooms() });
      }
      if (request.method === "GET" && url.pathname === "/api/terms") {
        return json({ success: true, data: courses.terms() });
      }
      if (request.method === "GET" && url.pathname === "/api/courses") {
        return json({ success: true, data: courses.courses() });
      }
      if (request.method === "GET" && url.pathname === "/api/timetable") {
        const classIdParam = url.searchParams.get("classId");
        const slots = courses.listTimetable(
          classIdParam ? Number(classIdParam) : undefined,
        );
        const visible = user.role === "admin"
          ? slots
          : slots.filter((slot) => slot.lecturerCode === user.code);
        return json({ success: true, data: visible });
      }
      if (
        request.method === "GET" &&
        url.pathname === "/api/attendance-options"
      ) {
        if (user.role !== "lecturer") {
          return json({
            success: false,
            code: LmsSessionErrorCode.FORBIDDEN,
            message: "Chỉ giảng viên được tạo phiên điểm danh",
          }, 403);
        }
        return json(integration.attendanceOptions());
      }
      if (request.method === "POST" && url.pathname === "/api/sessions") {
        if (user.role !== "lecturer") {
          return json({
            success: false,
            code: LmsSessionErrorCode.FORBIDDEN,
            message: "Chỉ giảng viên được tạo phiên điểm danh",
          }, 403);
        }
        const body = await request.json() as Record<string, unknown>;
        const input = parseSessionInput(body, courses);
        const unitCodes = parseCodes(body.unitCodes, "Danh sách unit");
        const studentCodes = parseCodes(
          body.studentCodes,
          "Danh sách sinh viên",
        );
        let participants: string[];
        try {
          participants = integration.resolveParticipantCodes(
            unitCodes,
            studentCodes,
          );
        } catch (error) {
          throw new LmsSessionRequestError(
            error instanceof Error
              ? error.message
              : "Người tham gia không hợp lệ",
          );
        }
        if (participants.length === 0) {
          throw new LmsSessionRequestError("Cần chọn ít nhất một sinh viên");
        }
        const building = courses.building(input.buildingId);
        if (!building) {
          throw new LmsSessionRequestError("Không tìm thấy tòa nhà");
        }
        const session = courses.createSession({
          ...input,
          classId: null,
          organizerCode: user.code,
          participantCodes: participants,
          latitude: building.latitude,
          longitude: building.longitude,
        });
        const attendance = await integration.createAttendanceSession(session);
        const result = { attendance, participantCount: participants.length };
        if (attendance.status === "open") {
          notifications?.notifyAttendanceOpened({
            classId: null,
            sessionTitle: session.title,
            buildingName: building.name,
            openAt: session.openAt,
            closeAt: session.closeAt,
            studentCodes: participants,
          });
        }
        return json({ session, ...result }, 201);
      }
      if (
        request.method === "POST" && url.pathname === "/api/integration/sync"
      ) {
        return user.role === "admin"
          ? json(await integration.sync())
          : forbiddenClassResponse();
      }
      if (
        request.method === "POST" &&
        url.pathname === "/api/integration/webhooks/session-finalized"
      ) {
        if (user.role !== "admin") return forbiddenClassResponse();
        const body = await request.json() as { classId?: number };
        const classIds = body?.classId
          ? [Number(body.classId)]
          : courses.list().map((cls) => cls.id);
        const dispatchedCount = notifications
          ? await notifications.dispatchAllClasses(classIds)
          : 0;
        return json({ success: true, data: { dispatchedCount } });
      }
      if (
        request.method === "GET" && url.pathname === "/api/integration/report"
      ) {
        return user.role === "admin"
          ? json(integration.report())
          : forbiddenClassResponse();
      }

      // --- Class-scoped routes: summary, grades, timetable, roster, detail, sessions ---
      const attendanceSummaryPath = url.pathname.match(
        /^\/api\/classes\/(\d+)\/attendance-summary$/,
      );
      if (request.method === "GET" && attendanceSummaryPath) {
        const classId = Number(attendanceSummaryPath[1]);
        const cls = courses.find(classId);
        if (!cls) {
          return json({
            success: false,
            code: AttendanceSummaryErrorCode.NOT_FOUND,
            message: "Không tìm thấy lớp học",
          }, 404);
        }
        if (!canAccessClass(cls)) return forbiddenClassResponse();
        const summary = await attendanceSummaries.getByClassId(
          classId,
          user.code,
        );
        return summary ? json({ success: true, data: summary }) : json({
          success: false,
          code: AttendanceSummaryErrorCode.NOT_FOUND,
          message: "Không tìm thấy lớp học",
        }, 404);
      }

      const classNotificationsPath = url.pathname.match(
        /^\/api\/classes\/(\d+)\/notifications$/,
      );
      if (request.method === "GET" && classNotificationsPath) {
        const classId = Number(classNotificationsPath[1]);
        const cls = courses.find(classId);
        if (!cls) {
          return json({
            success: false,
            code: AttendanceSummaryErrorCode.NOT_FOUND,
            message: "Không tìm thấy lớp học phần",
          }, 404);
        }
        if (!canAccessClass(cls)) return forbiddenClassResponse();
        return json({
          success: true,
          data: notifications?.listByClass(classId) ?? [],
        });
      }

      const dispatchWarningsPath = url.pathname.match(
        /^\/api\/classes\/(\d+)\/warnings\/dispatch$/,
      );
      if (request.method === "POST" && dispatchWarningsPath) {
        const classId = Number(dispatchWarningsPath[1]);
        const cls = courses.find(classId);
        if (!cls) {
          return json({
            success: false,
            code: AttendanceSummaryErrorCode.NOT_FOUND,
            message: "Không tìm thấy lớp học phần",
          }, 404);
        }
        if (user.role !== "lecturer" || cls.lecturerCode !== user.code) {
          return json({
            success: false,
            code: AdminDirectoryErrorCode.FORBIDDEN,
            message: "Chỉ giảng viên phụ trách được gửi cảnh báo",
          }, 403);
        }
        if (!notifications) {
          return json({
            success: false,
            code: "LMS_NOTIFICATION_UNAVAILABLE",
            message: "Dịch vụ thông báo chưa sẵn sàng",
          }, 500);
        }
        let forceResend = false;
        try {
          const body = await request.json() as { forceResend?: boolean };
          forceResend = Boolean(body?.forceResend);
        } catch {
          // Body trống là hợp lệ
        }
        const result = await notifications.dispatchClassWarnings(classId, {
          forceResend,
        });
        return json({ success: true, data: result });
      }

      const gradesPath = url.pathname.match(/^\/api\/classes\/(\d+)\/grades$/);
      if (gradesPath) {
        const classId = Number(gradesPath[1]);
        const cls = courses.find(classId);
        if (!cls) {
          return json({
            success: false,
            code: AttendanceSummaryErrorCode.NOT_FOUND,
            message: "Không tìm thấy lớp học phần",
          }, 404);
        }
        if (request.method === "GET") {
          if (!canAccessClass(cls)) return forbiddenClassResponse();
          const summary = await attendanceSummaries.getByClassId(
            classId,
            user.code,
          );
          return json({ success: true, data: summary });
        }
        if (request.method === "PUT") {
          if (user.role !== "lecturer" || cls.lecturerCode !== user.code) {
            return json({
              success: false,
              code: AdminDirectoryErrorCode.FORBIDDEN,
              message: "Chỉ giảng viên phụ trách được cập nhật điểm",
            }, 403);
          }
          const body = await request.json() as { grades?: unknown };
          const updated = await attendanceSummaries.saveGrades(
            classId,
            body.grades,
          );
          // Tự động trigger cảnh báo/cấm thi nếu sinh viên vượt ngưỡng số tiết
          if (notifications) {
            void notifications.dispatchClassWarnings(classId, {
              forceResend: false,
            }).catch(() => console.error("LMS_WARNING_FAILED"));
          }
          return json({ success: true, data: updated });
        }
      }

      const scheduleSlotPath = url.pathname.match(
        /^\/api\/classes\/(\d+)\/timetable\/(\d+)\/schedule-sessions$/,
      );
      if (request.method === "POST" && scheduleSlotPath) {
        const classId = Number(scheduleSlotPath[1]);
        const slotId = Number(scheduleSlotPath[2]);
        const cls = courses.find(classId);
        if (!cls) {
          return json({
            success: false,
            code: "LMS_TIMETABLE_CLASS_NOT_FOUND",
            message: "Không tìm thấy lớp học phần",
          }, 404);
        }
        if (user.role !== "lecturer" || cls.lecturerCode !== user.code) {
          return forbiddenClassResponse();
        }
        const payload = await request
          .json() as ScheduleTimetableSessionsPayload;
        const planned = courses.planScheduledSessions(classId, slotId, payload);
        const existingOpenAt = new Set(
          courses.listSessions(classId).map((item) => item.openAt),
        );
        const created: Array<{
          session: ReturnType<CourseService["createSession"]>;
          attendance: Awaited<
            ReturnType<AttendanceIntegration["createAttendanceSession"]>
          >;
        }> = [];
        let skippedCount = 0;

        for (const item of planned) {
          if (existingOpenAt.has(item.openAt)) {
            skippedCount++;
            continue;
          }
          const session = courses.createSession({
            classId,
            title: item.title,
            buildingId: item.building.id,
            latitude: item.building.latitude,
            longitude: item.building.longitude,
            radius: item.radius,
            openAt: item.openAt,
            closeAt: item.closeAt,
            periods: item.periods,
          });
          // Tự động gọi sang Attendance để tạo phiên hẹn giờ trước với GPS tòa nhà
          const attendance = await integration.createAttendanceSession(session);
          created.push({ session, attendance });
          existingOpenAt.add(item.openAt);
          // Nếu phiên mở ngay bây giờ (trong vòng 2 phút), đẩy thông báo mở điểm danh tới app sinh viên
          const openMs = Date.parse(session.openAt);
          if (
            attendance.status === "open" && Number.isFinite(openMs) &&
            openMs <= Date.now()
          ) {
            notifications?.notifyAttendanceOpened({
              classId,
              classCode: cls.code,
              sessionTitle: session.title,
              buildingName: item.building.name,
              roomName: item.room?.name ?? null,
              openAt: session.openAt,
              closeAt: session.closeAt,
              studentCodes: courses.students(classId),
            });
          }
        }

        const first = planned[0];
        return json({
          success: true,
          data: {
            created,
            skippedCount,
            building: first?.building ?? null,
            room: first?.room ?? null,
            sessions: courses.listSessions(classId),
          },
        }, created.length > 0 ? 201 : 200);
      }

      const timetableItemPath = url.pathname.match(
        /^\/api\/classes\/(\d+)\/timetable\/(\d+)$/,
      );
      if (timetableItemPath) {
        const classId = Number(timetableItemPath[1]);
        const slotId = Number(timetableItemPath[2]);
        const cls = courses.find(classId);
        if (!cls) {
          return json({
            success: false,
            code: "LMS_TIMETABLE_CLASS_NOT_FOUND",
            message: "Không tìm thấy lớp học phần",
          }, 404);
        }
        if (user.role !== "admin" && cls.lecturerCode !== user.code) {
          return json({
            success: false,
            code: AdminDirectoryErrorCode.FORBIDDEN,
            message: "Chỉ giảng viên phụ trách được sửa lịch học",
          }, 403);
        }
        if (request.method === "PATCH") {
          const updated = courses.updateTimetableSlot(
            classId,
            slotId,
            await request.json() as TimetableSlotPayload,
          );
          return json({ success: true, data: updated });
        }
        if (request.method === "DELETE") {
          courses.deleteTimetableSlot(classId, slotId);
          return json({ success: true, data: { deleted: true, id: slotId } });
        }
      }

      const timetablePath = url.pathname.match(
        /^\/api\/classes\/(\d+)\/timetable$/,
      );
      if (timetablePath) {
        const classId = Number(timetablePath[1]);
        const cls = courses.find(classId);
        if (!cls) {
          return json({
            success: false,
            code: "LMS_TIMETABLE_CLASS_NOT_FOUND",
            message: "Không tìm thấy lớp học phần",
          }, 404);
        }
        if (request.method === "GET") {
          if (!canAccessClass(cls)) return forbiddenClassResponse();
          return json({ success: true, data: courses.listTimetable(classId) });
        }
        if (request.method === "POST") {
          if (user.role !== "admin" && cls.lecturerCode !== user.code) {
            return json({
              success: false,
              code: AdminDirectoryErrorCode.FORBIDDEN,
              message: "Chỉ giảng viên phụ trách được tạo lịch học",
            }, 403);
          }
          const created = courses.createTimetableSlot(
            classId,
            await request.json() as TimetableSlotPayload,
          );
          return json({ success: true, data: created }, 201);
        }
      }

      const rosterReadPath = url.pathname.match(
        /^\/api\/classes\/(\d+)\/roster$/,
      );
      if (request.method === "GET" && rosterReadPath) {
        const classId = Number(rosterReadPath[1]);
        const course = courses.findEnriched(classId);
        if (!course) {
          return json({
            success: false,
            code: AdminDirectoryErrorCode.NOT_FOUND,
            message: "Không tìm thấy lớp học phần",
          }, 404);
        }
        if (!canAccessClass(course)) return forbiddenClassResponse();
        return json({
          success: true,
          data: { course, students: courses.studentDetails(classId) },
        });
      }

      const classDetailPath = url.pathname.match(/^\/api\/classes\/(\d+)$/);
      if (request.method === "GET" && classDetailPath) {
        const course = courses.findEnriched(Number(classDetailPath[1]));
        if (!course) return json({ message: "Không tìm thấy lớp học" }, 404);
        if (!canAccessClass(course)) return forbiddenClassResponse();
        return json({
          course,
          students: courses.studentDetails(course.id),
          timetable: courses.listTimetable(course.id),
        });
      }

      const classPath = url.pathname.match(/^\/api\/classes\/(\d+)\/sessions$/);
      if (request.method === "GET" && classPath) {
        const classId = Number(classPath[1]);
        const cls = courses.find(classId);
        if (!cls) {
          return json({
            success: false,
            code: AdminDirectoryErrorCode.NOT_FOUND,
            message: "Không tìm thấy lớp học phần",
          }, 404);
        }
        if (!canAccessClass(cls)) return forbiddenClassResponse();
        return json({ success: true, data: courses.listSessions(classId) });
      }
      if (request.method === "POST" && classPath) {
        const classId = Number(classPath[1]);
        const cls = courses.find(classId);
        if (!cls) {
          return json({ message: "Không tìm thấy lớp học" }, 404);
        }
        if (user.role !== "lecturer" || cls.lecturerCode !== user.code) {
          return forbiddenClassResponse();
        }
        const input = parseSessionInput(await request.json(), courses);
        const building = courses.building(input.buildingId);
        if (!building) return json({ message: "Không tìm thấy tòa nhà" }, 404);
        const session = courses.createSession({
          ...input,
          classId,
          latitude: building.latitude,
          longitude: building.longitude,
        });
        const attendance = await integration.createAttendanceSession(session);
        const enriched = courses.findEnriched(classId);
        if (attendance.status === "open") {
          notifications?.notifyAttendanceOpened({
            classId,
            classCode: cls.code,
            sessionTitle: session.title,
            buildingName: building.name,
            roomName: enriched?.roomName ?? null,
            openAt: session.openAt,
            closeAt: session.closeAt,
            studentCodes: courses.students(classId),
          });
        }
        return json({
          session,
          attendance,
        }, 201);
      }
      const sessionPath = url.pathname.match(
        /^\/api\/integration\/sessions\/([^/]+)(?:\/(records|cancel))?$/,
      );
      if (sessionPath) {
        const owner = repo.sessionOwner(sessionPath[1]);
        const assigned = owner?.classId
          ? courses.find(owner.classId)?.lecturerCode
          : owner?.organizerCode;
        if (
          !owner || (user.role !== "admin" && assigned !== user.code) ||
          (sessionPath[2] === "cancel" &&
            (user.role !== "lecturer" || owner.organizerCode !== user.code))
        ) return forbiddenClassResponse();
      }
      const resultPath = url.pathname.match(
        /^\/api\/integration\/sessions\/([^/]+)(\/records)?$/,
      );
      if (request.method === "GET" && resultPath) {
        for (const kind of ["session", "cancel"] as const) {
          const job = repo.sync.get(kind, resultPath[1]);
          if (job && job.state !== "SYNCED") {
            if (resultPath[2]) {
              return json({ message: "Phiên chưa đồng bộ" }, 409);
            }
            return json({
              externalId: job.key,
              status: "pending",
              syncState: job.state,
              participantCount:
                JSON.parse(job.payload).participantCodes?.length ?? 0,
              finalized: false,
            });
          }
        }
        const key = resultPath[1];
        if (!resultPath[2]) {
          return json(await integration.getSession(key, user.code));
        }
        const result = await integration.getRecords(key, user.code);
        const job = repo.sync.get("session", key);
        if (result.finalized && job) {
          const expected: string[] = JSON.parse(job.payload).participantCodes;
          const actual = new Set(result.records.map((r) => r.code));
          if (
            result.externalId !== key ||
            actual.size !== result.records.length ||
            expected.length !== actual.size || expected.some((code) =>
              !actual.has(code)
            )
          ) {
            return json({
              success: false,
              code: "LMS_REPORT_INCOMPLETE",
              message: "Danh sách điểm danh chưa khớp với phiên",
            }, 409);
          }
        }
        return json(result);
      }
      const cancelPath = url.pathname.match(
        /^\/api\/integration\/sessions\/([^/]+)\/cancel$/,
      );
      if (request.method === "POST" && cancelPath) {
        return json(await integration.cancelSession(cancelPath[1]));
      }
      return json({ message: "Not found" }, 404);
    } catch (error) {
      if (error instanceof LmsSessionRequestError) {
        return json({
          success: false,
          code: LmsSessionErrorCode.INVALID_INPUT,
          message: error.message,
        }, 422);
      }
      if (
        error instanceof AdminDirectoryError ||
        error instanceof TimetableError ||
        error instanceof GradeInputError
      ) {
        return json({
          success: false,
          code: error.code,
          message: error.message,
        }, error.status);
      }
      if (error instanceof SyntaxError) {
        return json({
          success: false,
          code: AdminDirectoryErrorCode.INVALID_INPUT,
          message: "JSON không hợp lệ",
        }, 400);
      }
      if (url.pathname === "/api/admin/buildings") {
        return json({
          success: false,
          code: "LMS_BUILDING_ERROR",
          message: "Không thể truy cập danh sách tòa nhà",
        }, 500);
      }
      if (
        (request.method === "POST" || request.method === "PATCH" ||
          request.method === "PUT") &&
        url.pathname.startsWith("/api/admin/")
      ) {
        return json({
          success: false,
          code: AdminDirectoryErrorCode.SYNC_FAILED,
          message: "Không thể lưu dữ liệu hoặc đồng bộ sang Attendance",
        }, 502);
      }
      return json({
        success: false,
        code: "LMS_ATTENDANCE_UNAVAILABLE",
        message:
          "Chưa có dữ liệu thật. Kiểm tra kết nối và trạng thái đồng bộ.",
      }, 502);
    }
  };
}
