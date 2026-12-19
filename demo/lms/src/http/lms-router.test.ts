import { permissionGroups } from "../integration/attendance-labels.ts";
import { choices } from "../integration/attendance-grants.ts";
import { demoGrants } from "../database/demo-grants.ts";
import { DatabaseSync } from "node:sqlite";
import { MockAttendanceGateway } from "./attendance.fixture.ts";
import { AuthService } from "../auth/auth.service.ts";
import { CourseService } from "../courses/course.service.ts";
import { createDatabase } from "../database/database.ts";
import { AttendanceIntegration } from "../integration/attendance.integration.ts";
import { RealAttendanceGateway } from "../integration/attendance.gateway.ts";
import { StudentService } from "../students/student.service.ts";
import { createLmsRouter } from "./lms-router.ts";
import { MobileAttendanceIntegration } from "../integration/mobile-attendance.integration.ts";
import { AttendanceSummaryService } from "../attendance-summary/attendance-summary.service.ts";
import { AdminDirectoryService } from "../admin/admin-directory.service.ts";
import {
  evaluateAbsenceRisk,
  NotificationService,
} from "../notifications/notification.service.ts";
import {
  type EmailMessage,
  type EmailSender,
  SmtpEmailSender,
} from "../notifications/email-sender.ts";
import {
  type AttendanceUser,
  mapLmsUserToAttendance,
} from "../integration/attendance-grants.ts";
import { mapLmsUnitToAttendance } from "../integration/lms-unit.mapper.ts";
import { mapLmsCourseToAttendanceTag } from "../integration/lms-course.mapper.ts";
import { mapLmsSessionToAttendance } from "../integration/lms-session.mapper.ts";
import {
  AttendanceApiError,
  AttendanceHttpClient,
} from "../integration/attendance-client.ts";

const expect = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

Deno.test("every adapter permission has a unique Vietnamese label", () => {
  const labels = permissionGroups.flatMap((group) => group.items);
  const key = (g: { permission: string; scope: string }) =>
    g.permission + "/" + g.scope;
  expect(
    labels.map(key).sort().join() === choices.map(key).sort().join(),
    "complete permission catalog",
  );
  expect(
    new Set(labels.map((l) => l.title)).size === choices.length &&
      labels.every((l) => l.description.trim()),
    "distinct labels with descriptions",
  );
});

class RecordingAttendanceGateway extends MockAttendanceGateway {
  syncedCodes: string[] = [];

  override syncUsers(users: AttendanceUser[]) {
    this.syncedCodes = users.map((user) => user.code);
    return super.syncUsers(users);
  }
}

Deno.test("seed provides a useful multi-class LMS dataset", () => {
  const database = createDatabase(":memory:");
  try {
    expect(
      database.repository.listUnits().length === 8,
      "seed must have 8 units",
    );
    expect(
      mapLmsUnitToAttendance(database.repository.listUnits()[0]).externalCode
        .length > 0,
      "unit mapper must expose Attendance externalCode",
    );
    expect(
      database.repository.listUsers().length === 24,
      "seed must have 24 users",
    );
    expect(
      database.repository.findUser("GV001")?.role === "lecturer" &&
        database.repository.findUser("SV001")?.role === "student",
      "LMS seed must use lecturer and student roles",
    );
    for (const code of ["GV001", "SV001", "ADMIN"]) {
      expect(
        !("role" in
          mapLmsUserToAttendance(database.repository.findUser(code)!)),
        "role stays in LMS",
      );
    }
    expect(
      database.repository.listClasses().length === 12,
      "seed must have 12 classes",
    );
    const firstClass = database.repository.listClasses()[0];
    const mappedTag = mapLmsCourseToAttendanceTag(
      firstClass,
      database.repository.listStudentCodes(firstClass.id),
    );
    expect(
      mappedTag.organizerCode === firstClass.lecturerCode &&
        mappedTag.participantCodes.length > 0 &&
        mappedTag.name.startsWith(`${firstClass.code} · `),
      "course mapping must stay inside the LMS adapter",
    );
    const mappedSession = mapLmsSessionToAttendance(
      {
        id: 1,
        externalId: "LMS-1",
        classId: firstClass.id,
        title: "Điểm danh",
        latitude: 11.95,
        longitude: 108.43,
        radius: 300,
        openAt: "2026-11-11T10:00:00.000Z",
        closeAt: "2026-11-11T10:45:00.000Z",
        buildingId: 3,
        createdAt: "2026-11-11T09:55:00.000Z",
      },
      "GV001",
      ["SV002", "SV001"],
    );
    expect(
      mappedSession.participantCodes.join(",") === "SV001,SV002" &&
        !("classId" in mappedSession) && !("buildingId" in mappedSession),
      "session mapper must normalize roster without leaking LMS ids",
    );
    const testBuilding = database.repository.findBuilding(3);
    expect(
      testBuilding?.code === "GPS-TEST" &&
        testBuilding.latitude === 11.951604996184374 &&
        testBuilding.longitude === 108.43791111196973,
      "seed must expose the supplied GPS test point",
    );
    expect(
      database.repository.listClasses().every((course) =>
        database.repository.listStudentCodes(course.id).length > 0
      ),
      "every seeded class must have a roster",
    );
    expect(
      database.repository.findAccount("sv020") !== null,
      "every seeded student must have a demo account",
    );
  } finally {
    database.close();
  }
});

Deno.test("Attendance gateway sends the neutral contract and retries 5xx", async () => {
  let attempts = 0;
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const client = new AttendanceHttpClient({
    baseUrl: "https://attendance.test/v2/integration",
    apiKey: "test-secret",
    maxAttempts: 2,
    sleep: () => Promise.resolve(),
    random: () => 0,
    fetcher: (input, init) => {
      attempts++;
      capturedUrl = String(input);
      capturedInit = init;
      return Promise.resolve(
        attempts === 1
          ? Response.json(
            { success: false, code: "TEMPORARY", message: "Thử lại" },
            { status: 503 },
          )
          : Response.json({
            success: true,
            data: { created: 1, updated: 0, unchanged: 0, failed: [] },
          }),
      );
    },
  });
  const gateway = new RealAttendanceGateway(client);

  await gateway.syncTags([{
    externalCode: "INT101",
    name: "INT101 · Nhập môn lập trình",
    organizerCode: "GV001",
    participantCodes: ["SV001"],
  }]);

  const headers = new Headers(capturedInit?.headers);
  const body = JSON.parse(String(capturedInit?.body)) as {
    tags: Array<Record<string, unknown>>;
  };
  expect(attempts === 2, "gateway must retry a transient 5xx once");
  expect(
    capturedUrl === "https://attendance.test/v2/integration/tags" &&
      headers.get("x-api-key") === "test-secret",
    "gateway must call the configured Attendance endpoint securely",
  );
  expect(
    body.tags[0].organizerCode === "GV001" &&
      Array.isArray(body.tags[0].participantCodes) &&
      !("lecturerCode" in body.tags[0]) && !("studentCodes" in body.tags[0]),
    "gateway must serialize only the neutral Attendance contract",
  );
});

Deno.test("Attendance client does not retry permanent 4xx errors", async () => {
  let attempts = 0;
  const client = new AttendanceHttpClient({
    baseUrl: "https://attendance.test/v2/integration",
    apiKey: "test-secret",
    maxAttempts: 3,
    sleep: () => Promise.resolve(),
    fetcher: () => {
      attempts++;
      return Promise.resolve(Response.json(
        {
          success: false,
          code: "INTEGRATION_VALIDATION_FAILED",
          message: "Payload không hợp lệ",
        },
        { status: 422 },
      ));
    },
  });

  let captured: unknown;
  try {
    await client.request("/sessions", { method: "POST", body: "{}" });
  } catch (error) {
    captured = error;
  }

  expect(attempts === 1, "client must not retry a permanent 4xx response");
  expect(
    captured instanceof AttendanceApiError &&
      captured.status === 422 && !captured.retryable,
    "client must preserve the structured Attendance error",
  );
});

Deno.test("Attendance client rejects a malformed success envelope", async () => {
  const client = new AttendanceHttpClient({
    baseUrl: "https://attendance.test/v2/integration",
    apiKey: "test-secret",
    maxAttempts: 1,
    fetcher: () => Promise.resolve(Response.json({ success: true })),
  });

  let captured: unknown;
  try {
    await client.request("/units");
  } catch (error) {
    captured = error;
  }
  expect(
    captured instanceof AttendanceApiError &&
      captured.code === "INTEGRATION_INVALID_RESPONSE",
    "client must reject success responses without data",
  );
});

Deno.test("Attendance client reports request timeouts", async () => {
  const client = new AttendanceHttpClient({
    baseUrl: "https://attendance.test/v2/integration",
    apiKey: "test-secret",
    timeoutMs: 1,
    maxAttempts: 1,
    fetcher: (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(init.signal?.reason),
          { once: true },
        );
      }),
  });

  let captured: unknown;
  try {
    await client.request("/units");
  } catch (error) {
    captured = error;
  }
  expect(
    captured instanceof AttendanceApiError &&
      captured.code === "INTEGRATION_TIMEOUT" && captured.retryable,
    "client must distinguish retryable timeouts from other network errors",
  );
});

