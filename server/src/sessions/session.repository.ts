import type { SessionScope } from '../permissions/policy';
import type { AttendancePlace } from '@gps-attendance/shared';
import {
  AttendanceSession,
  CreateSessionRecord,
  UpdateSessionRecord,
} from './session.model';

import type { MySessionsDto } from './dto/session-query.dto';
export interface ISessionRepository {
  noticeState(
    userId: number,
  ): Promise<
    { sessionId: number; version: string; kind: string; seen: boolean }[]
  >;
  noticeDecisions(
    userId: number,
  ): Promise<{ sessionId: number; action: string; id: string }[]>;
  saveNotice(
    userId: number,
    sessionId: number,
    version: string,
    kind: string,
    previous?: string,
  ): Promise<void>;
  readNotice(userId: number, sessionId: number, version: string): Promise<void>;
  places(ownerId: number): Promise<AttendancePlace[]>;
  savePlace(
    ownerId: number,
    place: Omit<AttendancePlace, 'id'>,
    id?: number,
  ): Promise<AttendancePlace | null>;
  occurrence(
    createdBy: number,
    seriesId: string,
    occurrence: Date,
  ): Promise<AttendanceSession | null>;
  participantSessions(
    userId: number,
    query: MySessionsDto,
    now: Date,
  ): Promise<AttendanceSession[]>;
  create(input: CreateSessionRecord): Promise<AttendanceSession>;

  update(
    id: number,
    data: UpdateSessionRecord,
    beforeCommit?: () => Promise<void>,
    expected?: AttendanceSession,
    scope?: SessionScope,
  ): Promise<AttendanceSession>;

  overdueIds(cutoff: Date): Promise<number[]>;
  pendingSchedules(): Promise<AttendanceSession[]>;
  acknowledgeSchedule(session: AttendanceSession): Promise<void>;
  isFlushed(id: number): Promise<boolean>;
  findAll(scope: SessionScope): Promise<AttendanceSession[]>;
  findById(
    id: number,
    includeRoster?: boolean,
  ): Promise<AttendanceSession | null>;
  findByIds(ids: number[]): Promise<AttendanceSession[]>;
  findByCreator(createdBy: number): Promise<AttendanceSession[]>;
}
