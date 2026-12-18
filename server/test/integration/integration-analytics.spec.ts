import { ConflictException, NotFoundException } from '@nestjs/common';
import { validateSync } from 'class-validator';
import { IntegrationAnalyticsDto } from '../../src/integration/dto/integration.dto';
import { IntegrationAnalyticsService } from '../../src/integration/integration-analytics.service';

describe('Integration analytics', () => {
  const dto = {
    externalIds: ['lesson'],
    organizerCode: 'OWNER',
    scope: 'finalized' as const,
    skip: 0,
  };
  const session = {
    externalId: 'lesson',
    id: 42,
    createdBy: 7,
    openAt: new Date(0),
    closeAt: new Date(1),
    flushedAt: new Date(2),
    cancelled: false,
    size: 1,
    revision: 'v1',
  };
  function setup() {
    const links = { reportSessions: jest.fn().mockResolvedValue([session]) };
    const analytics = {
      query: jest.fn().mockResolvedValue({
        asOf: new Date().toISOString(),
        rows: [{ sessionId: 42, userCode: 'P', present: 1 }],
        hasMore: false,
      }),
    };
    return {
      links,
      analytics,
      service: new IntegrationAnalyticsService(
        links as never,
        analytics as never,
      ),
    };
  }
  it('requires a bounded unique selection', () => {
    for (const externalIds of [
      [],
      ['a', 'a'],
      Array.from({ length: 101 }, (_, i) => String(i)),
    ]) {
      expect(
        validateSync(
          Object.assign(new IntegrationAnalyticsDto(), dto, { externalIds }),
        ).length,
      ).toBeGreaterThan(0);
    }
  });
  it('rejects partial ownership before accessing analytics', async () => {
    const { service, analytics, links } = setup();
    await expect(
      service.query({ ...dto, externalIds: ['lesson', 'foreign'] }),
    ).rejects.toThrow(NotFoundException);
    expect(links.reportSessions).toHaveBeenCalledWith(
      ['lesson', 'foreign'],
      'OWNER',
    );
    expect(analytics.query).not.toHaveBeenCalled();
  });
  it('scopes rows to the mapped organizer and only exposes external identifiers', async () => {
    const { service, analytics } = setup();
    const result = await service.query(dto);
    expect(analytics.query).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, role: 'organizer' }),
      expect.objectContaining({
        where: { sessionId: { in: [42] } },
        take: 500,
        scope: 'finalized',
      }),
    );
    expect(result.rows).toEqual([
      { externalId: 'lesson', userCode: 'P', present: 1 },
    ]);
    expect(result.sessions[0].finalized).toBe(true);
  });
  it('rejects a revision change during the read', async () => {
    const { service, links } = setup();
    links.reportSessions
      .mockResolvedValueOnce([session])
      .mockResolvedValueOnce([{ ...session, revision: 'v2' }]);
    await expect(service.query(dto)).rejects.toThrow(ConflictException);
  });
});