Deno.test("login protects LMS routes and returns seeded data", async () => {
  const database = createDatabase(":memory:");
  try {
    const courses = new CourseService(database.repository);
    const students = new StudentService(database.repository);
    const gateway = new MockAttendanceGateway();
    const router = createLmsRouter(
      courses,
      new AttendanceIntegration(
        students,
        courses,
        gateway,
      ),
      new AuthService(database.repository),
      new MobileAttendanceIntegration(
        "http://attendance.test/v2/integration",
        "test-secret",
      ),
      new AttendanceSummaryService(courses),
      new AdminDirectoryService(database.repository),
      students,
    );

    const unauthorized = await router(
      new Request("http://lms.test/api/classes"),
    );
    expect(unauthorized.status === 401, "classes must require authentication");

    const rejected = await router(
      new Request("http://lms.test/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "gv001", password: "wrong" }),
      }),
    );
    expect(rejected.status === 401, "wrong password must be rejected");

    const student = await router(
      new Request("http://lms.test/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "sv001", password: "demo123" }),
      }),
    );
    expect(
      student.status === 401,
      "students must use the mobile client instead of LMS web",
    );

    const login = await router(
      new Request("http://lms.test/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "gv001", password: "demo123" }),
      }),
    );
    const session = await login.json() as {
      token: string;
      user: { code: string };
    };
    expect(
      login.status === 200 && session.user.code === "GV001",
      "seeded lecturer must be able to login",
    );
    const authorized = (path: string, init: RequestInit = {}) =>
      router(
        new Request(`http://lms.test${path}`, {
          ...init,
          headers: {
            authorization: `Bearer ${session.token}`,
            ...init.headers,
          },
        }),
      );

    const classes = await authorized("/api/classes");
    expect(
      classes.status === 200 && (await classes.json() as unknown[]).length > 0,
      "authenticated user must receive classes",
    );
    const detail = await authorized("/api/classes/1");
    const classDetail = await detail.json() as { students: { code: string }[] };
    expect(
      detail.status === 200 && classDetail.students.length === 6,
      "class detail must include its student roster",
    );
    const summaryResponse = await authorized(
      "/api/classes/1/attendance-summary",
    );
    const summaryBody = await summaryResponse.json() as {
      success: boolean;
      data: {
        source: string;
        finalizedSessionCount: number;
        students: {
          presentCount: number;
          lateCount: number;
          absentCount: number;
          excusedCount: number;
          attendanceRate: number;
        }[];
      };
    };
    expect(
      summaryResponse.status === 200 &&
        summaryBody.success &&
        summaryBody.data.source === "attendance" &&
        summaryBody.data.students.length === 6 &&
        summaryBody.data.students.every((student) =>
          student.presentCount + student.lateCount + student.absentCount +
                student.excusedCount ===
            summaryBody.data.finalizedSessionCount &&
          student.attendanceRate === null
        ),
      "attendance summary must return null when no sessions are finalized",
    );
    const missingSummary = await authorized(
      "/api/classes/999/attendance-summary",
    );
    expect(missingSummary.status === 404, "unknown class summary must be 404");

    const options = await authorized("/api/attendance-options");
    const optionsBody = await options.json() as {
      units: unknown[];
      students: unknown[];
    };
    expect(
      options.status === 200 && optionsBody.units.length === 8 &&
        optionsBody.students.length === 20,
      "lecturer must receive LMS units and students for attendance selection",
    );
    const emptyGeneralSession = await authorized("/api/sessions", {
      method: "POST",
      body: JSON.stringify({
        title: "Empty session",
        buildingId: 1,
        radius: 100,
        openAt: new Date().toISOString(),
        closeAt: new Date(Date.now() + 60_000).toISOString(),
        unitCodes: [],
        studentCodes: [],
      }),
    });
    expect(
      emptyGeneralSession.status === 422,
      "general session must reject an empty participant selection",
    );
    const generalSession = await authorized("/api/sessions", {
      method: "POST",
      body: JSON.stringify({
        title: "Khoa CNTT và sinh viên lẻ",
        buildingId: 1,
        radius: 100,
        openAt: new Date().toISOString(),
        closeAt: new Date(Date.now() + 60_000).toISOString(),
        unitCodes: ["CNTT"],
        studentCodes: ["SV013"],
      }),
    });
    const generalSessionBody = await generalSession.json() as {
      session: { classId: number | null };
      participantCount: number;
    };
    expect(
      generalSession.status === 201 &&
        generalSessionBody.session.classId === null &&
        generalSessionBody.participantCount === 13,
      "general session must expand descendant units and de-duplicate students",
    );

    const created = await authorized("/api/classes/1/sessions", {
      method: "POST",
      body: JSON.stringify({
        title: "Contract test",
        buildingId: 1,
        radius: 100,
        openAt: new Date().toISOString(),
        closeAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
    const externalId =
      ((await created.json()) as { session: { externalId: string } }).session
        .externalId;
    expect(
      created.status === 201,
      "session creation must sync dependencies automatically",
    );
    await authorized(`/api/integration/sessions/${externalId}`);
    await authorized(`/api/integration/sessions/${externalId}/records`);
    await authorized(`/api/integration/sessions/${externalId}/cancel`, {
      method: "POST",
    });

    expect(
      (await authorized("/api/integration/report")).status === 403,
      "integration logs require admin",
    );
    const report = gateway.report();
    const operations = new Set(report.map((call) => call.endpoint));
    expect(
      operations.size === 7 && report.every((call) => call.source === "mock"),
      "mock gateway must cover all seven LMS integration operations",
    );
  } finally {
    database.close();
  }
});

Deno.test("mobile integration forwards only supported Attendance routes", async () => {
  let receivedUrl = "";
  let receivedAuthorization = "";
  let receivedApiKey = "";
  let receivedUserCode = "";
  let receivedBody = "";
  const integration = new MobileAttendanceIntegration(
    "http://attendance.test/v2/integration",
    "integration-secret",
    async (input, init) => {
      receivedUrl = input.toString();
      receivedAuthorization = new Headers(init?.headers).get(
        "authorization",
      ) ?? "";
      receivedApiKey = new Headers(init?.headers).get("x-api-key") ?? "";
      receivedUserCode = JSON.parse(
        new Headers(init?.headers).get("X-Attendance-Delegation") ?? "{}",
      ).subject;
      receivedBody = await new Response(init?.body).text();
      return Response.json({ success: true, data: { status: "VALID" } });
    },
  );
  const response = await integration.proxy(
    new Request("http://lms.test/v0/attendance/check-in", {
      method: "POST",
      headers: {
        authorization: "Bearer participant-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ sessionId: 7 }),
    }),
    "SV001",
  );

  expect(
    receivedUrl ===
      "http://attendance.test/v2/integration/mobile/attendance/check-in",
    "proxy must target Attendance",
  );
  expect(
    receivedAuthorization === "",
    "proxy must not leak the LMS token",
  );
  expect(
    receivedApiKey === "integration-secret" && receivedUserCode === "SV001",
    "proxy must authenticate the LMS and identify the student",
  );
  expect(
    receivedBody === JSON.stringify({ sessionId: 7 }),
    "proxy must preserve the request body",
  );
  expect(response?.status === 200, "proxy must preserve the response status");

  await integration.proxy(
    new Request("http://lms.test/v0/attendance/challenge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: 7 }),
    }),
    "SV001",
  );
  expect(
    receivedUrl ===
      "http://attendance.test/v2/integration/mobile/attendance/challenge",
    "proxy must forward the integrity challenge needed before check-in",
  );

  const blocked = await integration.proxy(
    new Request("http://lms.test/v0/users"),
    "SV001",
  );
  expect(blocked === null, "proxy must reject routes outside the allowlist");
});

Deno.test("mobile authenticates with LMS identity and rotates its session", async () => {
  const database = createDatabase(":memory:");
  try {
    const courses = new CourseService(database.repository);
    let upstreamUserCode = "";
    const students = new StudentService(database.repository);
    const router = createLmsRouter(
      courses,
      new AttendanceIntegration(
        students,
        courses,
        new MockAttendanceGateway(),
      ),
      new AuthService(database.repository),
      new MobileAttendanceIntegration(
        "http://attendance.test/v2/integration",
        "integration-secret",
        (_input, init) => {
          upstreamUserCode = JSON.parse(
            new Headers(init?.headers).get("X-Attendance-Delegation") ?? "{}",
          ).subject;
          return Promise.resolve(Response.json({
            success: true,
            data: {
              code: "SV001",
              fullname: "Trần Minh Anh",
              permissions: ["user.read", "session.mine", "attendance.checkin"],
            },
          }));
        },
      ),
      new AttendanceSummaryService(courses),
      new AdminDirectoryService(database.repository),
      students,
    );

    const login = await router(
      new Request("http://lms.test/v0/user/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "sv001", password: "demo123" }),
      }),
    );
    const loginBody = await login.json() as {
      data: { accessToken: string; refreshToken: string };
    };
    expect(
      login.status === 200,
      "student LMS account must login on mobile",
    );

    const profile = await router(
      new Request("http://lms.test/v0/users/me", {
        headers: { authorization: `Bearer ${loginBody.data.accessToken}` },
      }),
    );
    expect(
      profile.status === 200 && upstreamUserCode === "SV001",
      "mobile request must use the authenticated LMS user code",
    );

    const refreshed = await router(
      new Request(
        "http://lms.test/v0/user/auth/refresh",
        {
          method: "POST",
          body: JSON.stringify({ refreshToken: loginBody.data.refreshToken }),
        },
      ),
    );
    const refreshedBody = await refreshed.json() as {
      data: { accessToken: string; refreshToken: string };
    };
    const stale = await router(
      new Request("http://lms.test/v0/users/me", {
        headers: { authorization: `Bearer ${loginBody.data.accessToken}` },
      }),
    );
    expect(
      refreshed.status === 200 &&
        refreshedBody.data.accessToken !== loginBody.data.accessToken &&
        stale.status === 401,
      "refresh must rotate and revoke the previous LMS access token",
    );

    const { accessToken, refreshToken } = refreshedBody.data;
    const headers = { authorization: "Bearer " + accessToken };
    const body = JSON.stringify({ refreshToken });
    const logout = await router(
      new Request("http://lms.test/v0/user/auth/logout", {
        method: "POST",
        headers,
        body,
      }),
    );
    const profileAfterLogout = await router(
      new Request("http://lms.test/v0/users/me", { headers }),
    );
    const refreshAfterLogout = await router(
      new Request("http://lms.test/v0/user/auth/refresh", {
        method: "POST",
        body,
      }),
    );
    expect(
      logout.status === 200 && profileAfterLogout.status === 401 &&
        refreshAfterLogout.status === 401,
      "mobile logout must invalidate both LMS tokens",
    );
  } finally {
    database.close();
  }
});

