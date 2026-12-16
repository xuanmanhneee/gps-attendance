import type { StudentService } from "../students/student.service.ts";
import {
  type CourseService,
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
  if (
    !title || title.length > 255 || !Number.isInteger(buildingId) ||
    buildingId <= 0 ||
    !Number.isFinite(radius) || radius < 1 || radius > 1000 ||
    !Number.isFinite(Date.parse(openAt)) ||
    !Number.isFinite(Date.parse(closeAt)) ||
    Date.parse(openAt) >= Date.parse(closeAt)
  ) {
    throw new LmsSessionRequestError("Thông tin phiên điểm danh không hợp lệ");
  }
  return { title, buildingId, radius, openAt, closeAt };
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
) {
  const json = (data: unknown, status = 200) =>
    Response.json(data, {
      status,
      headers: { "access-control-allow-origin": "*" },
    });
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
      if (
        url.pathname === "/v0/timetable/me" ||
        url.pathname === "/v0/lms/grades/me" ||
        url.pathname === "/v0/lms/profile/me"
      ) {
        if (!mobileUser) {
          return json({
            success: false,
            code: "LMS_UNAUTHORIZED",
            message: "Bạn cần đăng nhập",
          }, 401);
        }
        if (request.method === "GET" && url.pathname === "/v0/timetable/me") {
          const enrolledClassIds = new Set(
            courses.list()
              .filter((cls) => courses.students(cls.id).includes(mobileUser.code))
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
          const data = enrolled.flatMap((cls) => {
            const summary = attendanceSummaries.getByClassId(cls.id);
            const row = summary?.students.find((s) => s.code === mobileUser.code);
            if (!summary || !row) return [];
            return [{
              classId: cls.id,
              classCode: cls.code,
              className: cls.name,
              credits: cls.credits,
              termName: cls.termName,
              lecturerCode: cls.lecturerCode,
              roomName: cls.roomName,
              finalizedSessionCount: summary.finalizedSessionCount,
              presentCount: row.presentCount,
              lateCount: row.lateCount,
              absentCount: row.absentCount,
              excusedCount: row.excusedCount,
              attendanceRate: row.attendanceRate,
              attendanceScore: row.attendanceScore,
              midtermScore: row.midtermScore,
              finalExamScore: row.finalExamScore,
              finalScore: row.finalScore,
              letterGrade: row.letterGrade,
            }];
          });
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
            try {
              await integration.syncUser(updated);
            } catch {
              // Không chặn sinh viên cập nhật hồ sơ LMS khi Attendance tạm thời gián đoạn
            }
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
        return json({ success: true, data: students.userProfiles() });
      }
      if (request.method === "POST" && url.pathname === "/api/admin/units") {
        const result = adminDirectory.createUnit(
          await request.json() as CreateLmsUnitInput,
        );
        const sync = await integration.syncUnits();
        return json(
          { success: true, data: { unit: result.unit, sync } },
          result.created ? 201 : 200,
        );
      }
      if (request.method === "POST" && url.pathname === "/api/admin/users") {
        const result = await adminDirectory.createUser(
          await request.json() as CreateLmsUserInput,
        );
        const sync = {
          units: await integration.syncUnits(),
          user: await integration.syncUser(result.user),
        };
        return json(
          { success: true, data: { user: result.user, sync } },
          result.created ? 201 : 200,
        );
      }
      const adminUserPath = url.pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
      if (request.method === "PATCH" && adminUserPath) {
        const updated = adminDirectory.updateUser(
          decodeURIComponent(adminUserPath[1]),
          await request.json() as UpdateLmsUserInput,
        );
        const sync = updated.role === "admin"
          ? null
          : {
            units: await integration.syncUnits(),
            user: await integration.syncUser(updated),
          };
        return json({ success: true, data: { user: updated, sync } });
      }

      // --- Admin: Classes (Lớp học phần -> Tag) & Roster (Đăng ký học phần) ---
      if (request.method === "POST" && url.pathname === "/api/admin/classes") {
        const result = adminDirectory.createClass(
          await request.json() as CreateLmsClassRequest,
        );
        const sync = await integration.syncClass(result.class);
        return json(
          { success: true, data: { class: result.class, sync } },
          result.created ? 201 : 200,
        );
      }
      const adminClassPath = url.pathname.match(/^\/api\/admin\/classes\/(\d+)$/);
      if (request.method === "PATCH" && adminClassPath) {
        const updated = adminDirectory.updateClass(
          Number(adminClassPath[1]),
          await request.json() as UpdateLmsClassInput,
        );
        const sync = await integration.syncClass(updated);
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
        const sync = await integration.syncClass(result.class);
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
        const sync = result.report.importedCodes.length > 0
          ? await integration.syncClass(result.class)
          : null;
        return json({
          success: true,
          data: { class: result.class, report: result.report, sync },
        });
      }

      // --- Authenticated read & lecturer routes ---
      if (request.method === "GET" && url.pathname === "/api/auth/me") {
        return json(user);
      }
      if (request.method === "POST" && url.pathname === "/api/auth/logout") {
        auth.logout(request);
        return json({ loggedOut: true });
      }
      if (request.method === "GET" && url.pathname === "/api/classes") {
        return json(courses.listEnriched());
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
          latitude: building.latitude,
          longitude: building.longitude,
        });
        const result = await integration.createGeneralAttendanceSession(
          session,
          user.code,
          participants,
        );
        return json({ session, ...result }, 201);
      }
      if (
        request.method === "POST" && url.pathname === "/api/integration/sync"
      ) return json(await integration.sync());
      if (
        request.method === "GET" && url.pathname === "/api/integration/report"
      ) return json(integration.report());

      // --- Class-scoped routes: summary, grades, timetable, roster, detail, sessions ---
      const attendanceSummaryPath = url.pathname.match(
        /^\/api\/classes\/(\d+)\/attendance-summary$/,
      );
      if (request.method === "GET" && attendanceSummaryPath) {
        const summary = attendanceSummaries.getByClassId(
          Number(attendanceSummaryPath[1]),
        );
        return summary ? json({ success: true, data: summary }) : json({
          success: false,
          code: AttendanceSummaryErrorCode.NOT_FOUND,
          message: "Không tìm thấy lớp học",
        }, 404);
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
          const summary = attendanceSummaries.getByClassId(classId);
          return json({ success: true, data: summary });
        }
        if (request.method === "PUT") {
          if (user.role !== "admin" && cls.lecturerCode !== user.code) {
            return json({
              success: false,
              code: AdminDirectoryErrorCode.FORBIDDEN,
              message: "Chỉ giảng viên phụ trách hoặc admin được cập nhật điểm",
            }, 403);
          }
          const body = await request.json() as { grades?: unknown };
          const updated = attendanceSummaries.saveGrades(classId, body.grades);
          return json({ success: true, data: updated });
        }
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
            message: "Chỉ giảng viên phụ trách hoặc admin được sửa lịch học",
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
          return json({ success: true, data: courses.listTimetable(classId) });
        }
        if (request.method === "POST") {
          if (user.role !== "admin" && cls.lecturerCode !== user.code) {
            return json({
              success: false,
              code: AdminDirectoryErrorCode.FORBIDDEN,
              message: "Chỉ giảng viên phụ trách hoặc admin được tạo lịch học",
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
        return json({
          success: true,
          data: { course, students: courses.studentDetails(classId) },
        });
      }

      const classDetailPath = url.pathname.match(/^\/api\/classes\/(\d+)$/);
      if (request.method === "GET" && classDetailPath) {
        const course = courses.findEnriched(Number(classDetailPath[1]));
        return course
          ? json({
            course,
            students: courses.studentDetails(course.id),
            timetable: courses.listTimetable(course.id),
          })
          : json({ message: "Không tìm thấy lớp học" }, 404);
      }

      const classPath = url.pathname.match(/^\/api\/classes\/(\d+)\/sessions$/);
      if (request.method === "POST" && classPath) {
        const classId = Number(classPath[1]);
        if (!courses.find(classId)) {
          return json({ message: "Không tìm thấy lớp học" }, 404);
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
        return json({
          session,
          attendance: await integration.createAttendanceSession(session),
        }, 201);
      }
      const resultPath = url.pathname.match(
        /^\/api\/integration\/sessions\/([^/]+)(\/records)?$/,
      );
      if (request.method === "GET" && resultPath) {
        return json(
          await (resultPath[2]
            ? integration.getRecords(resultPath[1])
            : integration.getSession(resultPath[1])),
        );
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
          message: error instanceof Error
            ? error.message
            : "Không thể đồng bộ sang Attendance",
        }, 502);
      }
      return json({
        message: error instanceof Error ? error.message : "Unexpected error",
      }, 502);
    }
  };
}
