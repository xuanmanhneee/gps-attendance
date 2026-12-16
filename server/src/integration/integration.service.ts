import { UNIT_ACTION_CONFIRMATION } from '@gps-attendance/shared';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';

import { RecordsService } from '#records/records.service';
import { SessionsService } from '#sessions/sessions.service';
import { UnitService } from '#units/units.service';
import { UsersService } from '#user/users.service';
import type { AttendanceSession } from '#sessions/attendance-session.model';

import type {
  CreateIntegrationSessionDto,
  IntegrationTagDto,
  IntegrationUserDto,
  IntegrationUnitDto,
  SyncIntegrationUsersDto,
} from './dto/integration.dto';
import type { IIntegrationSessionLinkRepository } from './integration-session-link.repository';
import { INTEGRATION_SESSION_LINK_REPOSITORY } from './integration-session-link.token';
import type { IntegrationSessionLink } from './integration-session-link.model';
import { TagService } from '../tags/tag.service';

export interface SyncResult {
  created: number;
  updated: number;
  unchanged: number;
  failed: { key: string; code: string; message: string }[];
}

@Injectable()
export class IntegrationService {
  constructor(
    private readonly units: UnitService,
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    private readonly records: RecordsService,
    private readonly tags: TagService,
    @Inject(INTEGRATION_SESSION_LINK_REPOSITORY)
    private readonly sessionLinks: IIntegrationSessionLinkRepository,
  ) {}

  async syncUnits(input: IntegrationUnitDto[]): Promise<SyncResult> {
    const result: SyncResult = this.emptyResult();
    const pending = new Map(
      input.map((unit) => [unit.externalCode.trim(), unit]),
    );

    while (pending.size > 0) {
      let progressed = false;
      for (const [code, item] of pending) {
        const parentCode = item.parentCode?.trim() || null;
        const parent = parentCode
          ? await this.units.findByExternalCode(parentCode)
          : null;
        if (parentCode && !parent) continue;

        const existing = await this.units.findByExternalCode(code);
        if (!existing) {
          await this.units.create({
            externalCode: code,
            name: item.name.trim(),
            parentId: parent?.id ?? null,
          });
          result.created++;
        } else if (
          existing.name !== item.name.trim() ||
          existing.parentId !== (parent?.id ?? null)
        ) {
          await this.units.update(existing.id, {
            confirmation: UNIT_ACTION_CONFIRMATION,
            name: item.name.trim(),
            parentId: parent?.id ?? null,
          });
          result.updated++;
        } else {
          result.unchanged++;
        }

        pending.delete(code);
        progressed = true;
      }

      if (!progressed) {
        for (const [code, item] of pending) {
          result.failed.push({
            key: code,
            code: 'INTEGRATION_PARENT_UNIT_NOT_FOUND',
            message: `Không tìm thấy unit cha ${item.parentCode}`,
          });
        }
        break;
      }
    }
    return result;
  }

  async syncUsers(dto: SyncIntegrationUsersDto): Promise<SyncResult> {
    const result = this.emptyResult();
    for (const input of dto.users) {
      const code = input.code.trim();
      const unit = await this.units.findByExternalCode(input.unitCode.trim());
      if (!unit) {
        result.failed.push({
          key: code,
          code: 'INTEGRATION_UNIT_NOT_FOUND',
          message: `Không tìm thấy unit ${input.unitCode}`,
        });
        continue;
      }

      const outcome = await this.users.upsertByCode({
        code,
        fullname: input.fullname.trim(),
        role: input.role,
        unitId: unit.id,
      });
      result[outcome]++;
    }
    return result;
  }

