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
    [{ id: 2, unitId: 2, code: 'A', fullname: 'A' }],
    [{ id: 1, name: 'Test' }],
    new Map(),
  );
  assert.deepEqual(
    rows.map((row) => row.error),
    ['', 'Mã trùng trong tệp', 'Mã chưa tồn tại', 'Ngoài quyền hoặc sai ID'],
  );
});

test('tạo theo ứng dụng và từ chối quản trị gốc', () => {
  const rows = previewRoster(
    ['dashboard.login', 'mobile.login', 'admin'].map((group) => [
      group,
      '1',
      'Name',
      group,
      '123456',
      group,
    ]),
    [],
    [{ id: 1, name: 'Unit' }],
  );
  assert.deepEqual(
    rows.map((row) => row.account?.login),
    ['dashboard.login', 'mobile.login', undefined],
  );
  assert.ok(rows[2].error);
});
