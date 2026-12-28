import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildSectionAttendanceMoodleCsv,
  sanitizeCsvCell,
} from './export-section-attendance-to-moodle-csv.ts';

describe('export-section-attendance-to-moodle-csv', () => {
  it('neutralizes CSV formula injection characters and quotes RFC 4180 cells', () => {
    assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(sanitizeCsvCell('+cmd'), "'+cmd");
    assert.equal(sanitizeCsvCell('-1+1'), "'-1+1");
    assert.equal(sanitizeCsvCell('@evil'), "'@evil");
    assert.equal(sanitizeCsvCell('Nguyễn, "An"'), '"Nguyễn, ""An"""');
    assert.equal(sanitizeCsvCell(9.5), '9.5');
    assert.equal(sanitizeCsvCell(null), '');
  });

  it('builds UTF-8 BOM CSV compatible with Moodle Gradebook', () => {
    const csv = buildSectionAttendanceMoodleCsv({
      section: {
        id: 14,
        code: 'CT1101-A1',
        course: { code: 'CT1101', name: 'Nhập môn CNTT' },
        term: { name: 'Học kỳ 1', academicYear: '2026-2027', semester: 1 },
      },
      sessions: [
        {
          id: 31,
          title: 'Buổi 1',
          openAt: '2026-12-20T01:00:00.000Z',
          closeAt: '2026-12-20T02:00:00.000Z',
        },
        {
          id: 32,
          title: 'Buổi 2',
          openAt: '2026-12-21T01:00:00.000Z',
          closeAt: '2026-12-21T02:00:00.000Z',
        },
      ],
      students: [
        {
          userId: 8,
          code: '2312718',
          fullname: '=Nguyễn Văn A',
          enrollmentStatus: 'active',
          records: [
            {
              sessionId: 31,
              status: 'present',
              checkedInAt: '2026-12-20T01:02:00.000Z',
            },
            {
              sessionId: 32,
              status: 'late',
              checkedInAt: '2026-12-21T01:15:00.000Z',
            },
          ],
        },
      ],
    });

    assert.ok(csv.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM');
    const lines = csv.slice(1).trimEnd().split('\r\n');
    assert.equal(lines.length, 2);
    assert.ok(lines[0]!.startsWith('ID number,Full name,Enrollment status,'));
    // 1.0 + 0.5 = 1.5 / 2 => 75% => 7.5/10
    assert.equal(lines[1], "2312718,'=Nguyễn Văn A,Đang học,1,1,0,0,2,7.5,75,1,0.5");
  });

  it('handles sections with zero finished sessions cleanly', () => {
    const csv = buildSectionAttendanceMoodleCsv({
      section: {
        id: 15,
        code: 'CT1102-A1',
        course: { code: 'CT1102', name: 'Cấu trúc dữ liệu' },
        term: { name: 'Học kỳ 2', academicYear: '2026-2027', semester: 2 },
      },
      sessions: [],
      students: [
        {
          userId: 9,
          code: '2312686',
          fullname: 'Trần Thị B',
          enrollmentStatus: 'active',
          records: [],
        },
      ],
    });

    const lines = csv.slice(1).trimEnd().split('\r\n');
    assert.equal(lines[1], '2312686,Trần Thị B,Đang học,0,0,0,0,0,0,0');
  });
});
