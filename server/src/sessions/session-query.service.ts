import type { AttendanceNotice } from '@gps-attendance/shared';
import type { MySessionsDto, StatisticsDto } from './dto/attendance-query.dto';
import {
  attendanceSummary,
  type AttendanceParticipantResponse,
} from '@gps-attendance/shared';
import {
  BadRequestException,
  ServiceUnavailableException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { SessionsService } from './sessions.service';
import { ReviewsService } from '../reviews/reviews.service';
import { isReviewWindowOpen } from '../reviews/attendance-review.constants';
import { RecordsService } from '../records/records.service';
import { UsersService } from '../users/users.service';
import { UserFilterService } from '../users/user-filter.service';
import { AttendanceSession } from './attendance-session.model';
import { AttendanceRecord } from '../records/attendance-record.model';
import { User } from '../users/user.model';
import {
  AttendanceSessionResponse,
  AttendanceSessionDetailResponse,
  AttendanceSessionErrorCode,
  MyAttendanceSessionResponse,
} from '@gps-attendance/shared';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';

function validateReportRange({ from, until }: StatisticsDto) {
  if (from && until && Date.parse(from) >= Date.parse(until))
    throw new BadRequestException({
      code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
      message: 'Khoảng thời gian báo cáo không hợp lệ.',
    });
}

function checkInTime(record: AttendanceRecord) {
  return record.status === 'present' || record.status === 'late'
    ? (record.checkedInAt?.toISOString() ?? null)
    : null;
}

function unavailableRecord() {
  return new ServiceUnavailableException({
    code: AttendanceSessionErrorCode.RECORD_UNAVAILABLE,
    message: 'Thiếu dữ liệu điểm danh. Cần đối soát phiên.',
  });
}

@Injectable()
export class SessionQueryService {
  constructor(
    private readonly sessionsService: SessionsService,
    private readonly recordsService: RecordsService,
    private readonly usersService: UsersService,
    private readonly userFilterService: UserFilterService,
    private readonly reviewsService: ReviewsService,
  ) {}

  async getDetail(
    sessionId: number,
    viewer: AuthenticatedUser,
  ): Promise<AttendanceSessionDetailResponse> {
    const session = await this.sessionsService.findById(sessionId, true);

    if (viewer.role === 'organizer' && session.createdBy !== viewer.userId) {
      throw new ForbiddenException({
        code: AttendanceSessionErrorCode.FORBIDDEN,
        message: 'Organizer không có quyền xem phiên của người khác',
      });
    }

    const criteria = await this.sessionsService.getPendingCriteria(sessionId);
    if (criteria && session.status === 'pending') {
      const userIds = await this.userFilterService.resolveUserIds(criteria);
      const users = await this.usersService.findByIds(userIds);

      return {
        ...this.toSessionBase(session),
        participants: [],
        plannedParticipants: users.map((user) => ({
          code: user.code,
          role: user.role,
          fullname: user.fullname,
        })),
      };
    }

    const records = await this.recordsService.findBySessionId(sessionId);
    if (session.status === 'open' || session.status === 'closed') {
      // Không công bố thống kê từ một phần danh sách khi bộ đệm đang khởi tạo hoặc bị mất.
      const roster = session.rosterUserIds;
      const ids = new Set(records.map((record) => record.userId));
      if (
        criteria ||
        (roster == null
          ? !records.length
          : roster.length !== records.length ||
            ids.size !== records.length ||
            !roster.every((id) => ids.has(id)))
      )
        throw unavailableRecord();
    }

    const users = await this.usersService.findByIds(
      records.map((record) => record.userId),
    );

    const detail = this.toDetail(session, records, users);
    if (session.status === 'open' || session.status === 'closed') {
      const pending = isReviewWindowOpen(session)
        ? new Set(
            (await this.reviewsService.findBySession(sessionId)).map(
              (r) => r.userId,
            ),
          )
        : new Set<number>();
      detail.provisional =
        session.status === 'open' ||
        !(await this.sessionsService.isFlushed(sessionId));
      detail.participants.forEach((row, i) => {
        if (row.status !== 'absent') return;
        if (records[i].updateBy != null) row.reviewState = 'locked';
        else if (pending.has(records[i].userId)) row.reviewState = 'pending';
        else if (session.status === 'open') row.reviewState = 'unmarked';
      });
    }
    return detail;
  }

  private toDetail(
    session: AttendanceSession,
    records: AttendanceRecord[],
    users: User[],
  ): AttendanceSessionDetailResponse {
    const usersById = new Map(users.map((user) => [user.id, user]));

    return {
      ...this.toSessionBase(session),
      plannedParticipants: null,

      participants: records.map((record) => {
        const user = usersById.get(record.userId);

        if (!user) {
          throw new Error(`User ${record.userId} not found`);
        }

        return {
          user: {
            id: user.id,
            code: user.code,
            role: user.role,
            fullname: user.fullname,
          },
          status: record.status,
          checkedInAt: checkInTime(record),
          updatedAt: record.updatedAt.toISOString(),
        };
      }),
    };
  }

  async statistics(viewer: AuthenticatedUser, query: StatisticsDto) {
    validateReportRange(query);
    const sessions =
      viewer.role === 'admin'
        ? await this.sessionsService.findAll()
        : await this.sessionsService.findByCreator(viewer.userId);
    const absences = new Map<
      string,
      import('@gps-attendance/shared').AbsenceReport
    >();
    const rows: AttendanceParticipantResponse[] = [];
    let provisional = false;
    for (const session of sessions) {
      if (
        session.status === 'cancelled' ||
        session.status === 'pending' ||
        (query.sessionId && query.sessionId !== session.id) ||
        (query.from && session.openAt < new Date(query.from)) ||
        (query.until && session.openAt >= new Date(query.until))
      )
        continue;
      const detail = await this.getDetail(session.id, viewer);
      if (detail.status === 'cancelled' || detail.status === 'pending')
        continue;
      provisional ||= !!detail.provisional;
      for (const row of detail.participants)
        if (!query.code || query.code === row.user.code) {
          rows.push(row);
          const code = row.user.code;
          const person = absences.get(code) ?? {
            code,
            total: 0,
            absent: [] as number[],
            excused: 0,
            pending: 0,
            unmarked: 0,
            provisional: 0,
          };
          absences.set(code, person);
          if (row.reviewState === 'pending') person.pending++;
          else if (row.reviewState === 'unmarked') person.unmarked++;
          else if (detail.provisional) person.provisional++;
          else {
            person.total++;
            if (row.status === 'absent') person.absent.push(session.id);
            if (row.status === 'excused') person.excused++;
          }
        }
    }
    return {
      ...attendanceSummary(rows),
      provisional,
      absences: [...absences.values()],
    };
  }

  async notices(userId: number): Promise<AttendanceNotice[]> {
    const now = Date.now();
    const [previous, decisions, calendar] = await Promise.all([
      this.sessionsService.noticeState(userId),
      this.sessionsService.noticeDecisions(userId),
      this.sessionsService.participantSessions(userId, {
        scope: 'calendar',
        from: new Date(now - 86400000).toISOString(),
        until: new Date(now + 7 * 86400000).toISOString(),
      }),
    ]);
    const known = new Map(previous.map((row) => [row.sessionId, row]));
    const latest = new Map(decisions.map((row) => [row.sessionId, row]));
    const candidates = new Map(calendar.map((row) => [row.id, row]));
    const extra = [...new Set([...known.keys(), ...latest.keys()])].filter(
      (id) => !candidates.has(id),
    );
    if (extra.length)
      for (const row of await this.sessionsService.findByIds(extra))
        candidates.set(row.id, row);
    const result: AttendanceNotice[] = [];
    for (const session of candidates.values()) {
      const { id, status } = session;
      const old = known.get(id),
        decision = latest.get(id);
      const schedule =
        session.openAt.toISOString() + '|' + session.closeAt.toISOString();
      let kind: AttendanceNotice['kind'] = 'new';
      let detail: MyAttendanceSessionResponse;
      if (status === 'cancelled') {
        if (!old) continue;
        kind = 'cancelled';
        detail = {
          id,
          status,
          title: session.title,
          openAt: session.openAt.toISOString(),
          closeAt: session.closeAt.toISOString(),
          myAttendance: { status: 'absent', checkedInAt: null },
        };
      } else {
        if (status === 'closed' && !decision) continue;
        const record = await this.recordsService.getBySessionAndUser(
          id,
          userId,
        );
        if (!record) {
          if (status !== 'pending') continue;
          const criteria = await this.sessionsService.getPendingCriteria(id);
          if (
            !criteria ||
            !(await this.userFilterService.resolveUserIds(criteria)).includes(
              userId,
            )
          )
            continue;
        }
        [detail] = await this.myRows(userId, [session], record ? [record] : []);
        if (decision)
          kind =
            decision.action === 'RECORD_CORRECTED' ? 'correction' : 'review';
        else if (old && !old.version.startsWith(schedule + '|'))
          kind = 'changed';
        else if (
          status === 'pending' &&
          session.openAt.getTime() - now <= 15 * 60000
        )
          kind = 'soon';
        else if (old?.kind === 'changed') kind = 'changed';
        else if (old?.kind === 'soon' && status === 'open') continue;
      }
      const version = schedule + '|' + kind + '|' + (decision?.id ?? '');
      if (old?.version !== version)
        await this.sessionsService.saveNotice(
          userId,
          id,
          version,
          kind,
          old?.version,
        );
      result.push({
        session: detail,
        kind,
        version,
        read: old?.version === version && old.seen,
      });
    }
    return result.sort(
      (a, b) =>
        Number(a.read) - Number(b.read) ||
        Date.parse(b.session.openAt) - Date.parse(a.session.openAt),
    );
  }

  async getMySessions(
    userId: number,
    query: MySessionsDto = {},
  ): Promise<MyAttendanceSessionResponse[]> {
    if (query.scope) {
      if (query.scope === 'report') validateReportRange(query);
      if (
        query.scope === 'calendar' &&
        (!query.from ||
          !query.until ||
          Date.parse(query.until) <= Date.parse(query.from) ||
          Date.parse(query.until) - Date.parse(query.from) > 8 * 86400000)
      ) {
        throw new BadRequestException({
          code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
          message: 'Cần khoảng lịch tối đa 8 ngày',
        });
      }
      const sessions = await this.sessionsService.participantSessions(
        userId,
        query,
      );
      const matched: AttendanceSession[] = [];
      const records: AttendanceRecord[] = [];
      for (const session of sessions) {
        const record = await this.recordsService.getBySessionAndUser(
          session.id,
          userId,
        );
        if (record) {
          matched.push(session);
          records.push(record);
          continue;
        }
        // Ngoài lịch, truy vấn chỉ trả phiên có tên trong roster hoặc đã có bản ghi.
        if (query.scope !== 'calendar') throw unavailableRecord();
        if (session.status !== 'pending') continue;
        const criteria = await this.sessionsService.getPendingCriteria(
          session.id,
        );
        if (
          criteria &&
          (await this.userFilterService.resolveUserIds(criteria)).includes(
            userId,
          )
        ) {
          matched.push(session);
        }
      }
      const rows = await this.myRows(userId, matched, records);
      if (query.scope === 'report')
        for (const row of rows)
          row.provisional =
            row.status === 'open' ||
            !(await this.sessionsService.isFlushed(row.id));
      return rows;
    }
    const records = await this.recordsService.findByUser(userId);

    if (records.length === 0) return [];

    const sessionIds = records.map((r) => r.sessionId);
    const sessions = await this.sessionsService.findByIds(sessionIds);

    return this.myRows(userId, sessions, records);
  }

  private async myRows(
    userId: number,
    sessions: AttendanceSession[],
    records: AttendanceRecord[],
  ): Promise<MyAttendanceSessionResponse[]> {
    const now = Date.now();
    const recordBySessionId = new Map(
      records.map((record) => [record.sessionId, record]),
    );

    return Promise.all(
      sessions.map(async (session) => {
        const record = recordBySessionId.get(session.id);

        if (!record && session.status === 'pending') {
          return {
            id: session.id,
            title: session.title,
            openAt: session.openAt.toISOString(),
            closeAt: session.closeAt.toISOString(),
            status: session.status,
            myAttendance: { status: 'absent' as const, checkedInAt: null },
          };
        }
        if (!record) {
          throw new Error(`Record cho session ${session.id} không tồn tại`);
        }

        let reviewState: 'pending' | 'locked' | undefined;
        if (
          record.status === 'absent' &&
          (session.status === 'open' || session.status === 'closed')
        ) {
          if (record.updateBy != null) reviewState = 'locked';
          else if (
            isReviewWindowOpen(session, now) &&
            (await this.reviewsService.hasPendingReview(session.id, userId))
          ) {
            reviewState = 'pending';
          }
        }

        // Không trả tọa độ/bán kính cho participant (xem MyAttendanceSessionResponse).
        return {
          id: session.id,
          title: session.title,
          openAt: session.openAt.toISOString(),
          closeAt: session.closeAt.toISOString(),
          status: session.status,

          myAttendance: {
            status: record.status,
            ...(reviewState && { reviewState }),
            checkedInAt: checkInTime(record),
          },
        };
      }),
    );
  }

  private toSessionBase(session: AttendanceSession): AttendanceSessionResponse {
    return {
      id: session.id,
      title: session.title,
      seriesId: session.seriesId,
      latitude: session.latitude,
      longitude: session.longitude,
      radius: session.radius,
      openAt: session.openAt.toISOString(),
      closeAt: session.closeAt.toISOString(),
      status: session.status,
    };
  }
}