Deno.test("only LMS admin creates directory data and syncs it", async () => {
  const database = createDatabase(":memory:");
  try {
    const courses = new CourseService(database.repository);
    const gateway = new RecordingAttendanceGateway();
    const students = new StudentService(database.repository);
    const router = createLmsRouter(
      courses,
      new AttendanceIntegration(
        students,
        courses,
        gateway,
      ),
      new AuthService(database.repository),
      new MobileAttendanceIntegration(
        "http://attendance.test/v2/integration",
        "test-secret",
      ),
      new AttendanceSummaryService(courses),
      new AdminDirectoryService(database.repository),
      students,
    );
    const login = async (username: string) => {
      const response = await router(
        new Request("http://lms.test/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ username, password: "demo123" }),
        }),
      );
      return await response.json() as { token: string };
    };
    const lecturer = await login("gv001");
    const forbidden = await router(
      new Request("http://lms.test/api/admin/units", {
        method: "POST",
        headers: { authorization: `Bearer ${lecturer.token}` },
        body: JSON.stringify({ code: "KTPM", name: "Khoa Phần mềm" }),
      }),
    );
    expect(
      forbidden.status === 403,
      "lecturer must not create directory data",
    );

    const admin = await login("admin");
    expect(
      students.users().every((user) => user.role !== "admin"),
      "LMS admin must not be listed as a lecturer or student",
    );
    const adminRequest = (path: string, body: unknown) =>
      router(
        new Request(`http://lms.test${path}`, {
          method: "POST",
          headers: { authorization: `Bearer ${admin.token}` },
          body: JSON.stringify(body),
        }),
      );
    expect(
      (await adminRequest("/api/admin/roles", {
        name: "custom",
        grants: demoGrants.checkIn,
      })).status === 404,
      "LMS roles do not define attendance grants",
    );
    const templates = await router(
      new Request("http://lms.test/api/admin/attendance-templates", {
        headers: { authorization: "Bearer " + admin.token },
      }),
    );
    expect(
      (await templates.json()).data[0].grants.length === 3,
      "database templates",
    );
    const access = (token: string, method: string, grants: unknown = []) =>
      router(
        new Request("http://lms.test/api/admin/attendance-permissions", {
          method,
          headers: { authorization: "Bearer " + token },
          body: method === "PUT"
            ? JSON.stringify({ code: "GV001", grants })
            : undefined,
        }),
      );
    for (const method of ["GET", "PUT"]) {
      expect(
        (await access(lecturer.token, method)).status === 403,
        "only admin manages attendance grants",
      );
    }
    expect(
      (await access(admin.token, "PUT", [{
        permission: "role.manage",
        scope: "all",
      }])).status === 400,
      "invalid grant",
    );
    expect(
      (await access(admin.token, "PUT", demoGrants.checkIn)).status === 200,
      "independent grants",
    );
    expect(
      database.repository.findUser("GV001")?.role === "lecturer",
      "permission edits preserve LMS role",
    );
    expect((await access(admin.token, "PUT")).status === 200, "revoke all");
    expect(
      (await (await access(admin.token, "GET")).json()).data.find((
        u: { code: string },
      ) => u.code === "GV001").grants.length === 0,
      "empty grants survive",
    );
    await gateway.changePermissions("GV001", "grant", [
      { permission: "audit.read", scope: "all" },
      { permission: "session.read", scope: "own" },
    ]);
    const stale = await router(
      new Request("http://lms.test/api/admin/attendance-permissions", {
        method: "PUT",
        headers: { authorization: "Bearer " + admin.token },
        body: JSON.stringify({
          code: "GV001",
          expected: [],
          grants: demoGrants.checkIn,
        }),
      }),
    );
    expect(
      stale.status === 409,
      "reject a stale LMS form after a Dashboard change",
    );
    const syncResponse = await router(
      new Request("http://lms.test/api/integration/sync", {
        method: "POST",
        headers: { authorization: "Bearer " + admin.token },
      }),
    );
    const rows = (await (await access(admin.token, "GET")).json()).data;
    expect(
      syncResponse.ok &&
        rows.find((u: { code: string }) => u.code === "GV001").grants.length ===
          2,
      "full sync preserves Dashboard changes and admin reads live permissions",
    );
    expect(
      (await access(admin.token, "PUT", demoGrants.checkIn)).ok,
      "edit grants",
    );
    const actual = (await gateway.permissions("GV001")).grants;
    expect(
      actual.length === 4 && actual.some((g) =>
        g.permission === "audit.read"
      ) &&
        !actual.some((g) => g.permission === "session.read"),
      "preserve grants outside the LMS catalog",
    );
    const path = "/api/admin/buildings";
    const location = {
      campus: "CS2",
      code: "c",
      name: "Tòa C",
      latitude: 11,
      longitude: 108,
      radius: 60,
      active: 1,
    };
    const denied = await router(
      new Request("http://lms.test" + path, {
        method: "POST",
        headers: { authorization: `Bearer ${lecturer.token}` },
        body: JSON.stringify(location),
      }),
    );
    expect(denied.status === 403, "only admin may register locations");
    for (
      const invalid of [
        { latitude: 91 },
        { longitude: null },
        { radius: 1001 },
        { active: 2 },
      ]
    ) {
      expect(
        (await adminRequest(path, { ...location, ...invalid })).status === 400,
        "reject invalid location",
      );
    }
    const created = await adminRequest(path, location);
    const { data } = await created.json();
    expect(
      created.status === 201 && courses.building(data.id)?.radius === 60,
      "session can use registered building",
    );
    expect(
      (await adminRequest(path, location)).status === 409,
      "reject duplicate code",
    );
    const disabled = await adminRequest(path, { ...data, active: 0 });
    expect(
      disabled.ok && !courses.building(data.id) &&
        !courses.buildings().some((b) => b.id === data.id),
      "hide inactive buildings",
    );
    const list = await router(
      new Request("http://lms.test" + path, {
        headers: { authorization: `Bearer ${admin.token}` },
      }),
    );
    expect(
      (await list.json()).data.some((b: { id: number }) => b.id === data.id),
      "admin can still edit inactive buildings",
    );
    await adminRequest(path, { ...data, latitude: 12 });
    expect(
      courses.building(data.id)?.latitude === 12,
      "reactivate and update coordinates",
    );

    const invalidUnit = await adminRequest("/api/admin/units", {
      code: 123,
      name: "Không hợp lệ",
    });
    expect(invalidUnit.status === 400, "admin input must be validated");
    const unitInput = {
      code: "KTPM",
      name: "Khoa Phần mềm",
      parentCode: "DLU",
    };
    const createdUnit = await adminRequest("/api/admin/units", unitInput);
    const retriedUnit = await adminRequest("/api/admin/units", unitInput);
    expect(
      createdUnit.status === 201 && retriedUnit.status === 200,
      "unit creation must be idempotent for sync retries",
    );

    const invalid = await adminRequest("/api/admin/users", {
      code: "SV100",
      fullname: "Test",
      role: "student",
      unitCode: "KTPM",
      username: "sv100",
      password: "demo1234",
      grants: [{ permission: "permission.manage", scope: "all" }],
    });
    expect(
      invalid.status === 400 && !database.repository.findUser("SV100"),
      "invalid permissions must not create a user",
    );
    const createdUser = await adminRequest("/api/admin/users", {
      code: "SV100",
      grants: [...demoGrants.checkIn, {
        permission: "session.read",
        scope: "own",
      }],
      fullname: "Sinh viên mới",
      role: "student",
      unitCode: "KTPM",
      username: "sv100",
      password: "demo1234",
    });
    const createdUserBody = JSON.stringify(await createdUser.json());
    expect(
      JSON.parse(createdUserBody).data.attendance.grants.length === 4 &&
        demoGrants.checkIn.length === 3,
      "registration customizes only one student",
    );
    await gateway.changePermissions("SV100", "revoke", demoGrants.checkIn);
    const retriedUser = await adminRequest("/api/admin/users", {
      code: "SV100",
      grants: [...demoGrants.checkIn, {
        permission: "session.read",
        scope: "own",
      }],
      fullname: "Sinh viên mới",
      role: "student",
      unitCode: "KTPM",
      username: "sv100",
      password: "demo1234",
    });
    expect(
      (await gateway.permissions("SV100")).grants.length === 1,
      "retry preserves Dashboard revocation",
    );
    expect(
      createdUser.status === 201 && retriedUser.status === 200,
      "user creation must be idempotent for sync retries",
    );
    expect(
      !createdUserBody.includes("password") &&
        !createdUserBody.includes("demo1234"),
      "admin response must not expose credentials",
    );
    expect(
      database.repository.findAccount("sv100")?.passwordHash.startsWith(
        "pbkdf2$",
      ),
      "new account passwords must use PBKDF2",
    );
    const mobileLogin = await router(
      new Request("http://lms.test/v0/user/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "sv100", password: "demo1234" }),
      }),
    );
    expect(
      mobileLogin.status === 200,
      "created student must login on mobile",
    );
    for (const resource of ["units", "users"]) {
      const url = `http://lms.test/api/admin/${resource}`;
      const get = (token: string) =>
        router(
          new Request(url, {
            headers: { authorization: `Bearer ${token}` },
          }),
        );
      expect((await router(new Request(url))).status === 401, url);
      expect((await get(lecturer.token)).status === 403, url);
      const response = await get(admin.token);
      const body = await response.json();
      const expected = resource === "units"
        ? students.units()
        : students.users();
      expect(
        response.status === 200 && body.success === true &&
          JSON.stringify(body.data) === JSON.stringify(expected),
        `Admin must see the current directory at ${url}`,
      );
      if (resource === "users") {
        expect(
          body.data.every((user: Record<string, unknown>) =>
            Object.keys(user).sort().join() === "code,fullname,role,unitCode" &&
            ["lecturer", "student"].includes(String(user.role))
          ) && body.data.some((user: { code: string }) =>
            user.code === "SV100"
          ) &&
            body.data.some((user: { code: string }) => user.code === "GV001"),
          "Only public lecturer and student profiles may be returned",
        );
      }
    }
    const invalidClass = await adminRequest("/api/admin/classes", {
      code: "NEW101",
      name: "Lớp thiếu roster",
      lecturerCode: "GV001",
      studentCodes: [],
    });
    expect(invalidClass.status === 400, "class roster must not be empty");
    const classInput = {
      code: "NEW101",
      name: "Lớp học mới",
      lecturerCode: "GV001",
      studentCodes: ["SV100", "SV001"],
    };
    const createdClass = await adminRequest("/api/admin/classes", classInput);
    const retriedClass = await adminRequest("/api/admin/classes", {
      ...classInput,
      studentCodes: ["SV001", "SV100"],
    });
    expect(
      createdClass.status === 201 && retriedClass.status === 200,
      "class creation with the same roster must be idempotent",
    );
    const storedClass = database.repository.findClassByCode("NEW101");
    expect(
      storedClass &&
        database.repository.listStudentCodes(storedClass.id).join(",") ===
          "SV001,SV100",
      "class and its full roster must be stored together",
    );
    expect(
      ["PUT /units", "PUT /users", "PUT /tags"].every((endpoint) =>
        gateway.report().some((c) => c.endpoint === endpoint)
      ) && database.repository.sync.jobs().length === 0,
      "all directory changes acknowledged",
    );
    expect(
      gateway.syncedCodes.length > 0,
      "sync identities by LMS code",
    );
  } finally {
    database.close();
  }
});

