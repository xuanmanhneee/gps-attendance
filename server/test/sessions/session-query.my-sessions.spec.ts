import { authenticated } from '../security/actor';
import { SessionQueryService } from '../../src/sessions/session-query.service';

const session = {
  id: 7,
  title: 'Buổi 1',
  latitude: 10.123456,
  longitude: 106.654321,
  radius: 100,
  openAt: new Date('2026-10-24T09:00:00.000Z'),
  closeAt: new Date('2026-10-24T10:00:00.000Z'),
  status: 'open',
  createdBy: 1,
  createdAt: new Date('2026-10-24T08:00:00.000Z'),
  updatedAt: new Date('2026-10-24T08:00:00.000Z'),
};

describe('SessionQueryService.getMySessions', () => {
  const sessions = { findByIds: jest.fn() };
  const records = { findByUser: jest.fn() };
  const reviews = { hasPendingReview: jest.fn() };
  const service = authenticated(
    new SessionQueryService(
      sessions as never,
      records as never,
      {} as never,
      {} as never,
      reviews as never,
    ),
  );

  it('lịch dùng criteria trước khi chốt, đổi thành viên không tạo record và không lộ GPS', async () => {
    const resolveUserIds = jest
      .fn()
      .mockResolvedValueOnce([3])
      .mockResolvedValue([]);
    const query = authenticated(
      new SessionQueryService(
        {
          participantSessions: jest
            .fn()
            .mockResolvedValue([{ ...session, status: 'pending' }]),
          getPendingCriteria: jest.fn().mockResolvedValue({}),
        } as never,
        { getBySessionAndUser: jest.fn().mockResolvedValue(null) } as never,
        {} as never,
        { resolveUserIds } as never,
        reviews as never,
      ),
    );
    const opts = {
      scope: 'calendar' as const,
      from: '2026-10-24',
      until: '2026-10-25',
    };
    const [row] = await query.getMySessions(3, opts);
    expect(row.id).toBe(7);
    for (const key of ['latitude', 'longitude', 'radius'])
      expect(row).not.toHaveProperty(key);
    expect(await query.getMySessions(3, opts)).toEqual([]);
  });

  it('chỉ lấy trạng thái chờ duyệt của chính người dùng trong thời gian còn duyệt được', async () => {
    sessions.findByIds.mockResolvedValue([
      { ...session, closeAt: new Date(Date.now() + 60000) },
      { ...session, id: 8, status: 'closed', closeAt: new Date() },
      { ...session, id: 9, status: 'closed', closeAt: new Date(0) },
      { ...session, id: 10, closeAt: new Date(Date.now() + 60000) },
      { ...session, id: 11, closeAt: new Date(Date.now() + 60000) },
    ]);
    records.findByUser.mockResolvedValue(
      [7, 8, 9, 10, 11].map((sessionId) => ({
        sessionId,
        status: sessionId === 11 ? 'present' : 'absent',
        checkedInAt: null,
        updateBy: sessionId === 10 ? 42 : null,
      })),
    );
    reviews.hasPendingReview.mockResolvedValue(true);
    const mine = await service.getMySessions(3);
    expect(mine.map((s) => s.myAttendance.reviewState)).toEqual([
      'pending',
      'pending',
      undefined,
      'locked',
      undefined,
    ]);
    expect(reviews.hasPendingReview.mock.calls).toEqual([
      [7, 3],
      [8, 3],
    ]);
  });

  it('không trả tọa độ và bán kính cho participant', async () => {
    records.findByUser.mockResolvedValue([
      { sessionId: 7, status: 'absent', checkedInAt: null },
    ]);
    sessions.findByIds.mockResolvedValue([session]);

    const [mine] = await service.getMySessions(3);

    expect(mine).toMatchObject({ id: 7, title: 'Buổi 1', status: 'open' });
    expect(mine).not.toHaveProperty('latitude');
    expect(mine).not.toHaveProperty('longitude');
    expect(mine).not.toHaveProperty('radius');
    // Chặn cả trường hợp lộ qua tên khác: không số nào của tọa độ xuất hiện.
    const json = JSON.stringify(mine);
    expect(json).not.toContain('10.123456');
    expect(json).not.toContain('106.654321');
  });
});
