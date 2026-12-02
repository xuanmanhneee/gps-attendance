import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  IntegrationErrorCode,
  type IntegrationAttendanceRecordResponse,
  type IntegrationSessionResponse,
  type IntegrationSyncResult,
} from '@gps-attendance/shared';

import { AttendanceRecordsService } from '../attendance-record/attendance-records.service';
import { AttendanceSessionsService } from '../attendance-sessions/attendance-sessions.service';
import {
  IIntegrationRepository,
  IntegrationSessionRecord,
  IntegrationUnitRecord,
} from './integration.repository';
import { INTEGRATION_REPOSITORY } from './integration.token';
import {
  CreateIntegrationSessionDto,
  IntegrationUnitDto,
  IntegrationUserDto,
  SyncUnitsDto,
  SyncUsersDto,
} from './dto/integration.dto';

export interface IntegrationClientRequest {
  id: number;
}

export interface CreateSessionOutcome {
  created: boolean;
  session: IntegrationSessionResponse;
}

type FailedItem = IntegrationSyncResult['failed'][number];

const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === 'P2002';

const isItemConstraintError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error.code === 'P2002' || error.code === 'P2003');

const normalizedText = (value: string): string => value.trim();

const normalizeCoordinate = (value: number): number =>
  Number(value.toFixed(7));

const normalizeRadius = (value: number): number => Number(value.toFixed(2));

@Injectable()
export class IntegrationService {
  constructor(
    @Inject(INTEGRATION_REPOSITORY)
    private readonly repository: IIntegrationRepository,
    private readonly attendanceSessionsService: AttendanceSessionsService,
    private readonly attendanceRecordsService: AttendanceRecordsService,
  ) {}

  async syncUnits(input: SyncUnitsDto): Promise<IntegrationSyncResult> {
    const result: IntegrationSyncResult = {
      created: 0,
      updated: 0,
      unchanged: 0,
      failed: [],
    };
    const items = input.units.map((unit) => ({
      ...unit,
      externalCode: normalizedText(unit.externalCode),
      name: normalizedText(unit.name),
      parentCode:
        unit.parentCode === null || unit.parentCode === undefined
          ? null
          : normalizedText(unit.parentCode),
    }));
    const counts = this.countBy(items.map((item) => item.externalCode));
    const duplicateCodes = new Set(
      [...counts].filter(([, count]) => count > 1).map(([code]) => code),
    );
    for (const code of duplicateCodes) {
      result.failed.push({
        key: code,
        code: 'INTEGRATION_DUPLICATE_EXTERNAL_CODE',
        message: 'externalCode bị lặp trong request',
      });
    }

    const pending = new Map<string, IntegrationUnitDto>(
      items
        .filter((item) => !duplicateCodes.has(item.externalCode))
        .map((item) => [item.externalCode, item]),
    );
    const completed = new Map<string, IntegrationUnitRecord>();
    const failedCodes = new Set(duplicateCodes);

    while (pending.size > 0) {
      let progressed = false;
      for (const [externalCode, item] of [...pending]) {
        const parentCode = item.parentCode;
        if (parentCode && failedCodes.has(parentCode)) {
          this.failUnit(result, failedCodes, externalCode, {
            key: externalCode,
            code: 'INTEGRATION_PARENT_SYNC_FAILED',
            message: `Không đồng bộ được đơn vị cha ${parentCode}`,
          });
          pending.delete(externalCode);
          progressed = true;
          continue;
        }

        if (parentCode && pending.has(parentCode) && !completed.has(parentCode)) {
          continue;
        }

        const parent = parentCode
          ? completed.get(parentCode) ??
            (await this.repository.findUnitByExternalCode(parentCode))
          : null;
        if (parentCode && !parent) {
          this.failUnit(result, failedCodes, externalCode, {
            key: externalCode,
            code: 'INTEGRATION_PARENT_NOT_FOUND',
            message: `Không tìm thấy đơn vị cha ${parentCode}`,
          });
          pending.delete(externalCode);
          progressed = true;
          continue;
        }

        const internalLevel = item.level - 1;
        const expectedLevel = parent ? parent.level + 1 : 0;
        if (internalLevel !== expectedLevel) {
          this.failUnit(result, failedCodes, externalCode, {
            key: externalCode,
            code: 'INTEGRATION_UNIT_LEVEL_MISMATCH',
            message: 'level không khớp với cấp của đơn vị cha',
          });
          pending.delete(externalCode);
          progressed = true;
          continue;
        }

        const existing =
          completed.get(externalCode) ??
          (await this.repository.findUnitByExternalCode(externalCode));
        const unchanged =
          existing !== null &&
          existing !== undefined &&
          existing.name === item.name &&
          existing.parentId === (parent?.id ?? null) &&
          existing.level === internalLevel;

        let saved: IntegrationUnitRecord;
        try {
          saved = await this.repository.upsertUnit({
            externalCode,
            name: item.name,
            parentId: parent?.id ?? null,
            level: internalLevel,
          });
        } catch (error) {
          if (!isItemConstraintError(error)) throw error;
          this.failUnit(result, failedCodes, externalCode, {
            key: externalCode,
            code: 'INTEGRATION_UNIT_SYNC_FAILED',
            message: 'Không thể lưu đơn vị do xung đột dữ liệu',
          });
          pending.delete(externalCode);
          progressed = true;
          continue;
        }
        if (unchanged) result.unchanged += 1;
        else if (existing) result.updated += 1;
        else result.created += 1;

        completed.set(externalCode, saved);
        pending.delete(externalCode);
        progressed = true;
      }

      if (!progressed) {
        const cycleCodes = this.findCycles(pending);
        for (const [externalCode, item] of pending) {
          const isCycleMember = cycleCodes.has(externalCode);
          this.failUnit(result, failedCodes, externalCode, {
            key: externalCode,
            code: isCycleMember
              ? 'INTEGRATION_UNIT_CYCLE'
              : 'INTEGRATION_PARENT_SYNC_FAILED',
            message: isCycleMember
              ? 'Cây đơn vị có chu trình cha-con'
              : `Không thể xử lý đơn vị cha ${item.parentCode ?? ''}`,
          });
        }
        pending.clear();
      }
    }

    return result;
  }

