import { AttendanceSessionsController } from './attendance-sessions.controller';

describe('AttendanceSessionsController live attendance conditional responses', () => {
  const user = {
    userId: 7,
    username: 'lecturer',
    role: 'organizer' as const,
  };

  it('sends a bodyless 304 when the live snapshot is unchanged', async () => {
    const queryService = {
      getLiveSnapshot: jest
        .fn()
        .mockResolvedValue({ etag: '"v12"', notModified: true }),
    };
    const response = {
      header: jest.fn().mockReturnThis(),
      code: jest.fn().mockReturnThis(),
      send: jest.fn(),
    };
    const controller = new AttendanceSessionsController(
      {} as never,
      queryService as never,
    );

    await controller.getLiveSnapshot(5, user, '"v12"', response as never);

    expect(queryService.getLiveSnapshot).toHaveBeenCalledWith(
      5,
      user,
      '"v12"',
    );
    expect(response.header).toHaveBeenCalledWith('ETag', '"v12"');
    expect(response.header).toHaveBeenCalledWith(
      'Cache-Control',
      'no-cache',
    );
    expect(response.code).toHaveBeenCalledWith(304);
    expect(response.send).toHaveBeenCalledWith();
  });

  it('returns the standard response envelope with an ETag when the snapshot changed', async () => {
    const snapshot = { sessionStatus: 'open', records: [] };
    const queryService = {
      getLiveSnapshot: jest
        .fn()
        .mockResolvedValue({ etag: '"v13"', notModified: false, snapshot }),
    };
    const response = {
      header: jest.fn().mockReturnThis(),
      code: jest.fn().mockReturnThis(),
      send: jest.fn(),
    };
    const controller = new AttendanceSessionsController(
      {} as never,
      queryService as never,
    );

    await controller.getLiveSnapshot(5, user, '"v12"', response as never);

    expect(response.code).toHaveBeenCalledWith(200);
    expect(response.send).toHaveBeenCalledWith({
      success: true,
      data: snapshot,
    });
  });
});
