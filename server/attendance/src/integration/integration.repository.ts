export interface IntegrationClientCredential {
  id: number;
  apiKeyHash: string;
  rateLimitPerMin: number;
}

export interface IntegrationUnitRecord {
  id: number;
  externalCode: string | null;
  name: string;
  parentId: number | null;
  level: number;
}

export interface IntegrationUserRecord {
  id: number;
  code: string;
  fullname: string;
  role: string;
  unitId: number | null;
}

export interface IntegrationSessionRecord {
  id: number;
  integrationClientId: number | null;
  externalId: string | null;
  title: string;
  latitude: number;
  longitude: number;
  radius: number;
  openAt: Date;
  closeAt: Date;
  status: string;
  createdBy: number;
  finalizedAt: Date | null;
  participantIds: number[];
}

export interface DueWebhookDelivery {
  id: number;
  eventId: string;
  eventType: string;
  payload: unknown;
  attempts: number;
  webhookUrl: string;
  webhookSecret: string;
}

export interface WebhookAttemptResult {
  attempts: number;
  status: 'pending' | 'delivered' | 'failed';
  nextAttemptAt: Date;
  lastStatusCode: number | null;
  lastError: string | null;
  deliveredAt: Date | null;
}

export interface IIntegrationRepository {
  findActiveClientByApiKeyHash(
    apiKeyHash: string,
  ): Promise<IntegrationClientCredential | null>;
  findUnitByExternalCode(
    externalCode: string,
  ): Promise<IntegrationUnitRecord | null>;
  upsertUnit(input: {
    externalCode: string;
    name: string;
    parentId: number | null;
    level: number;
  }): Promise<IntegrationUnitRecord>;
  findUserByCode(code: string): Promise<IntegrationUserRecord | null>;
  findUsersByCodes(codes: string[]): Promise<IntegrationUserRecord[]>;
  findUsersByIds(ids: number[]): Promise<IntegrationUserRecord[]>;
  upsertUser(input: {
    code: string;
    fullname: string;
    role: 'participant' | 'organizer';
    unitId: number;
  }): Promise<void>;
  findSessionByExternalId(
    integrationClientId: number,
    externalId: string,
  ): Promise<IntegrationSessionRecord | null>;
  findDueWebhookDeliveries(now: Date, limit: number): Promise<DueWebhookDelivery[]>;
  updateWebhookAttempt(
    deliveryId: number,
    result: WebhookAttemptResult,
  ): Promise<void>;
}