Deno.test("LMS academic, facilities, timetable, roster and grades work end-to-end with neutral Attendance mapping", async () => {
  const database = createDatabase(":memory:");
  try {
    const courses = new CourseService(database.repository);
    const gateway = new RecordingAttendanceGateway();
    const students = new StudentService(database.repository);
    const router = createLmsRouter(
      courses,
      new AttendanceIntegration(students, courses, gateway),
      new AuthService(database.repository),
      new MobileAttendanceIntegration(
        "http://attendance.test/v2/integration",
        "test-secret",
      ),
      new AttendanceSummaryService(courses, database.repository, gateway),
      new AdminDirectoryService(database.repository),
      students,
    );

    const login = async (username: string) => {
      const response = await router(
        new Request("http://lms.test/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ username, password: "demo123" }),
        }),
      );
      return await response.json() as { token: string };
    };
    const admin = await login("admin");
    const lecturer = await login("gv001");
    const authed = (
      token: string,
      path: string,
      method = "GET",
      body?: unknown,
    ) =>
      router(
        new Request(`http://lms.test${path}`, {
          method,
          headers: { authorization: `Bearer ${token}` },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );

    // 1. LMS giữ unitType + level riêng, nhưng ánh xạ sang Attendance chỉ gửi Unit trung tính
    const majorRes = await authed(admin.token, "/api/admin/units", "POST", {
      code: "CNTT-KTPM",
      name: "Ngành Kỹ thuật Phần mềm",
      parentCode: "CNTT",
      unitType: "major",
    });
    expect(majorRes.status === 201, "admin must create child unit");
    const storedMajor = database.repository.findUnit("CNTT-KTPM")!;
    const mappedMajor = mapLmsUnitToAttendance(storedMajor);
    expect(
      storedMajor.level === 2 &&
        storedMajor.unitType === "major" &&
        mappedMajor.externalCode === "CNTT-KTPM" &&
        !("unitType" in mappedMajor) &&
        !("level" in mappedMajor),
      "LMS keeps unitType/level internally while mapping neutrally to AttendanceUnit",
    );

    // 2. Cơ sở, Tòa nhà (duy nhất lưu GPS) & Phòng học (không lưu GPS)
    const campusRes = await authed(admin.token, "/api/admin/campuses", "POST", {
      code: "CS2",
      name: "Cơ sở 2",
    });
    const campusBody = await campusRes.json() as { data: { id: number } };
    expect(campusRes.status === 201, "admin must create campus");

    const buildingRes = await authed(
      admin.token,
      "/api/admin/buildings",
      "POST",
      {
        campusId: campusBody.data.id,
        campus: "Cơ sở 2",
        code: "C",
        name: "Tòa C",
        latitude: 11.945,
        longitude: 108.46,
        radius: 120,
        active: 1,
      },
    );
    const buildingBody = await buildingRes.json() as { data: { id: number } };
    expect(buildingRes.status === 201, "admin must create building with GPS");

    const roomRes = await authed(admin.token, "/api/admin/rooms", "POST", {
      code: "C301",
      name: "Phòng C301",
      buildingId: buildingBody.data.id,
      floor: "Tầng 3",
      capacity: 50,
    });
    const roomBody = await roomRes.json() as {
      data: { id: number; buildingId: number };
    };
    expect(
      roomRes.status === 201 &&
        !("latitude" in roomBody.data) &&
        !("longitude" in roomBody.data),
      "room must belong to building and must not store GPS",
    );

    // 3. Học kỳ, Môn học & Tín chỉ, Lớp học phần & Phân công giảng dạy
    const termRes = await authed(admin.token, "/api/admin/terms", "POST", {
      code: "2026-2027-HK3",
      name: "Học kỳ hè 2026-2027",
      academicYear: "2026-2027",
      semester: 3,
      startDate: "2027-06-20",
      endDate: "2027-08-15",
    });
    const termBody = await termRes.json() as { data: { id: number } };
    expect(termRes.status === 201, "admin must create academic term");

    const courseRes = await authed(admin.token, "/api/admin/courses", "POST", {
      code: "KTPM401",
      name: "Kiến trúc Phần mềm",
      credits: 4,
      unitCode: "CNTT-KTPM",
    });
    expect(courseRes.status === 201, "admin must create course with credits");

    const sectionRes = await authed(admin.token, "/api/admin/classes", "POST", {
      code: "KTPM401-01",
      name: "Kiến trúc Phần mềm - Nhóm 01",
      lecturerCode: "GV001",
      courseCode: "KTPM401",
      termId: termBody.data.id,
      roomId: roomBody.data.id,
      capacity: 40,
      studentCodes: ["SV001", "SV002"],
    });
    const sectionBody = await sectionRes.json() as {
      data: { class: { id: number } };
    };
    const sectionId = sectionBody.data.class.id;
    expect(sectionRes.status === 201, "admin must create course section");

    // 4. Import danh sách đăng ký học phần & phân công lại giảng viên -> sync Tag
    const importRes = await authed(
      admin.token,
      `/api/admin/classes/${sectionId}/roster/import`,
      "POST",
      { studentCodes: ["SV002", "SV003", "UNKNOWN"] },
    );
    const importBody = await importRes.json() as {
      data: {
        report: {
          importedCodes: string[];
          alreadyEnrolledCodes: string[];
          unknownCodes: string[];
        };
      };
    };
    expect(
      importRes.status === 200 &&
        importBody.data.report.importedCodes.join(",") === "SV003" &&
        importBody.data.report.alreadyEnrolledCodes.join(",") === "SV002" &&
        importBody.data.report.unknownCodes.join(",") === "UNKNOWN",
      "roster import must classify imported, existing and unknown student codes",
    );

    const reassignRes = await authed(
      admin.token,
      `/api/admin/classes/${sectionId}`,
      "PATCH",
      { lecturerCode: "GV002" },
    );
    expect(
      reassignRes.status === 200 &&
        database.repository.findClass(sectionId)?.lecturerCode === "GV002",
      "admin must reassign lecturer and sync Tag",
    );

    // 5. Thời khóa biểu & tạo phiên từ roomId (kế thừa GPS của building)
    const slotRes = await authed(
      admin.token,
      `/api/classes/${sectionId}/timetable`,
      "POST",
      {
        dayOfWeek: 3,
        startMinute: 450,
        endMinute: 600,
        roomId: roomBody.data.id,
      },
    );
    expect(slotRes.status === 201, "must create timetable slot for section");

    const gv2Login = await router(
      new Request("http://lms.test/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "gv002", password: "demo123" }),
      }),
    );
    const gv2 = await gv2Login.json() as { token: string };

    const forbiddenOldLecturer = await authed(
      lecturer.token,
      `/api/classes/${sectionId}/sessions`,
      "POST",
      {
        title: "Buổi học không còn quyền",
        roomId: roomBody.data.id,
        radius: 120,
        openAt: new Date().toISOString(),
        closeAt: new Date(Date.now() + 60_000).toISOString(),
      },
    );
    expect(
      forbiddenOldLecturer.status === 403,
      "previous lecturer must lose session creation access after reassignment",
    );

    const sessionFromRoom = await authed(
      gv2.token,
      `/api/classes/${sectionId}/sessions`,
      "POST",
      {
        title: "Buổi học phòng C301",
        roomId: roomBody.data.id,
        radius: 120,
        openAt: new Date().toISOString(),
        closeAt: new Date(Date.now() + 60_000).toISOString(),
      },
    );
    const sessionBody = await sessionFromRoom.json() as {
      session: { latitude: number; longitude: number };
    };
    expect(
      sessionFromRoom.status === 201 &&
        sessionBody.session.latitude === 11.945 &&
        sessionBody.session.longitude === 108.46,
      "session created from roomId must inherit building GPS",
    );

    // 6. Điểm chuyên cần & điểm tổng kết
    const gradeRes = await authed(
      gv2.token,
      `/api/classes/${sectionId}/grades`,
      "PUT",
      {
        grades: [
          {
            studentCode: "SV001",
            attendanceScore: 9,
            midtermScore: 8,
            finalExamScore: 8.5,
          },
        ],
      },
    );
    const gradeBody = await gradeRes.json() as {
      data: {
        students: Array<{
          code: string;
          finalScore: number | null;
          letterGrade: string | null;
        }>;
      };
    };
    const sv001Grade = gradeBody.data.students.find((s) => s.code === "SV001");
    // 0.1*9 + 0.3*8 + 0.6*8.5 = 0.9 + 2.4 + 5.1 = 8.4 -> B+
    expect(
      gradeRes.status === 200 &&
        sv001Grade?.finalScore === 8.4 &&
        sv001Grade?.letterGrade === "B+",
      "grades endpoint must calculate final score and letter grade accurately",
    );
  } finally {
    database.close();
  }
});

