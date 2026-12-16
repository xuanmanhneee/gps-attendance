import test from 'node:test';
import assert from 'node:assert/strict';
import { mapUnitForestToViewModels } from './unit.view-model.ts';
import {
  collectDescendantIds,
  expandedPath,
  filterTree,
  flattenTree,
} from './unit-tree.utils.ts';

const tree = mapUnitForestToViewModels([
  {
    id: 1,
    name: 'A',
    level: 0,
    children: [
      {
        id: 2,
        name: 'Nhóm',
        level: 1,
        children: [{ id: 3, name: 'Con', level: 2, children: [] }],
      },
    ],
  },
  {
    id: 4,
    name: 'B',
    level: 0,
    children: [{ id: 5, name: 'Nhóm', level: 1, children: [] }],
  },
]);
const units = flattenTree(tree);
test('phân biệt tên trùng theo nhánh và mở đủ tổ tiên khi chuyển', () => {
  assert.deepEqual(
    units.map((row) => row.parentId),
    [null, 1, 2, null, 4],
  );
  assert.deepEqual(
    units.filter((row) => row.label === 'Nhóm').map((row) => row.path),
    ['A / Nhóm', 'B / Nhóm'],
  );
  assert.deepEqual([...expandedPath(units, 5)], [5, 4]);
  assert.equal(expandedPath(units, null).size, 0);
});
test('tìm sâu giữ đường dẫn, nhánh gốc vẫn đủ để loại cha không hợp lệ', () => {
  assert.deepEqual(
    flattenTree(filterTree(tree, 'con')).map((row) => row.id),
    [1, 2, 3],
  );
  const [filtered] = filterTree(tree, 'A');
  assert.equal(filtered.children.length, 0);
  assert.deepEqual(
    [...collectDescendantIds(units[0], new Set([1]))],
    [1, 2, 3],
  );
});