  async syncTags(tags: IntegrationTagDto[]): Promise<SyncResult> {
    const result = this.emptyResult();
    for (const input of tags) {
      const externalCode = input.externalCode.trim();
      const organizer = await this.users.findByCode(input.organizerCode.trim());
      if (!organizer || organizer.role !== 'organizer') {
        result.failed.push({
          key: externalCode,
          code: 'INTEGRATION_ORGANIZER_NOT_FOUND',
          message: 'Không tìm thấy organizer',
        });
        continue;
      }

      const participantCodes = input.participantCodes.map((code) =>
        code.trim(),
      );
      const users = await this.users.findByCodes(participantCodes);
      const participants = new Map(
        users
          .filter((user) => user.role === 'participant')
          .map((user) => [user.code, user]),
      );
      const invalidCodes = participantCodes.filter(
        (code) => !participants.has(code),
      );
      if (!externalCode || invalidCodes.length > 0) {
        result.failed.push({
          key: externalCode || input.externalCode,
          code: 'INTEGRATION_PARTICIPANT_NOT_FOUND',
          message: `Tag chứa participant không hợp lệ: ${invalidCodes.join(', ')}`,
        });
        continue;
      }

      const synced = await this.tags.syncExternal(
        externalCode,
        input.name.trim(),
        organizer.id,
      );
      const rosterChanged = await this.tags.replaceUsers(
        synced.tag.id,
        participantCodes.map((code) => participants.get(code)!.id),
        organizer.id,
      );
      if (synced.created) {
        result.created++;
      } else if (synced.metadataChanged || rosterChanged) {
        result.updated++;
      } else {
        result.unchanged++;
      }
    }
    return result;
  }

  async createSession(
    dto: CreateIntegrationSessionDto,
  ): Promise<{ created: boolean; externalId: string }> {
    const normalized = this.normalizeSession(dto);
    if (
      !normalized.externalId ||
      !normalized.organizerCode ||
      normalized.participantCodes.some((code) => !code) ||
      new Set(normalized.participantCodes).size !==
        normalized.participantCodes.length
    ) {
      throw new UnprocessableEntityException({
        code: 'INTEGRATION_VALIDATION_FAILED',
        message: 'externalId và các mã người dùng phải khác rỗng, không trùng',
      });
    }
    const fingerprint = createHash('sha256')
      .update(JSON.stringify(normalized))
      .digest('hex');

    const existing = await this.sessionLinks.findByExternalId(
      normalized.externalId,
    );
    if (existing) return this.resolveExistingLink(existing, fingerprint);

    const codes = [normalized.organizerCode, ...normalized.participantCodes];
    const users = await this.users.findByCodes(codes);
    const byCode = new Map(users.map((user) => [user.code, user]));
    const unknownCodes = codes.filter((code) => !byCode.has(code));
    const organizer = byCode.get(normalized.organizerCode);
    const invalidParticipants = normalized.participantCodes.filter(
      (code) => byCode.get(code)?.role !== 'participant',
    );

    if (
      unknownCodes.length > 0 ||
      organizer?.role !== 'organizer' ||
      invalidParticipants.length > 0
    ) {
      throw new UnprocessableEntityException({
        code: 'INTEGRATION_UNKNOWN_CODES',
        message: 'Organizer hoặc danh sách participant không hợp lệ',
        unknownCodes,
      });
    }

    let link: IntegrationSessionLink;
    try {
      link = await this.sessionLinks.create({
        externalId: normalized.externalId,
        requestFingerprint: fingerprint,
      });
    } catch (error) {
      if (!this.isUniqueConstraint(error)) throw error;
      const concurrent = await this.sessionLinks.findByExternalId(
        normalized.externalId,
      );
      if (!concurrent) throw error;
      return this.resolveExistingLink(concurrent, fingerprint);
    }

    try {
      const session = await this.sessions.create(
        {
          title: normalized.title,
          latitude: normalized.latitude,
          longitude: normalized.longitude,
          radius: normalized.radius,
          openAt: normalized.openAt,
          closeAt: normalized.closeAt,
          participantCriteria: {
            codeFilter: { include: normalized.participantCodes, exclude: [] },
          },
        },
        organizer.id,
      );
      await this.sessionLinks.attachSession(link.id, session.id);
      return { created: true, externalId: normalized.externalId };
    } catch (error) {
      await this.sessionLinks.delete(link.id);
      throw error;
    }
  }