Deno.test("mobile student can read timetable, grades and update LMS profile", async () => {
  const database = createDatabase(":memory:");
  try {
    const courses = new CourseService(database.repository);
    const students = new StudentService(database.repository);
    const router = createLmsRouter(
      courses,
      new AttendanceIntegration(students, courses, new MockAttendanceGateway()),
      new AuthService(database.repository),
      new MobileAttendanceIntegration(
        "http://attendance.test/v2/integration",
        "test-secret",
      ),
      new AttendanceSummaryService(courses, database.repository),
      new AdminDirectoryService(database.repository),
      students,
    );

    const unauthTimetable = await router(
      new Request("http://lms.test/v0/timetable/me"),
    );
    expect(unauthTimetable.status === 401, "mobile timetable requires auth");

    const loginRes = await router(
      new Request("http://lms.test/v0/user/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "sv001", password: "demo123" }),
      }),
    );
    const { data: tokens } = await loginRes.json() as {
      data: { accessToken: string };
    };
    const headers = { authorization: `Bearer ${tokens.accessToken}` };

    const timetableRes = await router(
      new Request("http://lms.test/v0/timetable/me", { headers }),
    );
    const timetableBody = await timetableRes.json() as {
      success: boolean;
      data: Array<{ classCode: string }>;
    };
    expect(
      timetableRes.status === 200 && timetableBody.success &&
        timetableBody.data.length > 0,
      "student must receive enrolled timetable slots",
    );

    const sv2 = await router(
      new Request("http://lms.test/v0/user/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "sv002", password: "demo123" }),
      }),
    );
    const second = await sv2.json();
    const identity = await router(
      new Request("http://lms.test/v0/lms/profile/me?studentCode=SV001", {
        headers: {
          authorization: "Bearer " + second.data.accessToken,
          "x-user-code": "SV001",
        },
      }),
    );
    expect(
      identity.ok && (await identity.json()).data.code === "SV002",
      "student identity must come from the token",
    );
    const privateReport = await router(
      new Request("http://lms.test/api/classes/1/attendance-summary", {
        headers,
      }),
    );
    expect(
      privateReport.status === 401,
      "mobile credentials cannot read class reports",
    );
    const gradesRes = await router(
      new Request("http://lms.test/v0/lms/grades/me", { headers }),
    );
    const gradesBody = await gradesRes.json() as {
      success: boolean;
      data: Array<{ classCode: string; attendanceScore: number }>;
    };
    expect(
      gradesRes.status === 200 && gradesBody.success &&
        gradesBody.data.some((g) =>
          g.classCode === "INT101" && g.attendanceScore === null
        ),
      "student must receive enrolled course grades and attendance score",
    );

    const updateRes = await router(
      new Request("http://lms.test/v0/lms/profile/me", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          phone: "0912345678",
          dateOfBirth: "2005-08-15",
          programName: "Kỹ thuật Phần mềm",
        }),
      }),
    );
    const updateBody = await updateRes.json() as {
      success: boolean;
      data: { phone: string; dateOfBirth: string; programName: string };
    };
    expect(
      updateRes.status === 200 && updateBody.success &&
        updateBody.data.phone === "0912345678" &&
        updateBody.data.dateOfBirth === "2005-08-15",
      "student must update LMS profile fields",
    );
  } finally {
    database.close();
  }
});

function warningFixture(courses: CourseService) {
  const codes = courses.students(1);
  for (let i = 0; i < 4; i++) {
    const s = courses.createSession({
      classId: 1,
      buildingId: 1,
      title: String(i),
      latitude: 10,
      longitude: 106,
      radius: 100,
      openAt: "2026-01-01T00:00:00Z",
      closeAt: "2026-01-01T01:00:00Z",
      periods: 3,
    });
    const jobs = courses.repository.sync;
    jobs.finish(jobs.get("session", s.externalId)!.id, null);
  }
  return new AttendanceSummaryService(courses, courses.repository, {
    analytics({ externalIds }) {
      return Promise.resolve({
        asOf: new Date().toISOString(),
        hasMore: false,
        sessions: externalIds.map((externalId) => ({
          externalId,
          started: true,
          cancelled: false,
          finalized: true,
          revision: "1",
          size: codes.length,
        })),
        rows: externalIds.flatMap((externalId, i) =>
          codes.map((userCode) => {
            const absent = userCode === "SV005" ||
              (userCode === "SV004" && i < 3);
            return {
              externalId,
              userCode,
              absent: Number(absent),
              present: Number(!absent),
              late: 0,
              excused: 0,
              pending: 0,
              unmarked: 0,
            };
          })
        ),
      });
    },
  });
}

