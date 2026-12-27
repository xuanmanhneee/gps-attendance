import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';

import { buildSectionAttendanceWorkbook } from './export-section-attendance-to-excel.ts';

describe('buildSectionAttendanceWorkbook', () => {
  it('creates a semester summary and a student-by-session attendance matrix', () => {
    const workbook = buildSectionAttendanceWorkbook({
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
          code: 'SV008',
          fullname: 'Sinh viên A',
          enrollmentStatus: 'active',
          records: [
            {
              sessionId: 31,
              status: 'late',
              checkedInAt: '2026-12-20T01:10:00.000Z',
            },
            { sessionId: 32, status: null, checkedInAt: null },
          ],
        },
      ],
    });

    assert.deepEqual(workbook.SheetNames, ['Tong_Hop', 'Ma_Tran_Diem_Danh']);
    const summary = XLSX.utils.sheet_to_json(workbook.Sheets.Tong_Hop!, {
      header: 1,
    }) as unknown[][];
    const matrix = XLSX.utils.sheet_to_json(
      workbook.Sheets.Ma_Tran_Diem_Danh!,
      { header: 1 },
    ) as unknown[][];
    assert.deepEqual(summary[5], ['Tổng sinh viên ghi danh', 1]);
    assert.deepEqual(summary[6], ['Số buổi đã kết thúc', 2]);
    assert.deepEqual(matrix[1], [
      1,
      'SV008',
      'Sinh viên A',
      'Đang học',
      'Đi trễ',
      '—',
    ]);
  });
});
