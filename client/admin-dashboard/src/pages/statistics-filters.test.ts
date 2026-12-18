import assert from 'node:assert/strict';
import test from 'node:test';
import { reportDates, reportWhere } from './statistics-filters.ts';

test('includes the full Vietnam day and defaults to 366 days', () => {
  const dates = reportDates(Date.parse('2026-12-17T17:00:00Z'));
  assert.deepEqual(dates, { from: '2025-12-18', until: '2026-12-18' });
  assert.deepEqual(reportWhere(dates, '5', 'A'), {
    openAt: { gte: '2025-12-17T17:00:00.000Z', lt: '2026-12-18T17:00:00.000Z' },
    sessionId: { equals: 5 },
    userCode: { equals: 'A' },
  });
  assert.equal(reportWhere({ ...dates, from: '2025-12-17' }), null);
  assert.equal(reportWhere({ ...dates, until: '' }), null);
});

test('requires a session when dates are cleared', () => {
  const dates = { from: '', until: '' };
  assert.equal(reportWhere(dates), null);
  assert.deepEqual(reportWhere(dates, '5'), { sessionId: { equals: 5 } });
});