Deno.test("absence period thresholds trigger warning (<=20% safe limit) and exam ban (>20%) via email and app", async () => {
  // 45 tiết, 3 tiết/buổi -> tối đa 9 tiết (20%)
  expect(
    evaluateAbsenceRisk(6, 45, 3).warningStatus === "safe",
    "6/45 periods still has 3 safe periods remaining",
  );
  expect(
    evaluateAbsenceRisk(9, 45, 3).warningStatus === "warning",
    "9/45 periods reaches safe limit (not >20%) -> warning",
  );
  expect(
    evaluateAbsenceRisk(12, 45, 3).warningStatus === "exam_banned",
    "12/45 periods exceeds 20% -> exam_banned",
  );

  const sentEmails: EmailMessage[] = [];
  const fakeEmailSender: EmailSender = {
    send(message) {
      sentEmails.push(message);
      return Promise.resolve("sent");
    },
  };

  const database = createDatabase(":memory:");
  try {
    const courses = new CourseService(database.repository);
    const students = new StudentService(database.repository);
    const summaries = warningFixture(courses);
    const notifications = new NotificationService(
      database.repository,
      summaries,
      fakeEmailSender,
    );
    const router = createLmsRouter(
      courses,
      new AttendanceIntegration(students, courses, new MockAttendanceGateway()),
      new AuthService(database.repository),
      new MobileAttendanceIntegration(
        "http://attendance.test/v2/integration",
        "test-secret",
      ),
      summaries,
      new AdminDirectoryService(database.repository),
      students,
      notifications,
    );

    const loginWeb = async (username: string) => {
      const res = await router(
        new Request("http://lms.test/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ username, password: "demo123" }),
        }),
      );
      return (await res.json() as { token: string }).token;
    };

    const lecturerToken = await loginWeb("gv001");
    const dispatchRes = await router(
      new Request("http://lms.test/api/classes/1/warnings/dispatch", {
        method: "POST",
        headers: { authorization: `Bearer ${lecturerToken}` },
      }),
    );
    const dispatchBody = await dispatchRes.json() as {
      success: boolean;
      data: {
        dispatched: Array<{
          id: number;
          studentCode: string;
          type: string;
          emailStatus: string;
        }>;
        skippedCount: number;
      };
    };
    expect(
      dispatchRes.status === 200 &&
        dispatchBody.success &&
        dispatchBody.data.dispatched.some((n) =>
          n.studentCode === "SV004" && n.type === "ATTENDANCE_WARNING" &&
          n.emailStatus === "sent"
        ) &&
        dispatchBody.data.dispatched.some((n) =>
          n.studentCode === "SV005" && n.type === "EXAM_BANNED" &&
          n.emailStatus === "sent"
        ) &&
        sentEmails.length === 2,
      "dispatch must send warning (<=20%) and exam ban (>20%) via email and app",
    );

    // Chống gửi trùng khi bấm lần 2
    const secondDispatch = await router(
      new Request("http://lms.test/api/classes/1/warnings/dispatch", {
        method: "POST",
        headers: { authorization: `Bearer ${lecturerToken}` },
      }),
    );
    const secondBody = await secondDispatch.json() as {
      data: { dispatched: unknown[]; skippedCount: number };
    };
    expect(
      secondBody.data.dispatched.length === 0 &&
        secondBody.data.skippedCount === 2,
      "duplicate warnings must be skipped by default",
    );

    // Sinh viên xem thông báo trên mobile và đánh dấu đã đọc
    const svLogin = await router(
      new Request("http://lms.test/v0/user/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "sv005", password: "demo123" }),
      }),
    );
    const svToken =
      (await svLogin.json() as { data: { accessToken: string } }).data
        .accessToken;
    const svNotifRes = await router(
      new Request("http://lms.test/v0/lms/notifications/me", {
        headers: { authorization: `Bearer ${svToken}` },
      }),
    );
    const svNotifs = (await svNotifRes.json() as {
      data: Array<{ id: number; type: string; readAt: string | null }>;
    }).data;
    expect(
      svNotifs.length === 1 && svNotifs[0].type === "EXAM_BANNED" &&
        svNotifs[0].readAt === null,
      "banned student must receive EXAM_BANNED notification on mobile",
    );

    const readRes = await router(
      new Request(
        `http://lms.test/v0/lms/notifications/${svNotifs[0].id}/read`,
        {
          method: "PATCH",
          headers: { authorization: `Bearer ${svToken}` },
        },
      ),
    );
    const readBody = await readRes.json() as {
      data: { readAt: string | null };
    };
    expect(
      readRes.status === 200 && Boolean(readBody.data.readAt),
      "student must be able to mark notification as read",
    );
  } finally {
    database.close();
  }
});

Deno.test("classes follow 1-1 Tag ownership: lecturer only sees and accesses own classes", async () => {
  const database = createDatabase(":memory:");
  try {
    const courses = new CourseService(database.repository);
    const students = new StudentService(database.repository);
    const gateway = new MockAttendanceGateway();
    const integration = new AttendanceIntegration(students, courses, gateway);
    const auth = new AuthService(database.repository);
    const mobileAttendance = new MobileAttendanceIntegration(
      "http://attendance.test/v2/integration",
      "test-secret",
    );
    const summaries = new AttendanceSummaryService(
      courses,
      database.repository,
    );
    const adminDirectory = new AdminDirectoryService(database.repository);
    const router = createLmsRouter(
      courses,
      integration,
      auth,
      mobileAttendance,
      summaries,
      adminDirectory,
      students,
    );

    const loginAs = async (username: string) => {
      const res = await router(
        new Request("http://lms.test/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ username, password: "demo123" }),
        }),
      );
      return (await res.json() as { token: string }).token;
    };

    const gv1Token = await loginAs("gv001");
    const adminToken = await loginAs("admin");

    const allClasses = courses.list();
    const otherClass = allClasses.find((cls) => cls.lecturerCode !== "GV001");
    expect(
      Boolean(otherClass),
      "seed must include a class owned by another lecturer",
    );

    const gv1ListRes = await router(
      new Request("http://lms.test/api/classes", {
        headers: { authorization: `Bearer ${gv1Token}` },
      }),
    );
    const gv1Classes = await gv1ListRes.json() as Array<{
      id: number;
      lecturerCode: string;
    }>;
    expect(
      gv1ListRes.status === 200 &&
        gv1Classes.length > 0 &&
        gv1Classes.length < allClasses.length &&
        gv1Classes.every((cls) => cls.lecturerCode === "GV001"),
      "lecturer must only list classes they manage (1-1 Tag ownership)",
    );

    const adminListRes = await router(
      new Request("http://lms.test/api/classes", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    const adminClasses = await adminListRes.json() as unknown[];
    expect(
      adminListRes.status === 200 && adminClasses.length === allClasses.length,
      "admin must still list all classes",
    );

    const other = courses.createSession({
      ...sampleLesson,
      classId: otherClass!.id,
    });
    const path = "/api/integration/sessions/" + other.externalId;
    const forbiddenEndpoints = [
      { method: "GET", path },
      { method: "GET", path: path + "/records" },
      { method: "POST", path: path + "/cancel" },
      { method: "GET", path: "/api/admin/sync-jobs" },
      { method: "GET", path: `/api/classes/${otherClass!.id}` },
      { method: "GET", path: `/api/classes/${otherClass!.id}/roster` },
      { method: "GET", path: `/api/classes/${otherClass!.id}/timetable` },
      {
        method: "GET",
        path: `/api/classes/${otherClass!.id}/attendance-summary`,
      },
      { method: "GET", path: `/api/classes/${otherClass!.id}/notifications` },
      { method: "GET", path: `/api/classes/${otherClass!.id}/grades` },
      { method: "POST", path: `/api/classes/${otherClass!.id}/sessions` },
    ];
    for (const ep of forbiddenEndpoints) {
      const res = await router(
        new Request(`http://lms.test${ep.path}`, {
          method: ep.method,
          headers: { authorization: `Bearer ${gv1Token}` },
          body: ep.method === "POST" ? JSON.stringify({}) : undefined,
        }),
      );
      expect(
        res.status === 403,
        `${ep.method} ${ep.path} must return 403 for non-owner lecturer (got ${res.status})`,
      );
    }
    const lock = await router(
      new Request("http://lms.test/api/admin/users/GV001/account", {
        method: "PATCH",
        headers: { authorization: "Bearer " + adminToken },
        body: JSON.stringify({ active: false }),
      }),
    );
    const expired = await router(
      new Request("http://lms.test/api/auth/me", {
        headers: { authorization: "Bearer " + gv1Token },
      }),
    );
    expect(lock.ok && expired.status === 401, "locking must revoke sessions");
  } finally {
    database.close();
  }
});

Deno.test("scheduling recurring attendance from timetable auto-creates pre-scheduled sessions in Attendance using building GPS", async () => {
  const database = createDatabase(":memory:");
  try {
    const courses = new CourseService(database.repository);
    const students = new StudentService(database.repository);
    const gateway = new MockAttendanceGateway();
    const integration = new AttendanceIntegration(students, courses, gateway);
    const auth = new AuthService(database.repository);
    const mobileAttendance = new MobileAttendanceIntegration(
      "http://attendance.test/v2/integration",
      "test-secret",
    );
    const summaries = new AttendanceSummaryService(
      courses,
      database.repository,
    );
    const adminDirectory = new AdminDirectoryService(database.repository);
    const router = createLmsRouter(
      courses,
      integration,
      auth,
      mobileAttendance,
      summaries,
      adminDirectory,
      students,
    );

    const loginAs = async (username: string) => {
      const res = await router(
        new Request("http://lms.test/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ username, password: "demo123" }),
        }),
      );
      return (await res.json() as { token: string }).token;
    };

    const gv1Token = await loginAs("gv001");
    const gv2Token = await loginAs("gv002");

    const slot = courses.listTimetable().find((s) =>
      s.lecturerCode === "GV001"
    );
    if (!slot) throw new Error("seed must have a GV001 timetable slot");
    const gv1Class = courses.find(slot.classId);
    expect(Boolean(gv1Class), "GV001 class must exist");
    const expectedBuilding = courses.building(slot.buildingId!);
    expect(
      Boolean(expectedBuilding),
      "timetable slot must resolve to a GPS building",
    );

    // Non-owner lecturer cannot schedule
    const forbiddenRes = await router(
      new Request(
        `http://lms.test/api/classes/${
          gv1Class!.id
        }/timetable/${slot.id}/schedule-sessions`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${gv2Token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            startDate: "2026-12-21",
            weeks: 3,
            openTime: "07:30",
            closeTime: "08:00",
          }),
        },
      ),
    );
    expect(forbiddenRes.status === 403, "non-owner lecturer must get 403");

    // Owner schedules 3 consecutive weekly sessions
    const scheduleRes = await router(
      new Request(
        `http://lms.test/api/classes/${
          gv1Class!.id
        }/timetable/${slot.id}/schedule-sessions`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${gv1Token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            startDate: "2026-12-21",
            weeks: 3,
            openTime: "07:30",
            closeTime: "08:00",
            timezoneOffsetMinutes: -420,
          }),
        },
      ),
    );
    const scheduleBody = await scheduleRes.json() as {
      success: boolean;
      data: {
        created: Array<{
          session: {
            externalId: string;
            latitude: number;
            longitude: number;
            openAt: string;
            closeAt: string;
          };
          attendance: { externalId: string; status: string };
        }>;
        skippedCount: number;
        building: { id: number; latitude: number; longitude: number };
      };
    };
    expect(
      scheduleRes.status === 201 &&
        scheduleBody.success &&
        scheduleBody.data.created.length === 3 &&
        scheduleBody.data.skippedCount === 0,
      "must create 3 weekly pre-scheduled sessions",
    );
    for (const item of scheduleBody.data.created) {
      expect(
        item.session.latitude === expectedBuilding!.latitude &&
          item.session.longitude === expectedBuilding!.longitude,
        "each scheduled session must inherit building GPS coordinates",
      );
      expect(
        item.attendance.externalId === item.session.externalId,
        "each scheduled session must be pushed to Attendance",
      );
    }

    // Re-running same schedule skips duplicates
    const dupRes = await router(
      new Request(
        `http://lms.test/api/classes/${
          gv1Class!.id
        }/timetable/${slot.id}/schedule-sessions`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${gv1Token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            startDate: "2026-12-21",
            weeks: 3,
            openTime: "07:30",
            closeTime: "08:00",
            timezoneOffsetMinutes: -420,
          }),
        },
      ),
    );
    const dupBody = await dupRes.json() as {
      data: { created: unknown[]; skippedCount: number };
    };
    expect(
      dupRes.status === 200 &&
        dupBody.data.created.length === 0 &&
        dupBody.data.skippedCount === 3,
      "re-scheduling the same dates must skip already created sessions",
    );

    // Owner can list scheduled sessions for the class
    const listRes = await router(
      new Request(`http://lms.test/api/classes/${gv1Class!.id}/sessions`, {
        headers: { authorization: `Bearer ${gv1Token}` },
      }),
    );
    const listBody = await listRes.json() as {
      success: boolean;
      data: Array<{ externalId: string }>;
    };
    expect(
      listRes.status === 200 && listBody.success && listBody.data.length >= 3,
      "owner must be able to list scheduled sessions for class",
    );
  } finally {
    database.close();
  }
});

