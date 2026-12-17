import type { UnitTreeItemViewModel } from './unit.view-model';

export const collectDescendantIds = (
  node: UnitTreeItemViewModel,
  acc: Set<number> = new Set(),
): Set<number> => {
  for (const child of node.children) {
    acc.add(child.id);
    collectDescendantIds(child, acc);
  }
  return acc;
};

export function flattenTree(
  nodes: UnitTreeItemViewModel[],
): UnitTreeItemViewModel[] {
  const rows: UnitTreeItemViewModel[] = [];
  function visit(node: UnitTreeItemViewModel) {
    rows.push(node);
    node.children.forEach(visit);
  }
  nodes.forEach(visit);
  return rows;
}

export function expandedPath(
  units: UnitTreeItemViewModel[],
  parentId: number | null,
) {
  const parents = new Map(units.map((unit) => [unit.id, unit.parentId]));
  const path = new Set<number>();
  while (parentId !== null && !path.has(parentId)) {
    path.add(parentId);
    parentId = parents.get(parentId) ?? null;
  }
  return path;
}

export const filterTree = (
  nodes: UnitTreeItemViewModel[],
  keyword: string,
): UnitTreeItemViewModel[] => {
  const normalized = keyword.trim().toLowerCase();
  if (!normalized) return nodes;

  const result: UnitTreeItemViewModel[] = [];
  for (const node of nodes) {
    const filteredChildren = filterTree(node.children, keyword);
    if (
      node.label.toLowerCase().includes(normalized) ||
      filteredChildren.length > 0
    ) {
      result.push({ ...node, children: filteredChildren });
    }
  }
  return result;
};
