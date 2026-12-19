import type { PermissionGrant } from "../integration/attendance-grants.ts";
import type {
  AttendanceGateway,
  AttendanceSessionView,
  IntegrationCallReport,
  ReportInput,
  ReportPage,
} from "../integration/attendance.gateway.ts";
import type { AttendanceUser } from "../integration/attendance-grants.ts";
import type { AttendanceUnit } from "../integration/lms-unit.mapper.ts";
import type { AttendanceTag } from "../integration/lms-course.mapper.ts";
import type { AttendanceSessionInput } from "../integration/lms-session.mapper.ts";
export class MockAttendanceGateway implements AttendanceGateway {
  register(code: string, grants: PermissionGrant[]) {
    return Promise.resolve({ userId: 1, code, grants });
  }
  analytics(input: ReportInput): Promise<ReportPage> {
    return Promise.resolve({
      asOf: new Date().toISOString(),
      hasMore: false,
      rows: [],
      sessions: input.externalIds.map((externalId) => ({
        externalId,
        revision: "live",
        size: null,
        cancelled: false,
        started: false,
        finalized: false,
      })),
    });
  }
  private readonly sessions = new Map<
    string,
    {
      status: AttendanceSessionView["status"];
      participantCount: number;
      finalized: boolean;
    }
  >();
  private readonly calls: IntegrationCallReport[] = [];
  private record(endpoint: string) {
    this.calls.push({
      endpoint,
      source: "mock",
      ok: true,
      at: new Date().toISOString(),
      message: "Mock Attendance gateway used",
    });
    if (this.calls.length > 200) this.calls.shift();
  }
  syncUnits(units: AttendanceUnit[]) {
    this.record("PUT /units");
    return Promise.resolve({
      created: units.length,
      updated: 0,
      unchanged: 0,
      failed: [],
    });
  }
  syncUsers(users: AttendanceUser[]) {
    this.record("PUT /users");
    return Promise.resolve({
      created: users.length,
      updated: 0,
      unchanged: 0,
      failed: [],
    });
  }
  syncTags(tags: AttendanceTag[]) {
    this.record("PUT /tags");
    return Promise.resolve({
      created: tags.length,
      updated: 0,
      unchanged: 0,
      failed: [],
    });
  }
  createSession(input: AttendanceSessionInput) {
    this.record("POST /sessions");
    this.sessions.set(input.externalId, {
      status: "pending",
      participantCount: input.participantCodes.length,
      finalized: false,
    });
    return Promise.resolve(this.get(input.externalId));
  }
  getSession(externalId: string) {
    this.record("GET /sessions/{externalId}");
    return Promise.resolve(this.get(externalId));
  }
  getRecords(externalId: string) {
    this.record("GET /sessions/{externalId}/records");
    return Promise.resolve({
      externalId,
      finalized: this.sessions.get(externalId)?.finalized ?? false,
      records: [],
    });
  }
  cancelSession(externalId: string) {
    this.record("POST /sessions/{externalId}/cancel");
    const session = this.sessions.get(externalId);
    if (session) session.status = "cancelled";
    return Promise.resolve(this.get(externalId));
  }
  report() {
    return [...this.calls];
  }
  private get(externalId: string): AttendanceSessionView {
    return {
      externalId,
      ...(this.sessions.get(externalId) ??
        { status: "pending", participantCount: 0, finalized: false }),
    };
  }
}
