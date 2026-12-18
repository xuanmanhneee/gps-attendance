import { hidden, type SessionScope } from '../../../permissions/policy';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import {
  AttendanceAnalyticsErrorCode,
  REVIEW_RESOLUTION_WINDOW_MS,
  type AttendanceAnalyticsQuery,
  type AttendanceAnalyticsRow,
  type AttendanceAnalyticsResult,
  type AttendanceColumn,
  type AttendanceComparison,
  attendanceComparisons,
  isAttendanceRate,
  attendanceDimensions,
  type AttendanceMeasure,
} from '@gps-attendance/shared';
import { Prisma } from '#prisma/generated/client';
import { PrismaService } from '#prisma/prisma.service';
import { LiveRecordSource, type LiveRecord } from '../redis/live-record-source';
import type { IAnalyticsRepository } from '../../analytics.repository';

const { sql, join, empty } = Prisma;
const total = sql`COUNT(*)`;
const attended = sql`COUNT(*) FILTER (WHERE r.status IN ('present','late'))`;
const absent = sql`COUNT(*) FILTER (WHERE r.status='absent')`;
const excused = sql`COUNT(*) FILTER (WHERE r.status='excused')`;
const ratio = (count: Prisma.Sql) =>
  sql`(${count})::float8 / NULLIF(COUNT(*),0)`;
// Prisma lưu DateTime dạng timestamp UTC không kèm múi giờ.
const localTime = sql`r.open_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh'`;
const expressions: Record<AttendanceColumn, Prisma.Sql> = {
  total,
  pending: sql`COUNT(*) FILTER (WHERE r.status='pending')`,
  unmarked: sql`COUNT(*) FILTER (WHERE r.status='unmarked')`,
  provisionalCount: sql`COUNT(*) FILTER (WHERE r.provisional AND r.status NOT IN ('pending','unmarked'))`,
  finalizedTotal: sql`COUNT(*) FILTER (WHERE NOT r.provisional)`,
  finalizedAbsent: sql`COUNT(*) FILTER (WHERE NOT r.provisional AND r.status='absent')`,
  finalizedExcused: sql`COUNT(*) FILTER (WHERE NOT r.provisional AND r.status='excused')`,
  absentSessionIds: sql`COALESCE(array_agg(DISTINCT r.session_id ORDER BY r.session_id) FILTER (WHERE NOT r.provisional AND r.status='absent'),ARRAY[]::int[])`,
  present: sql`COUNT(*) FILTER (WHERE r.status='present')`,
  late: sql`COUNT(*) FILTER (WHERE r.status='late')`,
  absent,
  excused,
  attended,
  attendanceRate: ratio(attended),
  completionRate: ratio(sql`${attended} + ${excused}`),
  absenceRate: ratio(absent),
  userCount: sql`COUNT(DISTINCT r.user_id)`,
  sessionCount: sql`COUNT(DISTINCT r.session_id)`,
  sessionId: sql`r.session_id`,
  currentUnitId: sql`u.unit_id`,
  userCode: sql`u.code`,
  openAt: sql`to_char(${localTime},'YYYY-MM-DD')`,
};
// Chỉ tạo định danh SQL từ khóa khai báo cố định phía server.
const aliases = new Map(
  Object.keys(expressions).map((key) => [key, Prisma.raw('"' + key + '"')]),
);
const operators: Record<AttendanceComparison, Prisma.Sql> = {
  equals: sql`=`,
  gt: sql`>`,
  gte: sql`>=`,
  lt: sql`<`,
  lte: sql`<=`,
};

function unavailable() {
  return new ServiceUnavailableException({
    code: AttendanceAnalyticsErrorCode.RECORD_UNAVAILABLE,
    message: 'Cần đối soát dữ liệu điểm danh.',
  });
}

