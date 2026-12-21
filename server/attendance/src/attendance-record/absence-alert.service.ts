import { createHash } from 'node:crypto';
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isEmail } from 'class-validator';
import type {
  SectionAbsenceAlertCandidate,
  SendAbsenceAlertsResult,
} from '@gps-attendance/shared';
import { AttendanceRecordsService } from './attendance-records.service';
import { RedisService } from '../redis/redis.service';
import { EmailSenderService } from '../users/email-sender.service';
import { User } from '../users/user.model';
import { UsersService } from '../users/users.service';
import { AttendanceSessionErrorCode } from '@gps-attendance/shared';

const MINIMUM_ABSENCES_FOR_ALERT = 2;
const MINIMUM_SECTION_ABSENCES_FOR_FEEDBACK = 3;
const HISTORY_CONCURRENCY = 20;
const EMAIL_DELIVERY_CONCURRENCY = 5;

interface AbsenceAlertDelivery {
  user: User;
  absenceCount: number;
  email: string;
  recipientType: 'student' | 'admin';
  section?: { id: number; code: string; courseName: string };
}

@Injectable()
export class AbsenceAlertService {
  private readonly logger = new Logger(AbsenceAlertService.name);

  constructor(
    private readonly attendanceRecordsService: AttendanceRecordsService,
    private readonly usersService: UsersService,
    private readonly emailSenderService: EmailSenderService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
  ) {}

  async sendManualWarnings(userIds: number[]): Promise<SendAbsenceAlertsResult> {
    const uniqueUserIds = [...new Set(userIds)];
    const users = await this.usersService.findByIds(uniqueUserIds);
    const usersById = new Map(users.map((user) => [user.id, user]));
    const validUserIds = uniqueUserIds.filter((userId) => usersById.has(userId));
    const warnings: Array<{ user: User; absenceCount: number }> = [];
    let skippedStudentCount = uniqueUserIds.length - validUserIds.length;

    for (
      let start = 0;
      start < validUserIds.length;
      start += HISTORY_CONCURRENCY
    ) {
      const batch = validUserIds.slice(start, start + HISTORY_CONCURRENCY);
      const histories = await Promise.all(
        batch.map(async (userId) => ({
          userId,
          history:
            await this.attendanceRecordsService.findDetailedHistoryByUser(
              userId,
            ),
        })),
      );

      for (const { userId, history } of histories) {
        const user = usersById.get(userId);
        const absenceCount = history.filter(
          (item) =>
            item.status === 'absent' && item.sessionStatus === 'closed',
        ).length;
        if (
          !user ||
          user.role !== 'participant' ||
          absenceCount < MINIMUM_ABSENCES_FOR_ALERT
        ) {
          skippedStudentCount += 1;
          continue;
        }
        warnings.push({ user, absenceCount });
      }
    }

    const result: SendAbsenceAlertsResult = {
      selectedStudentCount: uniqueUserIds.length,
      eligibleStudentCount: warnings.length,
      sentStudentEmailCount: 0,
      sentAdminEmailCount: 0,
      skippedStudentEmailCount: warnings.filter(
        ({ user }) => !user.emailVerified || !user.email,
      ).length,
      skippedStudentCount,
      alreadySentCount: 0,
      failedDeliveryCount: 0,
    };

    if (warnings.length === 0) return result;

    const adminRecipients = this.getAdminRecipients();
    const deliveries: AbsenceAlertDelivery[] = [];
    for (const warning of warnings) {
      if (warning.user.emailVerified && warning.user.email) {
        deliveries.push({
          ...warning,
          email: warning.user.email,
          recipientType: 'student',
        });
      }
      for (const email of adminRecipients) {
        deliveries.push({ ...warning, email, recipientType: 'admin' });
      }
    }

    for (
      let start = 0;
      start < deliveries.length;
      start += EMAIL_DELIVERY_CONCURRENCY
    ) {
      await this.deliverBatch(
        deliveries.slice(start, start + EMAIL_DELIVERY_CONCURRENCY),
        result,
      );
    }

    return result;
  }

  async sendSectionWarnings(
    section: { id: number; code: string; courseName: string },
    students: ReadonlyArray<{ id: number; absentCount: number }>,
    selectedUserIds: number[],
  ): Promise<SendAbsenceAlertsResult> {
    const selectedIds = new Set(selectedUserIds);
    const candidates = this.getSectionWarningCandidates(students).filter(
      ([userId]) => selectedIds.has(userId),
    );
    const users = await this.usersService.findByIds(
      candidates.map(([userId]) => userId),
    );
    const usersById = new Map(users.map((user) => [user.id, user]));
    const warnings = candidates.flatMap(([userId, absenceCount]) => {
      const user = usersById.get(userId);
      return user?.role === 'participant' ? [{ user, absenceCount }] : [];
    });

    const result: SendAbsenceAlertsResult = {
      selectedStudentCount: candidates.length,
      eligibleStudentCount: warnings.length,
      sentStudentEmailCount: 0,
      sentAdminEmailCount: 0,
      skippedStudentEmailCount: warnings.filter(
        ({ user }) => !this.hasVerifiedEmail(user),
      ).length,
      skippedStudentCount: candidates.length - warnings.length,
      alreadySentCount: 0,
      failedDeliveryCount: 0,
    };
    const deliveries: AbsenceAlertDelivery[] = warnings.flatMap(
      ({ user, absenceCount }) =>
        this.hasVerifiedEmail(user)
          ? [
              {
                user,
                absenceCount,
                email: user.email!,
                recipientType: 'student' as const,
                section,
              },
            ]
          : [],
    );

    for (
      let start = 0;
      start < deliveries.length;
      start += EMAIL_DELIVERY_CONCURRENCY
    ) {
      await this.deliverBatch(
        deliveries.slice(start, start + EMAIL_DELIVERY_CONCURRENCY),
        result,
      );
    }

    return result;
  }

