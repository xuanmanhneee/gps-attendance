import { mkdtemp, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activity, track } from '../../src/audit-log/request-activity';
import { requestEntries } from '../../src/audit-log/request-audit';
import { pruneLogs } from '../../src/common/logging/request-file';

describe('Nhật ký hoạt động', () => {
  it('ghi từ chối trước Integrity mà không lưu thông tin nhạy cảm', () => {
    const context = {
      userId: 5,
      sessionId: 2,
      member: true,
      result: 'REJECTED' as const,
      reasons: ['DUPLICATE_DEVICE'],
      token: 'secret',
      location: { latitude: 10 },
    };
    const events = requestEntries('/v0/attendance/check-in', 201, context);
    expect(events).toMatchObject([
      {
        actorId: 5,
        entityId: '2',
        action: 'CHECK_IN_REJECTED',
        reason: 'DUPLICATE_DEVICE',
        metadata: { integrity: 'NOT_EVALUATED' },
      },
    ]);
    expect(JSON.stringify(events)).not.toMatch(/secret|latitude/);
  });
  it('tách dữ liệu hai máy khi xử lý đồng thời', async () => {
    const events = await Promise.all(
      [1, 2].map((userId) =>
        activity.run({}, async () => {
          track({
            userId,
            sessionId: 2,
            member: true,
            shared: userId === 1,
            integrity: 'valid',
            result: 'REVIEW',
            play: { app: 'UNRECOGNIZED_VERSION' },
          });
          await Promise.resolve();
          return requestEntries(
            '/v0/attendance/check-in',
            201,
            activity.getStore()!,
          );
        }),
      ),
    );
    expect(events[0].map((e) => e.action)).toEqual([
      'CHECK_IN_REVIEW',
      'DEVICE_SHARED',
    ]);
    expect(events[1]).toMatchObject([
      { actorId: 2, metadata: { play: { app: 'UNRECOGNIZED_VERSION' } } },
    ]);
  });
  it('ghi nhận đăng nhập thất bại trước controller', () => {
    expect(requestEntries('/v0/admin/auth/login', 401, {})).toMatchObject([
      { action: 'LOGIN_FAILED', reason: 'HTTP_401' },
    ]);
    expect(
      requestEntries('/v0/user/auth/login', 200, { userId: 6 }),
    ).toMatchObject([{ action: 'LOGIN_SUCCESS', actorId: 6 }]);
    expect(requestEntries('/v0/user/auth/refresh', 401, {})).toEqual([]);
  });
  it('giữ 14 ngày UTC và bỏ qua file khác', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'attendance-test-'));
    try {
      for (const file of [
        'requests-2026-11-30.jsonl',
        'requests-2026-12-01.jsonl',
        'other.log',
      ])
        await writeFile(join(dir, file), '');
      await pruneLogs(dir, new Date('2026-12-14T10:00:00Z'));
      expect((await readdir(dir)).sort()).toEqual([
        'other.log',
        'requests-2026-12-01.jsonl',
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