@Injectable()
export class PrismaAnalyticsRepository implements IAnalyticsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly live: LiveRecordSource,
  ) {}
  async query(
    q: AttendanceAnalyticsQuery,
    asOf: Date,
    creatorId: number | null | SessionScope,
  ): Promise<AttendanceAnalyticsResult> {
    const {
      select,
      groupBy = {},
      where,
      having = {},
      orderBy = {},
      take = 100,
      skip = 0,
    } = q;
    const mode = q.scope ?? 'finalized';
    const cutoff = new Date(asOf.getTime() - REVIEW_RESOLUTION_WINDOW_MS);
    const { gte: from, lt: until } = where.openAt ?? {};
    const groups = Object.keys(groupBy) as AttendanceColumn[];
    const columns = [
      ...groups,
      ...(Object.keys(select) as AttendanceMeasure[]),
    ];
    const expression = (key: AttendanceColumn) =>
      key === 'openAt' && groupBy.openAt === 'month'
        ? sql`to_char(${localTime},'YYYY-MM')`
        : expressions[key];
    const projection = columns.map(
      (key) => sql`${expression(key)} AS ${aliases.get(key)!}`,
    );
    // Chỉ cancelled là trạng thái lưu bền. Phiên đã kết thúc vẫn có thể mang status pending.
    const sessions = [sql`s.status <> 'cancelled' AND s.open_at <= ${asOf}`];
    if (from) sessions.push(sql`s.open_at >= ${new Date(from)}`);
    if (until) sessions.push(sql`s.open_at < ${new Date(until)}`);
    if (mode === 'finalized')
      sessions.push(sql`s.flushed_at IS NOT NULL AND s.close_at <= ${cutoff}`);
    if (mode === 'provisional') sessions.push(sql`s.flushed_at IS NULL`);
    const access: Prisma.Sql[] = [];
    if (typeof creatorId === 'number')
      access.push(sql`s.created_by=${creatorId}`);
    else if (creatorId) {
      if (creatorId.own) access.push(sql`s.created_by=${creatorId.userId}`);
      if (creatorId.units.length)
        access.push(
          sql`s.unit_id IN (SELECT id FROM units WHERE external_id IN (${join(creatorId.units)}))`,
        );
      if (creatorId.assigned.length)
        access.push(
          sql`(s.external_id IN (${join(creatorId.assigned)}) AND EXISTS (SELECT 1 FROM session_assignments a WHERE a.session_id=s.id AND a.user_id=${creatorId.userId} AND (a.expires_at IS NULL OR a.expires_at>clock_timestamp())))`,
        );
      if (!access.length) hidden();
    }
    const permitted = access.length
      ? sql`(${join(access, ' OR ')})`
      : sql`TRUE`;
    sessions.push(permitted);
    if (where.sessionId) {
      const ids = [
        ...new Set([
          ...(where.sessionId.in ?? []),
          ...(where.sessionId.equals === undefined
            ? []
            : [where.sessionId.equals]),
        ]),
      ];
      const rows = await this.prisma.$queryRaw<
        { id: number }[]
      >`SELECT s.id FROM attendance_sessions s WHERE s.id IN (${join(ids)}) AND ${permitted}`;
      if (rows.length !== ids.length) hidden();
    }
    const users: Prisma.Sql[] = [];
    const aggregate: Prisma.Sql[] = [];
    for (const key of attendanceDimensions) {
      const filter = where[key];
      if (!filter) continue;
      const clauses = key === 'sessionId' ? sessions : users;
      const field = key === 'sessionId' ? sql`s.id` : expressions[key];
      if (filter.equals !== undefined)
        clauses.push(sql`${field} = ${filter.equals}`);
      if (filter.in) clauses.push(sql`${field} IN (${join([...filter.in])})`);
    }
    for (const [key, filter] of Object.entries(having)) {
      for (const operator of attendanceComparisons) {
        const value = filter[operator];
        if (value === undefined) continue;
        aggregate.push(
          sql`${aliases.get(key)!} ${operators[operator]} ${value}`,
        );
      }
    }
    const scope = join(sessions, ' AND ');
    const needsUsers =
      users.length || groupBy.userCode || groupBy.currentUnitId;
    const sorted = Object.keys(orderBy) as AttendanceColumn[];
    const ordering = [
      ...sorted,
      ...groups.filter((g) => !sorted.includes(g)),
    ].map(
      (key) =>
        sql`${aliases.get(key)!} ${orderBy[key] === 'desc' ? sql`DESC` : sql`ASC`}`,
    );
    const liveScope = sql`${scope} AND s.flushed_at IS NULL`;
    const matchingUsers = sql`SELECT u.id FROM users u
      ${users.length ? sql`WHERE ${join(users, ' AND ')}` : empty}`;
    const snapshots = new Map<
      number,
      { version: string | null; rows: LiveRecord[] }
    >();
    let wanted: Set<number> | undefined;
    // Chỉ giữ roster của một lô. Đối chiếu lại phiên bản sau khi đọc Redis để xử lý flush đồng thời.
    const rosterVersion = sql`md5(s.roster_user_ids::text) AS version`;
    const batchSize = 8;
    let after = 0;
    let remaining = 100_000;
    while (mode !== 'finalized') {
      const batch = await this.prisma.$queryRaw<
        { id: number; roster: number[] | null; version: string | null }[]
      >`SELECT s.id,s.roster_user_ids AS roster,${rosterVersion}
        FROM attendance_sessions s WHERE ${liveScope} AND s.id > ${after}
        ORDER BY s.id LIMIT ${batchSize}`;
      if (!batch.length) break;
      if (users.length && !wanted) {
        const matches =
          await this.prisma.$queryRaw<{ id: number }[]>(matchingUsers);
        wanted = new Set(matches.map((u) => u.id));
      }
      const records = await this.live.read(batch, wanted, remaining);
      for (const { id, version } of batch) {
        const rows = records.get(id);
        if (!rows) continue;
        remaining -= rows.length;
        snapshots.set(id, { version, rows });
      }
      if (batch.length < batchSize) break;
      after = batch[batch.length - 1].id;
    }
    // Redis có thể đã bị dọn sau flush. Quyết định nguồn theo snapshot PostgreSQL sau khi đọc Redis.
    const { rows, provisional } = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET LOCAL statement_timeout = '4s'`;
        const active =
          mode === 'finalized'
            ? []
            : await tx.$queryRaw<{ id: number; version: string | null }[]>`
        SELECT s.id,${rosterVersion} FROM attendance_sessions s WHERE ${liveScope}`;
        const records: LiveRecord[] = [];
        if (active.length && wanted) {
          // Từ chối kết quả thiếu nếu mã hoặc đơn vị đổi giữa hai lần đọc.
          const current = await tx.$queryRaw<{ id: number }[]>(matchingUsers);
          if (
            current.length !== wanted.size ||
            current.some((u) => !wanted.has(u.id))
          )
            throw unavailable();
        }
        for (const { id, version } of active) {
          const batch = snapshots.get(id);
          if (!batch || batch.version !== version) throw unavailable();
          for (const row of batch.rows) records.push(row);
        }
        if (mode !== 'provisional') {
          const invalid = await tx.$queryRaw<{ id: number }[]>`
          SELECT s.id FROM attendance_sessions s WHERE ${scope} AND s.flushed_at IS NOT NULL AND
          CASE WHEN jsonb_typeof(s.roster_user_ids)='array' THEN
            (SELECT COUNT(*) FROM attendance_records r WHERE r.session_id=s.id) <> jsonb_array_length(s.roster_user_ids)
            OR EXISTS (SELECT to_jsonb(r.user_id) FROM attendance_records r WHERE r.session_id=s.id
              EXCEPT SELECT value FROM jsonb_array_elements(s.roster_user_ids) AS roster(value))
          WHEN s.roster_user_ids IS NULL THEN NOT EXISTS(SELECT 1 FROM attendance_records r WHERE r.session_id=s.id)
          ELSE TRUE END LIMIT 1`;
          if (invalid.length) throw unavailable();
        }
        // records chỉ chứa phiên thuộc liveScope đã kiểm tra trong cùng snapshot.
        const liveRows = records.length
          ? sql`
        UNION ALL
        SELECT s.id, s.open_at, b.user_id,
          CASE WHEN b.status <> 'absent' OR b.locked THEN b.status
               WHEN b.pending AND s.close_at > ${cutoff} THEN 'pending'
               WHEN s.close_at > ${asOf} THEN 'unmarked'
               ELSE 'absent' END, true
        FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb)
          AS b(session_id int,user_id int,status text,locked boolean,pending boolean)
        JOIN attendance_sessions s ON s.id=b.session_id`
          : empty;
        // PostgreSQL ước lượng jsonb_to_recordset chỉ 100 dòng, tránh quét lặp khi ghép lô lớn.
        if (records.length >= 1000)
          await tx.$executeRaw`SET LOCAL enable_nestloop = off`;
        const rows = await tx.$queryRaw<
          Partial<
            Record<AttendanceColumn, number | number[] | bigint | string | null>
          >[]
        >`
        WITH source AS (
          SELECT s.id AS session_id,s.open_at,a.user_id,a.status::text AS status,false AS provisional
          FROM attendance_sessions s JOIN attendance_records a ON a.session_id=s.id
          WHERE ${scope} AND s.flushed_at IS NOT NULL
          ${liveRows}
        )
        SELECT * FROM (
          SELECT ${join(projection)}
          FROM source r
          ${needsUsers ? sql`JOIN users u ON u.id=r.user_id` : empty}
          ${users.length ? sql`WHERE ${join(users, ' AND ')}` : empty}
          ${groups.length ? sql`GROUP BY ${join(groups.map(expression))}` : empty}
        ) AS report
        ${aggregate.length ? sql`WHERE ${join(aggregate, ' AND ')}` : empty}
        ${ordering.length ? sql`ORDER BY ${join(ordering)}` : empty}
        LIMIT ${take + 1} OFFSET ${skip}`;
        return { rows, provisional: active.length > 0 };
      },
      { isolationLevel: 'RepeatableRead', timeout: 10000 },
    );
    const result: AttendanceAnalyticsRow[] = rows.slice(0, take).map((row) => {
      const out: AttendanceAnalyticsRow = {};
      for (const key of columns) {
        const v = row[key];
        if (key === 'absentSessionIds') {
          if (!Array.isArray(v) || !v.every(Number.isSafeInteger))
            throw unavailable();
          out[key] = v;
        } else if (key === 'openAt' || key === 'userCode') {
          if (typeof v !== 'string') throw unavailable();
          out[key] = v;
        } else if (isAttendanceRate(key)) {
          if (v !== null && typeof v !== 'number') throw unavailable();
          out[key] = v;
        } else {
          const count = typeof v === 'bigint' ? Number(v) : v;
          if (typeof count !== 'number' || !Number.isSafeInteger(count))
            throw unavailable();
          out[key] = count;
        }
      }
      return out;
    });
    return {
      scope: mode,
      provisional,
      asOf: asOf.toISOString(),
      rows: result,
      hasMore: rows.length > take,
    };
  }
}
