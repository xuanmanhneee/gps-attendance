import {
  AttendanceApiError,
  AttendanceHttpClient,
  createAttendanceHttpClientFromEnv,
} from "./attendance-client.ts";
import type { AttendanceUser } from "./lms-role.mapper.ts";
import type { AttendanceUnit } from "./lms-unit.mapper.ts";
import type { AttendanceTag } from "./lms-course.mapper.ts";
import type { AttendanceSessionInput } from "./lms-session.mapper.ts";

export interface IntegrationCallReport {
  endpoint: string;
  source: "attendance" | "mock";
  ok: boolean;
  message?: string;
  at: string;
}

export interface AttendanceSyncResult {
  created: number;
  updated: number;
  unchanged: number;
  failed: Array<{ key: string; code: string; message: string }>;
}

export interface AttendanceSessionView {
  syncState?: "PENDING" | "FAILED" | "SYNCED";
  externalId: string;
  title?: string;
  status: "pending" | "open" | "closed" | "cancelled";
  openAt?: string;
  closeAt?: string;
  participantCount: number;
  finalized: boolean;
}

export interface AttendanceRecordsView {
  externalId: string;
  finalized: boolean;
  records: Array<{
    code: string;
    fullname: string;
    status: "absent" | "present" | "late" | "excused";
    checkedInAt: string | null;
  }>;
}

export type Mark =
  | "present"
  | "absent"
  | "late"
  | "excused"
  | "pending"
  | "unmarked";
export interface ReportPage {
  asOf: string;
  hasMore: boolean;
  sessions: Array<
    {
      externalId: string;
      revision: string;
      size: number | null;
      cancelled: boolean;
      started: boolean;
      finalized: boolean;
    }
  >;
  rows: Array<{ externalId: string; userCode: string } & Record<Mark, number>>;
}
export interface ReportInput {
  organizerCode: string;
  externalIds: string[];
  scope: "all" | "finalized";
  skip: number;
}
export interface AttendanceGateway {
  analytics(input: ReportInput): Promise<ReportPage>;
  syncUnits(units: AttendanceUnit[]): Promise<AttendanceSyncResult>;
  syncUsers(users: AttendanceUser[]): Promise<AttendanceSyncResult>;
  syncTags(tags: AttendanceTag[]): Promise<AttendanceSyncResult>;
  createSession(input: AttendanceSessionInput): Promise<AttendanceSessionView>;
  getSession(externalId: string): Promise<AttendanceSessionView>;
  getRecords(externalId: string): Promise<AttendanceRecordsView>;
  cancelSession(externalId: string): Promise<AttendanceSessionView>;
  report(): IntegrationCallReport[];
}

export class RealAttendanceGateway implements AttendanceGateway {
  private readonly calls: IntegrationCallReport[] = [];

  constructor(
    private readonly client: AttendanceHttpClient =
      createAttendanceHttpClientFromEnv(),
  ) {}

  private async call<T>(
    endpoint: string,
    path: string,
    options?: RequestInit,
  ): Promise<T> {
    const at = new Date().toISOString();
    try {
      const value = await this.client.request<T>(path, options);
      this.record({ endpoint, source: "attendance", ok: true, at });
      return value;
    } catch (error) {
      this.record({
        endpoint,
        source: "attendance",
        ok: false,
        at,
        message: error instanceof AttendanceApiError
          ? error.code
          : "INTEGRATION_REQUEST_FAILED",
      });
      throw error;
    }
  }
  analytics(input: ReportInput) {
    return this.call<ReportPage>("POST /analytics/query", "/analytics/query", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }
  syncUnits(units: AttendanceUnit[]) {
    return this.call<AttendanceSyncResult>("PUT /units", "/units", {
      method: "PUT",
      body: JSON.stringify({ units }),
    });
  }
  syncUsers(users: AttendanceUser[]) {
    return this.call<AttendanceSyncResult>("PUT /users", "/users", {
      method: "PUT",
      body: JSON.stringify({ users }),
    });
  }
  syncTags(tags: AttendanceTag[]) {
    return this.call<AttendanceSyncResult>("PUT /tags", "/tags", {
      method: "PUT",
      body: JSON.stringify({ tags }),
    });
  }
  createSession(input: AttendanceSessionInput) {
    return this.call<AttendanceSessionView>("POST /sessions", "/sessions", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }
  getSession(externalId: string) {
    return this.call<AttendanceSessionView>(
      "GET /sessions/{externalId}",
      `/sessions/${encodeURIComponent(externalId)}`,
    );
  }
  getRecords(externalId: string) {
    return this.call<AttendanceRecordsView>(
      "GET /sessions/{externalId}/records",
      `/sessions/${encodeURIComponent(externalId)}/records`,
    );
  }
  cancelSession(externalId: string) {
    return this.call<AttendanceSessionView>(
      "POST /sessions/{externalId}/cancel",
      `/sessions/${encodeURIComponent(externalId)}/cancel`,
      { method: "POST" },
    );
  }
  report() {
    return [...this.calls];
  }
  private record(call: IntegrationCallReport) {
    this.calls.push(call);
    if (this.calls.length > 200) this.calls.shift();
  }
}
