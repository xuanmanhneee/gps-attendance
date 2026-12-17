import test from 'node:test';
import assert from 'node:assert/strict';
import { previewRoster } from './roster-import.ts';
test('tách mã trùng, chưa tồn tại và ngoài quyền', () => {
  const rows = previewRoster(
    [
      ['A', '1'],
      ['A', '1'],
      ['B', '1'],
      ['C', '9'],
    ],
    [{ id: 2, unitId: 2, code: 'A', fullname: 'A', role: 'participant' }],
    [{ id: 1, name: 'Test' }],
    new Map(),
  );
  assert.deepEqual(
    rows.map((row) => row.error),
    ['', 'Mã trùng trong tệp', 'Mã chưa tồn tại', 'Ngoài quyền hoặc sai ID'],
  );
});