  async getSession(externalId: string) {
    const session = await this.requireSession(externalId);
    const criteria = await this.sessions.getPendingCriteria(session.id);
    const participantCount =
      criteria?.codeFilter?.include?.length ??
      (await this.records.findBySessionId(session.id)).length;
    return this.toSession(externalId, session, participantCount);
  }

  async getRecords(externalId: string) {
    const session = await this.requireSession(externalId);
    const records = await this.records.findBySessionId(session.id);
    const users = await this.users.findByIds(
      records.map((record) => record.userId),
    );
    const byId = new Map(users.map((user) => [user.id, user]));
    return {
      externalId,
      finalized: this.isFinalized(session),
      records: records.map((record) => {
        const user = byId.get(record.userId);
        if (!user) throw new Error(`User ${record.userId} not found`);
        return {
          code: user.code,
          fullname: user.fullname,
          status: record.status,
          checkedInAt: record.checkedInAt?.toISOString() ?? null,
        };
      }),
    };
  }

  async cancelSession(externalId: string) {
    const session = await this.requireSession(externalId);
    const current = await this.getSession(externalId);
    if (current.status === 'cancelled') return current;
    const cancelled = await this.sessions.cancel(session.id, session.createdBy);
    return this.toSession(externalId, cancelled, current.participantCount);
  }

  private async requireSession(externalId: string): Promise<AttendanceSession> {
    const link = await this.sessionLinks.findByExternalId(externalId);
    if (!link || !link.attendanceSessionId) {
      throw new NotFoundException({
        code: 'INTEGRATION_SESSION_NOT_FOUND',
        message: `Không tìm thấy session ${externalId}`,
      });
    }
    const session = await this.sessions.findById(link.attendanceSessionId);
    if (!session) {
      throw new Error(
        `Attendance session ${link.attendanceSessionId} not found`,
      );
    }
    return session;
  }

  private toSession(
    externalId: string,
    session: AttendanceSession,
    participantCount: number,
  ) {
    return {
      externalId,
      title: session.title,
      status: session.status,
      openAt: session.openAt.toISOString(),
      closeAt: session.closeAt.toISOString(),
      participantCount,
      finalized: this.isFinalized(session),
    };
  }

  private isFinalized(session: AttendanceSession): boolean {
    return session.finalizedAt != null;
  }

  private resolveExistingLink(
    link: {
      externalId: string;
      requestFingerprint: string;
      attendanceSessionId: number | null;
    },
    fingerprint: string,
  ) {
    if (link.requestFingerprint !== fingerprint) {
      throw new ConflictException({
        code: 'INTEGRATION_EXTERNAL_ID_CONFLICT',
        message: 'externalId đã tồn tại với nội dung khác',
      });
    }
    if (!link.attendanceSessionId) {
      // shortcut: a process crash between creating the link and the session leaves a retryable pending link; add stale-link recovery when integration is production-critical.
      throw new ServiceUnavailableException({
        code: 'INTEGRATION_SESSION_CREATION_PENDING',
        message: 'Session đang được tạo, hãy thử lại sau',
      });
    }
    return { created: false, externalId: link.externalId };
  }

  private isUniqueConstraint(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'P2002'
    );
  }

  private normalizeSession(dto: CreateIntegrationSessionDto) {
    return {
      externalId: dto.externalId.trim(),
      organizerCode: dto.organizerCode.trim(),
      title: dto.title.trim(),
      latitude: dto.latitude,
      longitude: dto.longitude,
      radius: dto.radius,
      openAt: new Date(dto.openAt).toISOString(),
      closeAt: new Date(dto.closeAt).toISOString(),
      participantCodes: [
        ...dto.participantCodes.map((code) => code.trim()),
      ].sort(),
    };
  }

  private emptyResult(): SyncResult {
    return { created: 0, updated: 0, unchanged: 0, failed: [] };
  }
}
