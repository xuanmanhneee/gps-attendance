import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseCourseImportRows } from './course-import.ts';

describe('parseCourseImportRows', () => {
  it('reads the three catalog columns and ignores unrelated source columns', () => {
    const result = parseCourseImportRows([
      ['ma_hoc_phan', 'ten_hoc_phan', 'tin_chi', 'thao_tac', 'thoi_gian_dang_ky'],
      ['ct1101', 'Nhập môn ngành CNTT (ghi chú)', 3, 'Đăng ký', '2023-09-15'],
      ['CT1101', 'Nhập môn ngành CNTT', 3, 'Hủy đăng ký', '2023-09-16'],
      ['SHCD01', 'Sinh hoạt công dân 1', 0, 'Đăng ký', '2023-09-17'],
    ]);

    assert.deepEqual(result, {
      courses: [
        { code: 'CT1101', name: 'Nhập môn ngành CNTT', credits: 3 },
        { code: 'SHCD01', name: 'Sinh hoạt công dân 1', credits: 0 },
      ],
      duplicateCodes: ['CT1101'],
    });
  });

  it('requires all three headers and provides a fallback name when the cell is blank', () => {
    assert.throws(
      () => parseCourseImportRows([['ma_hoc_phan', 'ten_hoc_phan'], ['CT1101', '']]),
      /cần có đủ 3 cột/,
    );

    const result = parseCourseImportRows([
      ['Mã học phần', 'Tên học phần', 'Tín chỉ'],
      ['CT1101', '', ''],
    ]);
    assert.deepEqual(result.courses, [{ code: 'CT1101', name: 'CT1101' }]);
  });
});
