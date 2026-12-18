import type { AttendancePlace } from '@gps-attendance/shared';
import type { MySessionsDto } from '../../dto/session-query.dto';
import { ConflictException, Injectable } from '@nestjs/common';
import { AttendanceSessionErrorCode } from '@gps-attendance/shared';
import {
  AttendanceSession,
  CreateSessionRecord,
  UpdateSessionRecord,
} from '../../session.model';
import { ISessionRepository } from '../../session.repository';

@Injectable()
export class InMemorySessionRepository implements ISessionRepository {
  private sessions = new Map<number, AttendanceSession>();
  private pending = new Set<number>();

  async overdueIds(cutoff: Date) {
    return [...this.sessions.values()]
      .filter((row) => row.status !== 'cancelled' && row.closeAt <= cutoff)
      .map((row) => row.id);
  }

  async pendingSchedules() {
    return this.findByIds([...this.pending]);
  }

  async acknowledgeSchedule(session: AttendanceSession) {
    if (this.sessions.get(session.id) === session)
      this.pending.delete(session.id);
  }

  async isFlushed(_id: number) {
    return false;
  }

  private nextId = 1;

  private notices = new Map<
    string,
    {
      userId: number;
      sessionId: number;
      version: string;
      kind: string;
      seen: boolean;
    }
  >();
  async noticeState(userId: number) {
    return [...this.notices.values()].filter((row) => row.userId === userId);
  }
  async noticeDecisions() {
    return [];
  }
  async saveNotice(
    userId: number,
    sessionId: number,
    version: string,
    kind: string,
    previous?: string,
  ) {
    const key = userId + ':' + sessionId;
    if (this.notices.get(key)?.version === previous)
      this.notices.set(key, { userId, sessionId, version, kind, seen: false });
  }
  async readNotice(userId: number, sessionId: number, version: string) {
    const row = this.notices.get(userId + ':' + sessionId);
    if (row?.version === version) row.seen = true;
  }
  private catalog = new Map<
    number,
    { ownerId: number; place: AttendancePlace }
  >();
  async places(ownerId: number) {
    return [...this.catalog.values()]
      .filter((row) => row.ownerId === ownerId)
      .map((row) => row.place);
  }
  async savePlace(
    ownerId: number,
    data: Omit<AttendancePlace, 'id'>,
    id?: number,
  ) {
    if (id !== undefined && this.catalog.get(id)?.ownerId !== ownerId)
      return null;
    id ??= this.catalog.size + 1;
    const place = { ...data, id };
    this.catalog.set(id, { ownerId, place });
    return place;
  }
  private starts = new Map<number, number>();
  async occurrence(createdBy: number, seriesId: string, occurrence: Date) {
    return (
      [...this.sessions.values()].find(
        (row) =>
          row.createdBy === createdBy &&
          row.seriesId === seriesId &&
          this.starts.get(row.id) === occurrence.getTime(),
      ) ?? null
    );
  }
  async create(input: CreateSessionRecord): Promise<AttendanceSession> {
    const now = new Date();
    const session: AttendanceSession = {
      id: this.nextId++,
      ...input,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    this.starts.set(session.id, input.openAt.getTime());
    this.pending.add(session.id);
    this.sessions.set(session.id, session);
    return session;
  }

  async update(
    id: number,
    data: UpdateSessionRecord,
    beforeCommit?: () => Promise<void>,
    expected?: AttendanceSession,
  ): Promise<AttendanceSession> {
    const current = this.sessions.get(id);

    if (!current) {
      throw new Error(`AttendanceSession ${id} not found`);
    }

    if (
      expected &&
      (current.updatedAt.getTime() !== expected.updatedAt.getTime() ||
        current.status === 'cancelled' ||
        current.closeAt.getTime() <= Date.now() ||
        (expected.status === 'pending') !==
          current.openAt.getTime() > Date.now())
    ) {
      throw new ConflictException({
        code: AttendanceSessionErrorCode.UPDATE_INVALID_STATUS,
        message: 'Phiên đã thay đổi. Hãy tải lại trước khi thao tác.',
      });
    }
    // Bỏ các trường undefined để hành vi giống Prisma (PATCH một phần)
    const defined = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined),
    );

    const updated: AttendanceSession = {
      ...current,
      ...defined,
      updatedAt: new Date(
        Math.max(Date.now(), current.updatedAt.getTime() + 1),
      ),
    };
    if (beforeCommit) await beforeCommit();
    if (data.openAt || data.closeAt || data.status) this.pending.add(id);
    this.sessions.set(id, updated);
    return updated;
  }

  async participantSessions(_userId: number, query: MySessionsDto, now: Date) {
    return [...this.sessions.values()]
      .reverse()
      .filter(
        (s) =>
          s.status !== 'cancelled' &&
          (query.scope === 'report'
            ? s.openAt <= now &&
              (!query.before || s.id < query.before) &&
              (!query.from || s.openAt >= new Date(query.from)) &&
              (!query.until || s.openAt < new Date(query.until))
            : query.scope === 'calendar'
              ? s.openAt >= new Date(query.from!) &&
                s.openAt < new Date(query.until!)
              : query.scope === 'history'
                ? s.closeAt <= now && (!query.before || s.id < query.before)
                : s.openAt <= now && s.closeAt > now),
      )
      .slice(
        0,
        query.scope === 'history' || query.scope === 'report'
          ? (query.limit ?? 20)
          : undefined,
      );
  }

  async findAll(
    scope: import('../../../permissions/policy').SessionScope,
  ): Promise<AttendanceSession[]> {
    return [...this.sessions.values()].filter(
      (s) => scope.all || (scope.own && scope.userId === s.createdBy),
    );
  }

  async findById(id: number): Promise<AttendanceSession | null> {
    return this.sessions.get(id) ?? null;
  }

  async findByIds(ids: number[]): Promise<AttendanceSession[]> {
    const idSet = new Set(ids);
    return [...this.sessions.values()].filter((s) => idSet.has(s.id));
  }

  async findByCreator(createdBy: number): Promise<AttendanceSession[]> {
    return [...this.sessions.values()].filter(
      (session) => session.createdBy === createdBy,
    );
  }
}
