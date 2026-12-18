import type {
  CreateIntegrationSessionLinkInput,
  IntegrationSessionLink,
} from './integration-session-link.model';

export interface IIntegrationSessionLinkRepository {
  reportSessions(
    externalIds: string[],
    organizerCode: string,
  ): Promise<
    {
      id: number;
      externalId: string;
      createdBy: number;
      cancelled: boolean;
      openAt: Date;
      closeAt: Date;
      flushedAt: Date | null;
      size: number | null;
      revision: string;
    }[]
  >;
  create(
    input: CreateIntegrationSessionLinkInput,
  ): Promise<IntegrationSessionLink>;
  findByExternalId(externalId: string): Promise<IntegrationSessionLink | null>;
  attachSession(
    linkId: number,
    sessionId: number,
  ): Promise<IntegrationSessionLink>;
  delete(id: number): Promise<void>;
}