  async syncUsers(input: SyncUsersDto): Promise<IntegrationSyncResult> {
    const result: IntegrationSyncResult = {
      created: 0,
      updated: 0,
      unchanged: 0,
      failed: [],
    };
    const items = input.users.map((user) => ({
      ...user,
      code: normalizedText(user.code),
      fullname: normalizedText(user.fullname),
      unitCode: normalizedText(user.unitCode),
    }));
    const counts = this.countBy(items.map((item) => item.code));
    const duplicateCodes = new Set(
      [...counts].filter(([, count]) => count > 1).map(([code]) => code),
    );
    for (const code of duplicateCodes) {
      result.failed.push({
        key: code,
        code: 'INTEGRATION_DUPLICATE_USER_CODE',
        message: 'code bị lặp trong request',
      });
    }

    for (const item of items) {
      if (duplicateCodes.has(item.code)) continue;

      const unit = await this.repository.findUnitByExternalCode(item.unitCode);
      if (!unit) {
        result.failed.push({
          key: item.code,
          code: 'INTEGRATION_UNIT_NOT_FOUND',
          message: `Không tìm thấy unitCode ${item.unitCode}`,
        });
        continue;
      }

      const existing = await this.repository.findUserByCode(item.code);
      if (
        existing?.fullname === item.fullname &&
        existing.role === item.role &&
        existing.unitId === unit.id
      ) {
        result.unchanged += 1;
        continue;
      }

      try {
        await this.repository.upsertUser({
          code: item.code,
          fullname: item.fullname,
          role: item.role,
          unitId: unit.id,
        });
      } catch (error) {
        if (!isItemConstraintError(error)) throw error;
        result.failed.push({
          key: item.code,
          code: 'INTEGRATION_USER_SYNC_FAILED',
          message: 'Không thể lưu hồ sơ do xung đột dữ liệu',
        });
        continue;
      }
      if (existing) result.updated += 1;
      else result.created += 1;
    }

    return result;
  }

