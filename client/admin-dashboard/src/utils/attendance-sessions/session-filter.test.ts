import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { vi } from '../../i18n/translations/vi.ts';
import { en } from '../../i18n/translations/en.ts';
import {
  createLoadTracker,
  isValidOrganizerUserId,
  resolveSessionListScope,
} from './session-filter.ts';

describe('resolveSessionListScope', () => {
  it('Tất cả organizer (null) → dùng API danh sách toàn bộ', () => {
    assert.deepEqual(resolveSessionListScope(null), { scope: 'all' });
  });

  it('Chọn một organizer hợp lệ → dùng created-by với userId đó', () => {
    assert.deepEqual(resolveSessionListScope(12), {
      scope: 'created-by',
      createdByUserId: 12,
    });
  });

  it('userId không hợp lệ → trả null để UI KHÔNG gọi API nào cả', () => {
    for (const invalid of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(resolveSessionListScope(invalid), null, `case ${invalid}`);
    }
  });

  it('id hợp lệ theo guard API client: số nguyên dương', () => {
    assert.equal(isValidOrganizerUserId(1), true);
    assert.equal(isValidOrganizerUserId('12'), false);
    assert.equal(isValidOrganizerUserId(null), false);
  });
});

describe('createLoadTracker (chặn stale response khi đổi organizer)', () => {
  it('response của request cũ hoàn thành sau request mới bị bỏ qua', () => {
    const tracker = createLoadTracker();

    const first = tracker.begin();
    assert.equal(tracker.isActive(first), true);

    // Admin đổi organizer → request mới bắt đầu.
    const second = tracker.begin();
    assert.equal(tracker.isActive(first), false);
    assert.equal(tracker.isActive(second), true);
  });

  it('lỗi của request cũ sau khi đổi không được ghi state', () => {
    const tracker = createLoadTracker();

    const stale = tracker.begin();
    tracker.begin();

    // Mô phỏng: catch của request cũ chạy muộn → phải bỏ qua setError.
    assert.equal(tracker.isActive(stale), false);
  });

  it('request cũ kết thúc muộn không được tắt loading của request mới', () => {
    const tracker = createLoadTracker();

    const stale = tracker.begin();
    const fresh = tracker.begin();

    assert.equal(tracker.isActive(stale), false);
    assert.equal(tracker.isActive(fresh), true);
  });
});

describe('i18n bộ lọc organizer có đủ key ở vi và en', () => {
  const KEYS = [
    'sessions.filter.label',
    'sessions.filter.allOrganizers',
    'sessions.filter.loading',
    'sessions.filter.loadError',
    'sessions.filter.invalidOrganizer',
  ] as const;

  for (const key of KEYS) {
    it(`key ${key} tồn tại trong vi và en`, () => {
      assert.ok(key in vi);
      assert.ok(key in en);
    });
  }
});