Deno.test("notifications push in real time via Long Polling and SSE, and SmtpEmailSender talks SMTP (MailHog)", async () => {
  // 1. Test SmtpEmailSender với mock TCP SMTP server (giống MailHog)
  const listener = Deno.listen({ hostname: "127.0.0.1", port: 0 });
  const smtpPort = (listener.addr as Deno.NetAddr).port;
  let receivedData = "";
  const serverTask = (async () => {
    const conn = await listener.accept();
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    const send = (line: string) => conn.write(enc.encode(`${line}\r\n`));
    await send("220 mailhog.local ESMTP");
    const buf = new Uint8Array(4096);
    let inData = false;
    while (true) {
      const n = await conn.read(buf);
      if (n === null) break;
      const chunk = dec.decode(buf.subarray(0, n));
      if (inData) {
        receivedData += chunk;
        if (receivedData.includes("\r\n.\r\n")) {
          inData = false;
          await send("250 Ok: queued");
        }
        continue;
      }
      if (chunk.startsWith("EHLO")) {
        await send("250-mailhog.local\r\n250 PIPELINING");
      } else if (chunk.startsWith("MAIL FROM")) await send("250 Ok");
      else if (chunk.startsWith("RCPT TO")) await send("250 Ok");
      else if (chunk.startsWith("DATA")) {
        inData = true;
        await send("354 End data with <CR><LF>.<CR><LF>");
      } else if (chunk.startsWith("QUIT")) {
        await send("221 Bye");
        break;
      }
    }
    conn.close();
    listener.close();
  })();

  const smtpSender = new SmtpEmailSender({
    host: "127.0.0.1",
    port: smtpPort,
    from: "no-reply@dlu.edu.vn",
  });
  const delivery = await smtpSender.send({
    to: "sv005@dlu.edu.vn",
    subject: "[DLU LMS] Cảnh cáo chuyên cần",
    text: "Bạn đã nghỉ quá số tiết an toàn.",
  });
  await serverTask;
  expect(
    delivery === "sent" && receivedData.includes("Subject: =?UTF-8?B?"),
    "SmtpEmailSender must deliver UTF-8 email over SMTP",
  );

  // 2. Test Long Polling + SSE nhận thông báo tức thì khi giảng viên gửi cảnh cáo
  const database = createDatabase(":memory:");
  try {
    const courses = new CourseService(database.repository);
    const students = new StudentService(database.repository);
    const summaries = warningFixture(courses);
    const notifications = new NotificationService(
      database.repository,
      summaries,
      { send: () => Promise.resolve("sent") },
    );
    const router = createLmsRouter(
      courses,
      new AttendanceIntegration(students, courses, new MockAttendanceGateway()),
      new AuthService(database.repository),
      new MobileAttendanceIntegration(
        "http://attendance.test/v2/integration",
        "test-secret",
      ),
      summaries,
      new AdminDirectoryService(database.repository),
      students,
      notifications,
    );

    const gvLogin = await router(
      new Request("http://lms.test/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "gv001", password: "demo123" }),
      }),
    );
    const gvToken = (await gvLogin.json() as { token: string }).token;

    const svLogin = await router(
      new Request("http://lms.test/v0/user/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "sv005", password: "demo123" }),
      }),
    );
    const svToken =
      (await svLogin.json() as { data: { accessToken: string } }).data
        .accessToken;

    // Mở Long Polling trước khi giảng viên bấm gửi cảnh cáo
    const pollPromise = router(
      new Request(
        "http://lms.test/v0/lms/notifications/poll?afterId=0&timeout=5000",
        { headers: { authorization: `Bearer ${svToken}` } },
      ),
    );

    // Mở SSE stream song song
    const sseAbort = new AbortController();
    const sseRes = await router(
      new Request("http://lms.test/v0/lms/notifications/stream", {
        headers: { authorization: `Bearer ${svToken}` },
        signal: sseAbort.signal,
      }),
    );
    expect(
      sseRes.status === 200 &&
        (sseRes.headers.get("content-type") ?? "").includes(
          "text/event-stream",
        ),
      "SSE endpoint must return text/event-stream",
    );
    const sseReader = sseRes.body!.getReader();
    const dec = new TextDecoder();
    const firstChunk = dec.decode((await sseReader.read()).value);
    expect(
      firstChunk.includes("event: connected"),
      "SSE stream must emit connected event",
    );

    // Giảng viên bấm gửi cảnh cáo -> kích hoạt cả Long Polling & SSE
    const dispatchRes = await router(
      new Request("http://lms.test/api/classes/1/warnings/dispatch", {
        method: "POST",
        headers: { authorization: `Bearer ${gvToken}` },
      }),
    );
    expect(dispatchRes.status === 200, "dispatch warnings must succeed");

    const pollRes = await pollPromise;
    const pollBody = await pollRes.json() as {
      success: boolean;
      data: {
        items: Array<{ studentCode: string; type: string }>;
        latestId: number;
      };
    };
    expect(
      pollRes.status === 200 &&
        pollBody.success &&
        pollBody.data.items.length === 1 &&
        pollBody.data.items[0].studentCode === "SV005",
      "Long polling must wake up immediately with the dispatched notification",
    );

    const sseEventChunk = dec.decode((await sseReader.read()).value);
    expect(
      sseEventChunk.includes("event: notification") &&
        sseEventChunk.includes("SV005"),
      "SSE stream must push the dispatched notification in real time",
    );

    sseAbort.abort();
    await sseReader.cancel();
  } finally {
    database.close();
  }
});

const sampleLesson = {
  classId: 1,
  title: "Học",
  buildingId: 1,
  latitude: 11,
  longitude: 108,
  radius: 50,
  openAt: "2026-01-01T00:00:00Z",
  closeAt: "2026-01-01T01:00:00Z",
  periods: 2,
};
Deno.test("roster and pending session survive restart and reconcile lost POST response", async () => {
  Deno.mkdirSync(".test-data", { recursive: true });
  const path = Deno.makeTempFileSync({ dir: ".test-data" });
  let db = createDatabase(path);
  try {
    const session = db.repository.createSession(sampleLesson);
    const codes = db.repository.listStudentCodes(1);
    let posts = 0;
    const gateway = new MockAttendanceGateway();
    gateway.createSession = async (input) => {
      posts++;
      expect(
        input.participantCodes.length === codes.length,
        "preserve roster snapshot",
      );
      throw new AttendanceApiError("timeout", null, "TIMEOUT", true);
    };
    const worker = () =>
      new AttendanceIntegration(
        new StudentService(db.repository),
        new CourseService(db.repository),
        gateway,
      );
    await worker().drain();
    db.repository.removeEnrollment(1, codes[0]);
    db.close();
    db = createDatabase(path);
    expect(
      !db.repository.listStudentCodes(1).includes(codes[0]),
      "seed must not restore a withdrawal",
    );
    expect(
      db.repository.listSessionsByClass(1)[0].buildingId ===
        sampleLesson.buildingId,
      "scheduled notifications require the original building after restart",
    );
    const store = db.repository.sync;
    const job = store.get("session", session.externalId)!;
    expect(
      job.attempts === 1 && job.state === "PENDING",
      "retry must be durable",
    );
    gateway.getSession = async (externalId) => ({
      ...sampleLesson,
      externalId,
      status: "closed",
      participantCount: codes.length,
      finalized: true,
    });
    store.retry(job.id);
    await worker().drain();
    expect(
      posts === 1 && !store.jobs().length,
      "A05 must prevent duplicate POST",
    );
  } finally {
    db.close();
    Deno.removeSync(path);
  }
});