  async createSession(
    client: IntegrationClientRequest,
    input: CreateIntegrationSessionDto,
  ): Promise<CreateSessionOutcome> {
    const externalId = normalizedText(input.externalId);
    const lecturerCode = normalizedText(input.lecturerCode);
    const title = normalizedText(input.title);
    const studentCodes = input.studentCodes.map(normalizedText);
    if (new Set(studentCodes).size !== studentCodes.length) {
      throw new BadRequestException({
        code: IntegrationErrorCode.VALIDATION_FAILED,
        message: 'studentCodes phải duy nhất sau khi loại bỏ khoảng trắng',
      });
    }

    const openAt = new Date(input.openAt);
    const closeAt = new Date(input.closeAt);
    if (
      !Number.isFinite(openAt.getTime()) ||
      !Number.isFinite(closeAt.getTime()) ||
      closeAt <= openAt ||
      closeAt <= new Date()
    ) {
      throw new UnprocessableEntityException({
        code: IntegrationErrorCode.INVALID_TIME_RANGE,
        message: 'closeAt phải ở tương lai và sau openAt',
      });
    }

    const normalizedLatitude = normalizeCoordinate(input.latitude);
    const normalizedLongitude = normalizeCoordinate(input.longitude);
    const normalizedRadius = normalizeRadius(input.radius);
    if (normalizedRadius <= 0) {
      throw new BadRequestException({
        code: IntegrationErrorCode.VALIDATION_FAILED,
        message: 'radius phải dương sau khi chuẩn hóa',
      });
    }

    const users = await this.repository.findUsersByCodes([
      ...studentCodes,
      lecturerCode,
    ]);
    const usersByCode = new Map(users.map((user) => [user.code, user]));
    const unknownCodes = studentCodes.filter(
      (code) => usersByCode.get(code)?.role !== 'participant',
    );
    if (unknownCodes.length > 0) {
      throw new UnprocessableEntityException({
        code: IntegrationErrorCode.UNKNOWN_CODES,
        message: 'Một hoặc nhiều studentCodes không tồn tại hoặc không phải participant',
        unknownCodes,
      });
    }

    const lecturer = usersByCode.get(lecturerCode);
    if (!lecturer || lecturer.role !== 'organizer') {
      throw new UnprocessableEntityException({
        code: IntegrationErrorCode.LECTURER_INVALID,
        message: 'lecturerCode không tồn tại hoặc không có role organizer',
      });
    }

    const participantIds = studentCodes
      .map((code) => usersByCode.get(code)!.id)
      .sort((left, right) => left - right);
    const existing = await this.repository.findSessionByExternalId(
      client.id,
      externalId,
    );
    if (existing) {
      return this.resolveIdempotentResult(existing, {
        externalId,
        lecturerId: lecturer.id,
        title,
        latitude: normalizedLatitude,
        longitude: normalizedLongitude,
        radius: normalizedRadius,
        openAt,
        closeAt,
        participantIds,
      });
    }

    try {
      const session =
        await this.attendanceSessionsService.createIntegrationSession({
          integrationClientId: client.id,
          externalId,
          title,
          latitude: normalizedLatitude,
          longitude: normalizedLongitude,
          radius: normalizedRadius,
          openAt,
          closeAt,
          createdBy: lecturer.id,
          userIds: participantIds,
        });
      return {
        created: true,
        session: this.toSessionResponse({
          id: session.id,
          integrationClientId: client.id,
          externalId,
          title: session.title,
          latitude: session.latitude,
          longitude: session.longitude,
          radius: session.radius,
          openAt: session.openAt,
          closeAt: session.closeAt,
          status: session.status,
          createdBy: lecturer.id,
          finalizedAt: session.finalizedAt ?? null,
          participantIds,
        }),
      };
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;

      const raced = await this.repository.findSessionByExternalId(
        client.id,
        externalId,
      );
      if (!raced) throw error;
      return this.resolveIdempotentResult(raced, {
        externalId,
        lecturerId: lecturer.id,
        title,
        latitude: normalizedLatitude,
        longitude: normalizedLongitude,
        radius: normalizedRadius,
        openAt,
        closeAt,
        participantIds,
      });
    }
  }

  async getSession(
    client: IntegrationClientRequest,
    externalId: string,
  ): Promise<IntegrationSessionResponse> {
    return this.toSessionResponse(
      await this.requireSession(client.id, externalId),
    );
  }

  async getSessionRecords(
    client: IntegrationClientRequest,
    externalId: string,
  ): Promise<{
    externalId: string;
    finalized: boolean;
    records: IntegrationAttendanceRecordResponse[];
  }> {
    const session = await this.requireSession(client.id, externalId);
    const [records, users] = await Promise.all([
      this.attendanceRecordsService.findBySessionId(session.id),
      this.repository.findUsersByIds(session.participantIds),
    ]);
    const usersById = new Map(users.map((user) => [user.id, user]));

    return {
      externalId: this.requireExternalId(session),
      finalized: this.isFinalized(session),
      records: records.map((record) => {
        const user = usersById.get(record.userId);
        if (!user) {
          throw new Error(
            `Missing user ${record.userId} in integration session ${session.id}`,
          );
        }
        return {
          code: user.code,
          fullname: user.fullname,
          status: record.status,
          checkedInAt: record.checkedInAt?.toISOString() ?? null,
        };
      }),
    };
  }

  async cancelSession(
    client: IntegrationClientRequest,
    externalId: string,
  ): Promise<IntegrationSessionResponse> {
    const session = await this.requireSession(client.id, externalId);
    if (session.status === 'cancelled') return this.toSessionResponse(session);
    if (this.toStatus(session) === 'closed') {
      throw new ConflictException({
        code: IntegrationErrorCode.SESSION_NOT_CANCELLABLE,
        message: 'Phiên đã đóng và không thể hủy',
      });
    }

    try {
      await this.attendanceSessionsService.cancel(session.id, {
        userId: session.createdBy,
        role: 'organizer',
      });
    } catch (error) {
      if (error instanceof ConflictException) {
        throw new ConflictException({
          code: IntegrationErrorCode.SESSION_NOT_CANCELLABLE,
          message: 'Phiên đã đóng và không thể hủy',
        });
      }
      throw error;
    }

    return this.toSessionResponse(
      await this.requireSession(client.id, externalId),
    );
  }

