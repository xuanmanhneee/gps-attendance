import { AttendanceApiError } from "./attendance-client.ts";
import type { SyncJob } from "../database/sync-store.ts";
import type { CourseService } from "../courses/course.service.ts";
import type { StudentService } from "../students/student.service.ts";
import type {
  LmsClass,
  LmsSession,
  LmsUser,
} from "../database/lms.repository.ts";
import type {
  AttendanceGateway,
  AttendanceRecordsView,
  AttendanceSessionView,
  AttendanceSyncResult,
  IntegrationCallReport,
} from "./attendance.gateway.ts";
import {
  editable,
  grantKey,
  mapLmsUserToAttendance,
  type PermissionGrant,
  sameGrants,
  validSelection,
} from "./attendance-grants.ts";
import { mapLmsUnitToAttendance } from "./lms-unit.mapper.ts";
import { mapLmsCourseToAttendanceTag } from "./lms-course.mapper.ts";
import { mapLmsSessionToAttendance } from "./lms-session.mapper.ts";

interface AttendanceDirectorySync {
  units: AttendanceSyncResult;
  users: AttendanceSyncResult;
  tags: AttendanceSyncResult;
}

export class AttendanceIntegration {
  constructor(
    private readonly students: StudentService,
    private readonly courses: CourseService,
    readonly attendance: AttendanceGateway,
  ) {}
  async sync(): Promise<
    AttendanceDirectorySync & { report: IntegrationCallReport[] }
  > {
    const units = this.ensureSynced(
      await this.attendance.syncUnits(
        this.students.units().map(mapLmsUnitToAttendance),
      ),
    );
    const users = await this.syncUsers(this.courses.repository.listUsers());
    const tags = this.ensureSynced(
      await this.attendance.syncTags(
        this.courses.list().map((course) =>
          mapLmsCourseToAttendanceTag(
            course,
            this.courses.students(course.id),
          )
        ),
      ),
    );
    return { units, users, tags, report: this.report() };
  }
  async syncUnits(): Promise<AttendanceSyncResult> {
    return this.ensureSynced(
      await this.attendance.syncUnits(
        this.students.units().map(mapLmsUnitToAttendance),
      ),
    );
  }
  private async syncUsers(users: LmsUser[]) {
    return this.ensureSynced(
      await this.attendance.syncUsers(users.map(mapLmsUserToAttendance)),
    );
  }
  async permissions() {
    const users = this.courses.repository.listUsers();
    const rows = [];
    const batchSize = 8;
    for (let i = 0; i < users.length; i += batchSize) {
      rows.push(
        ...await Promise.all(
          users.slice(i, i + batchSize).map(async ({ code, fullname }) => {
            const current = await this.attendance.permissions(code);
            return {
              code,
              fullname,
              userId: current?.userId ?? null,
              grants: current?.grants ?? [],
            };
          }),
        ),
      );
    }
    return rows;
  }
  async setPermissions(
    user: LmsUser,
    grants: PermissionGrant[],
    creating = false,
    original?: PermissionGrant[],
  ) {
    if (!validSelection(grants)) throw new Error("Invalid LMS permissions");
    const code = user.code;
    let current = await this.attendance.permissions(code);
    if (!current && original?.length) return null;
    if (!current) {
      await this.syncUnits();
      await this.syncUsers([user]);
      current = await this.attendance.permissions(code);
    }
    if (!current) throw new Error("Chưa đồng bộ người dùng");
    if (original && !sameGrants(original, current.grants)) return null;
    const existing = current.grants.filter(editable);
    const wanted = new Set(grants.map(grantKey));
    const remove = creating
      ? []
      : existing.filter((g) => !wanted.has(grantKey(g)));
    const previous = new Set(existing.map(grantKey));
    const add = grants.filter((g) => !previous.has(grantKey(g)));
    if (!remove.length && !add.length) return current;
    if (remove.length) {
      await this.attendance.changePermissions(code, "revoke", remove);
    }
    if (add.length) await this.attendance.changePermissions(code, "grant", add);
    const saved = await this.attendance.permissions(code);
    const expected = creating ? [...existing, ...add] : grants;
    if (
      saved?.userId !== current.userId ||
      !sameGrants(expected, saved.grants.filter(editable))
    ) {
      throw new Error("Attendance chưa xác nhận đúng mã và quyền");
    }
    return saved;
  }
  private organizer(key: string) {
    const session = this.courses.repository.sync.get("session", key);
    const subject = session && JSON.parse(session.payload).organizerCode ||
      this.courses.repository.sessionOwner(key)?.organizerCode;
    if (!subject) throw new Error("Missing session organizer");
    return subject;
  }
  private readonly syncedUsers = new Map<string, string>();
  private running?: Promise<void>;
  async drain() {
    if (this.running) await this.running;
    if (!this.running) {
      this.running = this.process().finally(() => {
        this.running = undefined;
      });
    }
    return this.running;
  }
  private async process() {
    const store = this.courses.repository.sync;
    for (const job of store.jobs()) {
      if (
        job.kind === "cancel" &&
        store.get("session", job.key)?.state === "PENDING"
      ) continue;
      if (
        job.state === "FAILED" || job.retryAt > Date.now() ||
        store.get(job.kind, job.key)?.id !== job.id
      ) continue;
      try {
        await this.send(job);
        store.finish(job.id, null);
      } catch (error) {
        const api = error instanceof AttendanceApiError ? error : null;
        store.finish(
          job.id,
          api?.code ?? "LMS_SYNC_INVALID_DATA",
          api?.retryable ?? false,
        );
        if (api?.retryable) break;
      }
    }
  }
  private async send(job: SyncJob) {
    const payload = JSON.parse(job.payload);
    if (job.kind === "cancel") {
      const result = await this.attendance.cancelSession(
        job.key,
        this.organizer(job.key),
      );
      if (result.status !== "cancelled") {
        throw new Error("Cancellation not confirmed");
      }
      return;
    }
    if (job.kind === "session" && job.attempts) {
      try {
        const existing = await this.attendance.getSession(
          job.key,
          this.organizer(job.key),
        );
        if (
          existing.externalId === job.key &&
          existing.title === payload.session.title &&
          existing.participantCount === payload.participantCodes.length &&
          Date.parse(existing.openAt ?? "") ===
            Date.parse(payload.session.openAt) &&
          Date.parse(existing.closeAt ?? "") ===
            Date.parse(payload.session.closeAt)
        ) return;
        throw new Error("Conflicting externalId");
      } catch (e) {
        if (!(e instanceof AttendanceApiError && e.status === 404)) throw e;
      }
    }
    await this.syncUnits();
    if (job.kind === "units") return;
    if (job.kind === "user") {
      await this.syncUsers([payload]);
      this.syncedUsers.set(
        payload.code,
        JSON.stringify(mapLmsUserToAttendance(payload)),
      );
      return;
    }
    const course: LmsClass | null = payload.course;
    const codes: string[] = payload.codes ?? payload.participantCodes;
    const organizer: string = payload.organizerCode ?? course!.lecturerCode;
    const needed = new Set([organizer, ...codes]);
    const users = this.students.users().filter((u) => needed.has(u.code));
    if (users.length !== needed.size) throw new Error("Missing user");
    const changed = users.filter((u) =>
      this.syncedUsers.get(u.code) !== JSON.stringify(mapLmsUserToAttendance(u))
    );
    if (changed.length) {
      await this.syncUsers(changed);
      for (const u of changed) {
        this.syncedUsers.set(u.code, JSON.stringify(mapLmsUserToAttendance(u)));
      }
    }
    if (course) {
      // Không dùng roster lịch sử của phiên để thay thế danh sách lớp hiện tại.
      const current = this.courses.find(course.id)!;
      const roster = this.courses.students(current.id);
      if (
        job.kind === "class" ||
        current.lecturerCode === organizer && roster.length === codes.length &&
          roster.every((c) => needed.has(c))
      ) {
        this.ensureSynced(
          await this.attendance.syncTags([
            mapLmsCourseToAttendanceTag(current, roster),
          ]),
        );
      }
    }
    if (job.kind === "session") {
      const created = await this.attendance.createSession(
        mapLmsSessionToAttendance(payload.session, organizer, codes),
      );
      if (
        created.externalId !== job.key ||
        created.participantCount !== codes.length
      ) throw new Error("Invalid session");
    }
  }
  async createAttendanceSession(
    session: LmsSession,
  ): Promise<AttendanceSessionView> {
    await this.drain();
    const job = this.courses.repository.sync.get(
      "session",
      session.externalId,
    )!;
    if (job.state === "SYNCED") {
      return await this.attendance.getSession(
        session.externalId,
        this.organizer(session.externalId),
      );
    }
    return {
      externalId: session.externalId,
      status: "pending",
      syncState: job.state,
      participantCount: JSON.parse(job.payload).participantCodes.length,
      finalized: false,
    };
  }
  attendanceOptions() {
    return {
      units: this.students.units(),
      students: this.students.participants(),
    };
  }
  resolveParticipantCodes(unitCodes: string[], studentCodes: string[]) {
    return this.students.resolveParticipantCodes(unitCodes, studentCodes);
  }
  getSession(
    externalId: string,
    subject: string,
  ): Promise<AttendanceSessionView> {
    return this.attendance.getSession(externalId, subject);
  }
  getRecords(
    externalId: string,
    subject: string,
  ): Promise<AttendanceRecordsView> {
    return this.attendance.getRecords(externalId, subject);
  }
  async cancelSession(externalId: string) {
    const store = this.courses.repository.sync;
    if (
      store.get("session", externalId)?.state &&
      store.get("session", externalId)?.state !== "SYNCED"
    ) throw new Error("Session not synced");
    if (!store.get("cancel", externalId)) {
      store.enqueue("cancel", externalId, {});
    }
    await this.drain();
    if (store.get("cancel", externalId)?.state !== "SYNCED") {
      throw new Error("Cancellation pending");
    }
    return await this.getSession(externalId, this.organizer(externalId));
  }
  report(): IntegrationCallReport[] {
    return this.attendance.report();
  }

  private ensureSynced(result: AttendanceSyncResult): AttendanceSyncResult {
    if (result.failed.length > 0) {
      throw new Error(
        result.failed[0].message || "Attendance từ chối đồng bộ",
      );
    }
    return result;
  }
}
