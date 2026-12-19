import type { LmsSession } from "../database/lms.repository.ts";
import type {
  AttendanceGateway,
  Mark,
  ReportPage,
} from "./attendance.gateway.ts";

export interface Lesson {
  externalId: string;
  title: string;
  openAt: string;
  periods: number;
  status: Mark;
  finalized: boolean;
}
const marks: Mark[] = [
  "present",
  "late",
  "absent",
  "excused",
  "pending",
  "unmarked",
];
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("LMS_REPORT_INCOMPLETE");
}

export async function loadReport(
  gateway: Pick<AttendanceGateway, "analytics">,
  sessions: LmsSession[],
  lecturer: string,
  subject?: string,
) {
  const byUser = new Map<string, Lesson[]>();
  const groups = new Map<string, LmsSession[]>();
  let finalized = 0, pending = 0, asOf: string | null = null;
  for (const session of sessions) {
    check(!session.syncState || session.syncState === "SYNCED");
    const key = subject ?? session.organizerCode ?? lecturer;
    const group = groups.get(key) ?? [];
    group.push(session);
    groups.set(key, group);
  }
  for (const [organizerCode, group] of groups) {
    for (let i = 0; i < group.length; i += 100) {
      const batch = group.slice(i, i + 100);
      const inputs = new Map(batch.map((s) => [s.externalId, s]));
      const externalIds = [...inputs.keys()];
      const seen = new Map<string, Set<string>>();
      let meta: ReportPage["sessions"] | undefined;
      for (const scope of ["finalized", "all"] as const) {
        const targets = scope === "finalized"
          ? externalIds
          : meta!.filter((s) => !s.cancelled && s.started && !s.finalized).map(
            (s) => s.externalId,
          );
        // Một phiên tối đa 5000 người, dưới giới hạn skip 10000 của live.
        for (
          const ids of scope === "all" ? targets.map((id) => [id]) : [targets]
        ) {
          let skip = 0;
          for (;;) {
            const page = await gateway.analytics({
              externalIds: ids,
              organizerCode,
              skip,
              scope,
            });
            check(
              Number.isFinite(Date.parse(page.asOf)) &&
                typeof page.hasMore === "boolean" && Array.isArray(page.rows) &&
                page.rows.length <= 500,
            );
            asOf ??= page.asOf;
            check(
              page.sessions.length === ids.length &&
                new Set(page.sessions.map((s) => s.externalId)).size ===
                  ids.length,
            );
            for (const s of page.sessions) {
              check(
                typeof s.revision === "string" && s.revision.length &&
                  ids.includes(s.externalId) &&
                  typeof s.finalized === "boolean" &&
                  typeof s.cancelled === "boolean" &&
                  typeof s.started === "boolean",
              );
              if (meta) {
                const prior = meta.find((m) => m.externalId === s.externalId);
                check(
                  prior && prior.revision === s.revision &&
                    prior.started === s.started && prior.size === s.size &&
                    prior.cancelled === s.cancelled &&
                    prior.finalized === s.finalized,
                );
              }
            }
            meta ??= page.sessions;
            for (const row of page.rows) {
              const s = inputs.get(row.externalId);
              const state = page.sessions.find((v) =>
                v.externalId === row.externalId
              );
              check(
                s && state && state.started && !state.cancelled &&
                  state.finalized === (scope === "finalized"),
              );
              const users = seen.get(s.externalId) ?? new Set<string>();
              check(
                typeof row.userCode === "string" && row.userCode &&
                  !users.has(row.userCode),
              );
              users.add(row.userCode);
              seen.set(s.externalId, users);
              const selected = marks.filter((k) => row[k] === 1);
              check(
                selected.length === 1 &&
                  marks.every((k) => row[k] === 0 || row[k] === 1),
              );
              const status = selected[0];
              check(
                !state.finalized ||
                  (status !== "pending" && status !== "unmarked"),
              );
              const lessons = byUser.get(row.userCode) ?? [];
              lessons.push({
                externalId: s.externalId,
                title: s.title,
                openAt: s.openAt,
                periods: s.periods ?? 3,
                status,
                finalized: state.finalized,
              });
              byUser.set(row.userCode, lessons);
            }
            if (!page.hasMore) break;
            check(page.rows.length === 500);
            skip += page.rows.length;
            if (scope === "all") check(skip <= 10000);
          }
        }
      }
      for (const item of meta ?? []) {
        if (item.cancelled) continue;
        if (item.finalized) finalized++;
        else pending++;
        if (!item.started) continue;
        const actual = seen.get(item.externalId) ?? new Set();
        const expected = inputs.get(item.externalId)?.participantCodes;
        check(item.size === null ? actual.size > 0 : actual.size === item.size);
        if (expected) {
          check(
            expected.length === actual.size &&
              expected.every((code) => actual.has(code)),
          );
        }
      }
    }
  }
  return { byUser, finalized, pending, asOf };
}