  async listSectionWarningCandidates(
    students: ReadonlyArray<{ id: number; absentCount: number }>,
  ): Promise<SectionAbsenceAlertCandidate[]> {
    const candidates = this.getSectionWarningCandidates(students);
    const users = await this.usersService.findByIds(
      candidates.map(([userId]) => userId),
    );
    const usersById = new Map(users.map((user) => [user.id, user]));

    return candidates.flatMap(([userId, absenceCount]) => {
      const user = usersById.get(userId);
      return user?.role === 'participant'
        ? [
            {
              userId,
              studentCode: user.code,
              fullname: user.fullname,
              absentCount: absenceCount,
              hasVerifiedEmail: this.hasVerifiedEmail(user),
            },
          ]
        : [];
    });
  }

  private getSectionWarningCandidates(
    students: ReadonlyArray<{ id: number; absentCount: number }>,
  ): Array<[number, number]> {
    const absenceCounts = new Map(
      students.map(({ id, absentCount }) => [id, absentCount]),
    );
    return [...absenceCounts.entries()].filter(
      ([, absenceCount]) =>
        absenceCount >= MINIMUM_SECTION_ABSENCES_FOR_FEEDBACK,
    );
  }

  private hasVerifiedEmail(user: User): user is User & { email: string } {
    return Boolean(user.emailVerified && user.email && isEmail(user.email));
  }

  private async deliverBatch(
    batch: AbsenceAlertDelivery[],
    result: SendAbsenceAlertsResult,
  ): Promise<void> {
    const outcomes = await Promise.all(
      batch.map(async (delivery) => {
        try {
          const sent = await this.sendOnce(delivery);
          return sent ? 'sent' : 'already-sent';
        } catch (error) {
          this.logger.error(
            `Failed to deliver ${delivery.section ? 'section ' : 'manual '}absence alert for user ${delivery.user.id} (${delivery.recipientType})`,
            error instanceof Error ? error.stack : undefined,
          );
          return 'failed';
        }
      }),
    );

    outcomes.forEach((outcome, index) => {
      const { recipientType } = batch[index];
      if (outcome === 'sent') {
        if (recipientType === 'student') result.sentStudentEmailCount += 1;
        else result.sentAdminEmailCount += 1;
      } else if (outcome === 'already-sent') {
        result.alreadySentCount += 1;
      } else {
        result.failedDeliveryCount += 1;
      }
    });
  }

  private getAdminRecipients(): string[] {
    const configured = this.configService.get<string>(
      'ATTENDANCE_ALERT_EMAIL_TO',
    );
    const recipients = [
      ...new Set(
        (configured ?? '')
          .split(',')
          .map((email) => email.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];

    if (
      recipients.length === 0 ||
      recipients.some((email) => !isEmail(email))
    ) {
      throw new ServiceUnavailableException({
        code: AttendanceSessionErrorCode.ABSENCE_ALERT_EMAIL_UNAVAILABLE,
        message:
          'Cần cấu hình ATTENDANCE_ALERT_EMAIL_TO trước khi gửi cảnh báo vắng học.',
      });
    }

    return recipients;
  }

  private async sendOnce(delivery: AbsenceAlertDelivery): Promise<boolean> {
    const recipientHash = createHash('sha256')
      .update(delivery.email.trim().toLowerCase())
      .digest('hex');
    const deliveryKey = `attendance:absence-alert:${
      delivery.section ? `section:${delivery.section.id}` : 'manual'
    }:${delivery.user.id}:${delivery.absenceCount}:${delivery.recipientType}:${recipientHash}`;
    if (await this.redisService.get(deliveryKey)) return false;

    await this.emailSenderService.sendAbsenceWarning(delivery.email, {
      recipientType: delivery.recipientType,
      studentName: delivery.user.fullname,
      studentCode: delivery.user.code,
      absenceCount: delivery.absenceCount,
      ...(delivery.section
        ? {
            courseName: delivery.section.courseName,
            sectionCode: delivery.section.code,
          }
        : {}),
    });
    await this.redisService.set(deliveryKey, 'sent');
    return true;
  }
}
