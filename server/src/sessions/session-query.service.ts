import { ForbiddenException, Injectable } from '@nestjs/common';
import { SessionsService } from './sessions.service';
import { ReviewsService } from '../reviews/reviews.service';
import { REVIEW_RESOLUTION_WINDOW_MS } from '../reviews/attendance-review.constants';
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
    const session = await this.sessionsService.findById(sessionId);

    if (viewer.role === 'organizer' && session.createdBy !== viewer.userId) {
      throw new ForbiddenException({
        code: AttendanceSessionErrorCode.FORBIDDEN,
        message: 'Organizer không có quyền xem phiên của người khác',
      });
    }

    const criteria = await this.sessionsService.getPendingCriteria(sessionId);
    if (criteria) {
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

    const users = await this.usersService.findByIds(
      records.map((record) => record.userId),
    );

    return this.toDetail(session, records, users);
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
          checkedInAt: record.checkedInAt?.toISOString() ?? null,
          updatedAt: record.updatedAt.toISOString(),
        };
      }),
    };
  }

  async getMySessions(userId: number): Promise<MyAttendanceSessionResponse[]> {
    const records = await this.recordsService.findByUser(userId);

    if (records.length === 0) return [];

    const sessionIds = records.map((r) => r.sessionId);
    const sessions = await this.sessionsService.findByIds(sessionIds);

    const now = Date.now();
    const recordBySessionId = new Map(
      records.map((record) => [record.sessionId, record]),
    );

    return Promise.all(
      sessions.map(async (session) => {
        const record = recordBySessionId.get(session.id);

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
            now <= session.closeAt.getTime() + REVIEW_RESOLUTION_WINDOW_MS &&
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
            checkedInAt: record.checkedInAt?.toISOString() ?? null,
          },
        };
      }),
    );
  }

  private toSessionBase(session: AttendanceSession): AttendanceSessionResponse {
    return {
      id: session.id,
      title: session.title,
      latitude: session.latitude,
      longitude: session.longitude,
      radius: session.radius,
      openAt: session.openAt.toISOString(),
      closeAt: session.closeAt.toISOString(),
      status: session.status,
    };
  }
}
