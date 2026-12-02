import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/database/prisma.service';
import type {
  DueWebhookDelivery,
  IIntegrationRepository,
  IntegrationClientCredential,
  IntegrationSessionRecord,
  IntegrationUnitRecord,
  IntegrationUserRecord,
  WebhookAttemptResult,
} from '../../integration.repository';

@Injectable()
export class PrismaIntegrationRepository implements IIntegrationRepository {
  constructor(private readonly prisma: PrismaService) {}

  findActiveClientByApiKeyHash(
    apiKeyHash: string,
  ): Promise<IntegrationClientCredential | null> {
    return this.prisma.integrationClient.findFirst({
      where: { apiKeyHash, isActive: true },
      select: { id: true, apiKeyHash: true, rateLimitPerMin: true },
    });
  }

  async findUnitByExternalCode(
    externalCode: string,
  ): Promise<IntegrationUnitRecord | null> {
    return this.prisma.unit.findUnique({
      where: { externalCode },
      select: {
        id: true,
        externalCode: true,
        name: true,
        parentId: true,
        level: true,
      },
    });
  }

  upsertUnit(input: {
    externalCode: string;
    name: string;
    parentId: number | null;
    level: number;
  }): Promise<IntegrationUnitRecord> {
    return this.prisma.unit.upsert({
      where: { externalCode: input.externalCode },
      create: input,
      update: {
        name: input.name,
        parentId: input.parentId,
        level: input.level,
      },
      select: {
        id: true,
        externalCode: true,
        name: true,
        parentId: true,
        level: true,
      },
    });
  }

  async findUserByCode(code: string): Promise<IntegrationUserRecord | null> {
    return this.prisma.user.findUnique({
      where: { code },
      select: { id: true, code: true, fullname: true, role: true, unitId: true },
    });
  }

  async findUsersByCodes(codes: string[]): Promise<IntegrationUserRecord[]> {
    return this.prisma.user.findMany({
      where: { code: { in: codes } },
      select: { id: true, code: true, fullname: true, role: true, unitId: true },
    });
  }

  async findUsersByIds(ids: number[]): Promise<IntegrationUserRecord[]> {
    if (ids.length === 0) return [];
    return this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, code: true, fullname: true, role: true, unitId: true },
    });
  }

  async upsertUser(input: {
    code: string;
    fullname: string;
    role: 'participant' | 'organizer';
    unitId: number;
  }): Promise<void> {
    await this.prisma.user.upsert({
      where: { code: input.code },
      create: input,
      update: {
        fullname: input.fullname,
        role: input.role,
        unitId: input.unitId,
      },
    });
  }

  async findSessionByExternalId(
    integrationClientId: number,
    externalId: string,
  ): Promise<IntegrationSessionRecord | null> {
    const session = await this.prisma.attendanceSession.findUnique({
      where: {
        integrationClientId_externalId: { integrationClientId, externalId },
      },
      include: { attendanceRecords: { select: { userId: true } } },
    });
    if (!session) return null;

    return {
      id: session.id,
      integrationClientId: session.integrationClientId,
      externalId: session.externalId,
      title: session.title,
      latitude: Number(session.latitude),
      longitude: Number(session.longitude),
      radius: Number(session.radius),
      openAt: session.openAt,
      closeAt: session.closeAt,
      status: session.status,
      createdBy: session.createdBy,
      finalizedAt: session.finalizedAt,
      participantIds: session.attendanceRecords.map((record) => record.userId),
    };
  }

  async findDueWebhookDeliveries(
    now: Date,
    limit: number,
  ): Promise<DueWebhookDelivery[]> {
    const deliveries = await this.prisma.webhookDelivery.findMany({
      where: { status: 'pending', nextAttemptAt: { lte: now } },
      orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }],
      take: limit,
      include: {
        integrationClient: {
          select: { webhookUrl: true, webhookSecret: true },
        },
      },
    });

    return deliveries.map((delivery) => ({
      id: delivery.id,
      eventId: delivery.eventId,
      eventType: delivery.eventType,
      payload: delivery.payload,
      attempts: delivery.attempts,
      webhookUrl: delivery.integrationClient.webhookUrl,
      webhookSecret: delivery.integrationClient.webhookSecret,
    }));
  }

  async updateWebhookAttempt(
    deliveryId: number,
    result: WebhookAttemptResult,
  ): Promise<void> {
    await this.prisma.webhookDelivery.update({
      where: { id: deliveryId },
      data: {
        attempts: result.attempts,
        status: result.status,
        nextAttemptAt: result.nextAttemptAt,
        lastStatusCode: result.lastStatusCode,
        lastError: result.lastError,
        deliveredAt: result.deliveredAt,
      },
    });
  }
}
