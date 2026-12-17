import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionWorkbook } from './export-session-records-to-excel.ts';
import { attendanceSummary } from '@gps-attendance/shared';

test('không lẫn chờ duyệt, chưa điểm danh và vắng hoặc xuất GPS', () => {
  const participants = (['pending', 'unmarked', 'locked'] as const).map(
    (reviewState, i) => ({
      user: { code: String(i), fullname: 'User', role: 'participant' as const },
      status: 'absent' as const,
      reviewState,
      checkedInAt: null,
      updatedAt: new Date().toISOString(),
    }),
  );
  const summary = attendanceSummary([
    ...participants,
    { status: 'late' },
    { status: 'excused' },
  ]);
  assert.equal(summary.absent, 1);
  assert.equal(summary.pending, 1);
  assert.equal(summary.unmarked, 1);
  assert.equal(summary.attendanceRate, 0.2);
  assert.equal(summary.completionRate, 0.4);
  assert.equal(attendanceSummary([]).attendanceRate, null);
  const workbook = sessionWorkbook({
    participants,
    plannedParticipants: null,
    provisional: true,
    id: 1,
    title: 'Demo',
    status: 'open',
    latitude: 12.3456789,
    longitude: 106,
    radius: 50,
    openAt: new Date().toISOString(),
    closeAt: new Date().toISOString(),
  });
  assert.deepEqual(workbook.SheetNames, ['Tổng hợp', 'Danh sách']);
  assert.equal(workbook.Sheets['Danh sách'].C2.v, 'Chờ duyệt');
  assert.equal(workbook.Sheets['Tổng hợp'].B3.v, 'Tạm tính');
  assert.doesNotMatch(JSON.stringify(workbook), /12\.3456789/);
});
