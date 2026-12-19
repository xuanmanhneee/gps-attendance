import { seedDemoPermissions } from "../integration/seed-demo-permissions.ts";
import { demoGrants } from "../database/demo-grants.ts";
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
import { AttendanceHttpClient } from "../integration/attendance-client.ts";
import assert from "node:assert/strict";

const { url, key } = JSON.parse(Deno.env.get("SDK_FIXTURE")!);
assert.equal(new URL(url).hostname, "127.0.0.1");
const baseUrl = url + "/v2/integration";
const client = new AttendanceHttpClient({
  baseUrl,
  apiKey: key,
  fetcher: (target, options) => {
    const headers = new Headers(options?.headers);
    if (String(target).endsWith("/users")) {
      for (const u of JSON.parse(String(options?.body)).users) {
        assert.deepEqual(Object.keys(u).sort(), [
          "code",
          "fullname",
          "unitCode",
        ]);
      }
    }
    if (String(target).endsWith("/permissions") && options?.method === "PUT") {
      assert.deepEqual(Object.keys(JSON.parse(String(options.body))).sort(), [
        "grants",
        "mode",
      ]);
    }
    headers.set("x-forwarded-proto", "https");
    return fetch(target, { ...options, headers });
  },
});
const database = createDatabase(":memory:");
try {
  const repo = database.repository;
  const courses = new CourseService(repo), students = new StudentService(repo);
  const integration = new AttendanceIntegration(
    students,
    courses,
    new RealAttendanceGateway(client),
  );
  const router = createLmsRouter(
    courses,
    integration,
    new AuthService(repo),
    new MobileAttendanceIntegration(baseUrl, key),
    new AttendanceSummaryService(courses),
    new AdminDirectoryService(repo),
    students,
  );
  const post = (path: string, body: unknown, token = "") =>
    router(
      new Request("http://lms.test/api/" + path, {
        method: "POST",
        headers: { authorization: "Bearer " + token },
        body: JSON.stringify(body),
      }),
    );
  const login =
    await (await post("auth/login", { username: "admin", password: "demo123" }))
      .json();
  const grants = [...demoGrants.checkIn, {
    permission: "session.read" as const,
    scope: "own" as const,
  }];
  const code = "SV-REGISTER";
  const result = await post("admin/users", {
    code,
    fullname: "Sinh viên thử",
    role: "student",
    unitCode: repo.findUser("SV001")!.unitCode,
    username: "sv.register",
    password: "demo1234",
  }, login.token);
  assert.equal(result.status, 201);
  const { data } = await result.json();
  assert.equal(data.sync, "SYNCED");
  assert.equal(data.attendance.code, code);
  assert.deepEqual(data.attendance.grants, []);
  const saved = await router(
    new Request("http://lms.test/api/admin/attendance-permissions", {
      method: "PUT",
      headers: { authorization: "Bearer " + login.token },
      body: JSON.stringify({ code, grants }),
    }),
  );
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).data.grants, grants);
  assert.equal(await seedDemoPermissions(integration, repo), 24);
  await integration.setPermissions(repo.findUser("SV020")!, []);
  assert.equal(await seedDemoPermissions(integration, repo), 0);
  assert.deepEqual(
    (await integration.attendance.permissions("SV020"))?.grants,
    [],
  );
  await integration.sync();
  const identities = [];
  for (const id of [code, "SV001", "GV001", "ADMIN"]) {
    const expected = id === code
      ? grants
      : id === "SV001"
      ? demoGrants.checkIn
      : id === "GV001"
      ? demoGrants.manageSessions
      : demoGrants.reports;
    const confirmed = await integration.attendance.permissions(id);
    assert.ok(confirmed);
    assert.deepEqual(confirmed.grants, expected);
    assert.deepEqual(
      confirmed,
      await client.request("/users/" + id + "/permissions"),
    );
    identities.push(confirmed);
  }
  assert.equal(new Set(identities.map((i) => i.userId)).size, 4);
  console.log(JSON.stringify(identities));
} finally {
  database.close();
}
