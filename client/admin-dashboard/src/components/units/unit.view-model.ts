import type { UnitTreeResponse } from '@gps-attendance/shared';

export type UnitTreeItemViewModel = {
  id: number;
  label: string;
  parentId: number | null;
  path: string;
  level: number;
  children: UnitTreeItemViewModel[];
};

export const MAX_UNIT_NAME_LENGTH = 150;

// Dùng cùng một ảnh chụp của cây cho hàng hiển thị và danh sách cha.
export function mapUnitForestToViewModels(
  tree: UnitTreeResponse[],
  parentId: number | null = null,
  prefix = '',
): UnitTreeItemViewModel[] {
  return tree.map((node) => {
    const path = prefix ? prefix + ' / ' + node.name : node.name;
    return {
      id: node.id,
      label: node.name,
      parentId,
      path,
      level: node.level,
      children: mapUnitForestToViewModels(node.children, node.id, path),
    };
  });
}