Deno.test("101 sessions, paginated records, excused, late enrollment and incomplete report", async () => {
  const db = createDatabase(":memory:");
  try {
    const courses = new CourseService(db.repository);
    const roster = db.repository.listUsers().filter((u) => u.role === "student")
      .slice(0, 7).map((u) => u.code);
    db.repository.replaceEnrollments(1, roster);
    const sessions = Array.from(
      { length: 101 },
      (_, id) => ({
        ...sampleLesson,
        id,
        externalId: String(id),
        createdAt: sampleLesson.openAt,
        participantCodes: roster.slice(0, id === 100 ? 7 : 6),
      }),
    );
    courses.listSessions = () => sessions;
    let missing = false;
    const pages: number[] = [];
    const service = new AttendanceSummaryService(courses, db.repository, {
      analytics: async ({ externalIds, skip, scope }) => {
        expect(
          scope === "finalized" && externalIds.length <= 100,
          "bounded query",
        );
        const rows = externalIds.flatMap((id) =>
          sessions[+id].participantCodes.map((userCode) => {
            const key = userCode !== roster[0] || +id >= 11
              ? "excused"
              : +id < 8
              ? "present"
              : +id < 10
              ? "late"
              : "absent";
            return {
              externalId: id,
              userCode,
              present: 0,
              late: 0,
              absent: 0,
              excused: 0,
              pending: 0,
              unmarked: 0,
              [key]: 1,
            };
          })
        );
        if (missing) rows.pop();
        const page = rows.slice(skip, skip + 500);
        pages.push(page.length);
        return {
          asOf: sampleLesson.closeAt,
          hasMore: skip + 500 < rows.length,
          rows: page,
          sessions: externalIds.map((externalId) => ({
            externalId,
            started: true,
            finalized: true,
            cancelled: false,
            size: sessions[+externalId].participantCodes.length,
            revision: "1",
          })),
        };
      },
    });
    const summary = (await service.getByClassId(1))!;
    const row = summary.students.find((s) => s.code === roster[0])!;
    expect(
      pages.join() === "500,100,7" && row.attendanceRate === 90.9 &&
        row.absentPeriods === 2,
      "sum eligible marks, use actual periods",
    );
    const late = summary.students.find((s) => s.code === roster[6])!;
    expect(
      late.lessons.length === 1 && late.attendanceRate === null &&
        late.attendanceScore === null,
      "no invented absences",
    );
    courses.listSessions = () => sessions.slice(0, 12);
    const twelve = (await service.getByClassId(1))!.students.find((s) =>
      s.code === roster[0]
    )!;
    expect(
      twelve.rawAttendanceRate === 83.3 && twelve.attendanceRate === 90.9 &&
        twelve.excusedCount === 1 &&
        Math.round(1000 * twelve.attendedCount / twelve.lessons.length) / 10 ===
          83.3,
      "12 lessons, distinct denominators",
    );
    missing = true;
    let failed = false;
    try {
      await service.saveGrades(1, [{
        studentCode: roster[0],
        midtermScore: 8,
      }]);
    } catch (e) {
      failed = String(e).includes("LMS_REPORT_INCOMPLETE");
    }
    expect(
      failed && !db.repository.listClassGrades(1).length,
      "incomplete records must block writes",
    );
  } finally {
    db.close();
  }
});

Deno.test("outbox distinguishes permanent errors, retries transfer and rejects stale acknowledgements", async () => {
  const db = createDatabase(":memory:");
  try {
    const repo = db.repository;
    const directory = new AdminDirectoryService(repo);
    const courses = new CourseService(repo);
    const gateway = new RecordingAttendanceGateway();
    const worker = new AttendanceIntegration(
      new StudentService(repo),
      courses,
      gateway,
    );
    const student = courses.students(1).find((code) =>
      !courses.students(2).includes(code)
    )!;
    directory.transfer(1, 2, student);
    expect(
      !courses.students(1).includes(student) &&
        courses.students(2).includes(student) &&
        repo.sync.history(2).length === 1,
      "transfer must change both rosters and record history",
    );
    const before = repo.sync.get("class", "1")!;
    repo.replaceEnrollments(1, courses.students(1));
    repo.sync.finish(before.id, null);
    expect(
      repo.sync.get("class", "1")?.state === "PENDING",
      "old ACK must not mark the new roster as synced",
    );
    const send = gateway.syncTags.bind(gateway);
    gateway.syncTags = async () => {
      throw new AttendanceApiError("invalid", 422, "INVALID_TAG", false);
    };
    await worker.drain();
    const jobs = repo.sync.jobs();
    expect(
      jobs.length === 2 &&
        jobs.every((job) =>
          job.state === "FAILED" && job.error === "INVALID_TAG"
        ),
      "422 needs manual retry",
    );
    gateway.syncTags = send;
    for (const job of jobs) repo.sync.retry(job.id);
    await worker.drain();
    expect(!repo.sync.jobs().length, "manual retry must drain both classes");
  } finally {
    db.close();
  }
});

Deno.test("legacy grades require explicit confirmation and legacy warnings stay quarantined", async () => {
  Deno.mkdirSync(".test-data", { recursive: true });
  const path = Deno.makeTempFileSync({ dir: ".test-data" });
  let db = createDatabase(path);
  try {
    const studentCode = db.repository.listStudentCodes(1)[0];
    db.repository.upsertClassGrade({
      classId: 1,
      studentCode,
      attendanceScore: 8,
      midtermScore: 7,
      finalExamScore: 9,
      finalScore: 8.3,
      letterGrade: "B+",
      note: "manual",
      updatedAt: new Date().toISOString(),
    });
    db.repository.createNotification({
      classId: 1,
      studentCode,
      type: "EXAM_BANNED",
      title: "old",
      message: "old",
      absentPeriods: 12,
      totalPeriods: 45,
      absentRate: 26.7,
      emailTo: null,
      emailStatus: "simulated",
    });
    db.close();
    const legacy = new DatabaseSync(path);
    try {
      legacy.exec(
        "ALTER TABLE class_grades DROP COLUMN verified; ALTER TABLE lms_notifications DROP COLUMN verified;",
      );
    } finally {
      legacy.close();
    }
    db = createDatabase(path);
    const repo = db.repository;
    const summaries = new AttendanceSummaryService(new CourseService(repo));
    const original = (await summaries.getByClassId(1))!.students.find((s) =>
      s.code === studentCode
    )!;
    expect(
      original.needsVerification && original.manualAttendanceScore === 8 &&
        original.finalScore === null &&
        !repo.listNotificationsByStudent(studentCode).length &&
        repo.sync.review().length === 2,
      "quarantine legacy rows without losing manual score",
    );
    let blocked = false;
    try {
      await summaries.saveGrades(1, [{ studentCode, attendanceScore: 0 }]);
    } catch {
      blocked = true;
    }
    expect(blocked, "must not silently overwrite old grades");
    const verified =
      (await summaries.saveGrades(1, [{ studentCode, confirmPrevious: true }]))
        .students.find((s) => s.code === studentCode)!;
    expect(
      !verified.needsVerification && verified.attendanceScore === 8 &&
        verified.note === "manual" && repo.sync.review().length === 1,
      "explicit confirmation preserves manual entries",
    );
  } finally {
    db.close();
    Deno.removeSync(path);
  }
});

Deno.test("registration rejects mismatched Attendance user or grants", async () => {
  for (const mismatch of [{ code: "OTHER" }, { userId: 22 }, { grants: [] }]) {
    const data = { code: "SV001", userId: 10, grants: demoGrants.checkIn };
    const db = createDatabase(":memory:");
    let written = false;
    const gateway = new RealAttendanceGateway(
      new AttendanceHttpClient({
        baseUrl: "https://attendance.test/v2/integration",
        apiKey: "test",
        fetcher: (_url, options) => {
          const isWrite = options?.method === "PUT";
          if (isWrite) written = true;
          const result = !written
            ? { ...data, grants: [] }
            : isWrite
            ? data
            : { ...data, ...mismatch };
          return Promise.resolve(
            Response.json({ success: true, data: result }),
          );
        },
      }),
    );
    let rejected = false;
    try {
      const integration = new AttendanceIntegration(
        new StudentService(db.repository),
        new CourseService(db.repository),
        gateway,
      );
      await integration.setPermissions(
        db.repository.findUser("SV001")!,
        demoGrants.checkIn,
      );
    } catch {
      rejected = true;
    }
    db.close();
    expect(written && rejected, "invalid confirmation must fail");
  }
});
