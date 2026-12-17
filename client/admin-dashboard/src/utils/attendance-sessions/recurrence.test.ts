import test from 'node:test';
import assert from 'node:assert/strict';
import { occurrences } from './recurrence.ts';
test('lặp qua năm mới và qua nửa đêm', () => {
  const rows = occurrences(
    '2026-12-31T23:30',
    '2027-01-01T00:30',
    '2027-01-07',
    [4],
  );
  assert.equal(rows.length, 2);
  assert.equal(new Date(rows[1].closeAt).getDate(), 8);
  assert.equal(new Date(rows[1].openAt).getHours(), 23);
});