  private async requireSession(
    clientId: number,
    externalId: string,
  ): Promise<IntegrationSessionRecord> {
    const normalizedId = normalizedText(externalId);
    const session = await this.repository.findSessionByExternalId(
      clientId,
      normalizedId,
    );
    if (!session) {
      throw new NotFoundException({
        code: IntegrationErrorCode.SESSION_NOT_FOUND,
        message: `Không tìm thấy phiên externalId=${normalizedId}`,
      });
    }
    return session;
  }

  private resolveIdempotentResult(
    existing: IntegrationSessionRecord,
    input: {
      externalId: string;
      lecturerId: number;
      title: string;
      latitude: number;
      longitude: number;
      radius: number;
      openAt: Date;
      closeAt: Date;
      participantIds: number[];
    },
  ): CreateSessionOutcome {
    const existingParticipantIds = [...existing.participantIds].sort(
      (left, right) => left - right,
    );
    const sameContent =
      existing.integrationClientId !== null &&
      existing.integrationClientId !== undefined &&
      existing.externalId === input.externalId &&
      existing.createdBy === input.lecturerId &&
      existing.title === input.title &&
      normalizeCoordinate(existing.latitude) === input.latitude &&
      normalizeCoordinate(existing.longitude) === input.longitude &&
      normalizeRadius(existing.radius) === input.radius &&
      existing.openAt.getTime() === input.openAt.getTime() &&
      existing.closeAt.getTime() === input.closeAt.getTime() &&
      JSON.stringify(existingParticipantIds) ===
        JSON.stringify(input.participantIds);

    if (!sameContent) {
      throw new ConflictException({
        code: IntegrationErrorCode.EXTERNAL_ID_CONFLICT,
        message: 'externalId đã được dùng với nội dung khác',
      });
    }
    return { created: false, session: this.toSessionResponse(existing) };
  }

  private toSessionResponse(
    session: IntegrationSessionRecord,
  ): IntegrationSessionResponse {
    return {
      externalId: this.requireExternalId(session),
      title: session.title,
      status: this.toStatus(session),
      openAt: session.openAt.toISOString(),
      closeAt: session.closeAt.toISOString(),
      finalized: this.isFinalized(session),
      participantCount: session.participantIds.length,
    };
  }

  private toStatus(
    session: IntegrationSessionRecord,
  ): IntegrationSessionResponse['status'] {
    if (session.status === 'cancelled') return 'cancelled';
    const now = new Date();
    if (now < session.openAt) return 'pending';
    if (now <= session.closeAt) return 'open';
    return 'closed';
  }

  private isFinalized(session: IntegrationSessionRecord): boolean {
    return session.status !== 'cancelled' && session.finalizedAt !== null;
  }

  private requireExternalId(session: IntegrationSessionRecord): string {
    if (
      session.integrationClientId === null ||
      session.integrationClientId === undefined ||
      session.externalId === null ||
      session.externalId === undefined
    ) {
      throw new Error(
        `Attendance session ${session.id} is missing integration identifiers`,
      );
    }
    return session.externalId;
  }

  private countBy(values: string[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const value of values) {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return counts;
  }

  private failUnit(
    result: IntegrationSyncResult,
    failedCodes: Set<string>,
    externalCode: string,
    failure: FailedItem,
  ): void {
    result.failed.push(failure);
    failedCodes.add(externalCode);
  }

  private findCycles(
    pending: Map<string, IntegrationUnitDto>,
  ): Set<string> {
    const state = new Map<string, 'visiting' | 'done'>();
    const stack: string[] = [];
    const cycles = new Set<string>();

    const visit = (externalCode: string) => {
      const currentState = state.get(externalCode);
      if (currentState === 'done') return;
      if (currentState === 'visiting') {
        const cycleStart = stack.indexOf(externalCode);
        for (const member of stack.slice(cycleStart)) cycles.add(member);
        return;
      }

      state.set(externalCode, 'visiting');
      stack.push(externalCode);
      const parentCode = pending.get(externalCode)?.parentCode;
      if (parentCode && pending.has(parentCode)) visit(parentCode);
      stack.pop();
      state.set(externalCode, 'done');
    };

    for (const externalCode of pending.keys()) visit(externalCode);
    return cycles;
  }
}
