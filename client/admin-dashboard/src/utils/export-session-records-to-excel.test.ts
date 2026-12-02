import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';

import { buildSessionRecordsWorkbook } from './export-session-records-to-excel.ts';

describe('buildSessionRecordsWorkbook', () => {
  it('creates the summary and detail sheets with status, unit, GPS and device data', () => {
    const workbook = buildSessionRecordsWorkbook({
      id: 12,
      title: 'Session test',
      latitude: 10,
      longitude: 106,
      radius: 50,
      openAt: '2026-12-10T09:00:00.000Z',
      closeAt: '2026-12-10T10:00:00.000Z',
      status: 'closed',
      lecturerName: 'Lecturer',
      participants: [
        {
          user: {
            id: 7,
            code: 'S7',
            fullname: 'Student Seven',
            role: 'participant',
          },
          unitName: 'Engineering',
          status: 'late',
          checkedInAt: '2026-12-10T09:12:00.000Z',
          updatedAt: '2026-12-10T09:12:00.000Z',
          distanceMeters: 12,
          deviceId: 'device-7',
          note: 'Approved as late',
        },
      ],
      attempts: [],
    });

    assert.deepEqual(workbook.SheetNames, [
      'Tong_Hop_Phien',
      'Danh_Sach_Diem_Danh',
    ]);
    const summary = XLSX.utils.sheet_to_json(workbook.Sheets.Tong_Hop_Phien!, {
      header: 1,
    }) as unknown[][];
    const details = XLSX.utils.sheet_to_json(
      workbook.Sheets.Danh_Sach_Diem_Danh!,
      { header: 1 },
    ) as unknown[][];
    assert.deepEqual(summary[11], ['Tỷ lệ chuyên cần (%)', 100]);
    assert.deepEqual(details[1]?.slice(0, 5), [
      1,
      'S7',
      'Student Seven',
      'Engineering',
      'Đi muộn',
    ]);
    assert.equal(typeof details[1]?.[5], 'string');
    assert.deepEqual(details[1]?.slice(6), [
      12,
      'device-7',
      'Approved as late',
    ]);
  });
});
