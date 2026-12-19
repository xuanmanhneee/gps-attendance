import { useAuth } from '../../hooks/useAuth';
import { useState } from 'react';
import {
  MdMoreHoriz,
  MdChevronRight,
  MdEdit,
  MdDeleteOutline,
  MdExpandMore,
  MdAdd,
  MdDriveFileMoveOutline,
  MdDragIndicator,
} from 'react-icons/md';
import { useTranslation } from '../../hooks/useTranslation';
import { IconButton } from '../ui/IconButton';
import type { UnitTreeItemViewModel } from './unit.view-model';
import type { UnitAction } from './UnitFormModal';

type Props = {
  node: UnitTreeItemViewModel;
  searching: boolean;
  expandedIds: Set<number>;
  onToggle: (id: number) => void;
  onAction: (action: UnitAction) => void;
  onDelete: (node: UnitTreeItemViewModel) => void;
  onDrag: (id: number | null) => void;
  canDrop: (parentId: number | null) => boolean;
  onDrop: (parentId: number | null) => void;
};

export function UnitTreeNode({ node, ...props }: Props) {
  const { t } = useTranslation();
  const permissions = useAuth().user?.permissions;
  const { onAction, onDrag, onDrop, canDrop, expandedIds, onToggle } = props;
  const [showActions, setShowActions] = useState(false);
  const expanded = expandedIds.has(node.id);
  const hasChildren = node.children.length > 0;
  const Chevron = expanded ? MdExpandMore : MdChevronRight;
  const target = canDrop(node.id);
  const name = node.label;
  const remove = t('units.deleteUnit', { name });
  const edit = t('units.editUnit', { name }),
    move = t('units.moveUnit', { name }),
    add = t('units.addChild', { name });
  return (
    <li>
      <div
        className={
          'flex flex-wrap items-center gap-0 rounded-lg px-1 py-1 sm:gap-1 sm:px-2 ' +
          (target
            ? 'hover:bg-accent-soft hover:ring-1 hover:ring-accent-strong'
            : 'hover:bg-surface-subtle')
        }
        style={{ paddingLeft: 'min(' + node.level * 18 + 'px, 25%)' }}
        onDragOver={(event) => {
          if (target) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
          }
        }}
        onDrop={(event) => {
          if (target) {
            event.preventDefault();
            onDrop(node.id);
          }
        }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggle(node.id)}
            aria-label={
              (expanded ? t('units.collapse') : t('units.expand')) + ' ' + name
            }
            aria-expanded={expanded}
            disabled={props.searching}
            className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-lg text-muted hover:bg-accent-soft"
          >
            <Chevron aria-hidden="true" />
          </button>
        ) : (
          <span className="w-6 shrink-0" />
        )}
        <div
          className="flex min-w-0 flex-1 cursor-grab items-center gap-1"
          draggable={permissions?.includes('unit.update') ?? false}
          title={node.path}
          onDragStart={(event) => {
            event.dataTransfer.setData('text/plain', String(node.id));
            event.dataTransfer.effectAllowed = 'move';
            onDrag(node.id);
          }}
          onDragEnd={() => onDrag(null)}
        >
          <MdDragIndicator
            aria-hidden="true"
            className="hidden shrink-0 text-muted sm:block"
          />
          <span className="truncate text-sm font-medium text-ink">{name}</span>
        </div>
        <button
          type="button"
          className="grid size-9 place-items-center rounded-lg text-lg text-muted sm:hidden"
          aria-expanded={showActions}
          aria-label={t('units.actions', { name })}
          onClick={() => setShowActions(!showActions)}
        >
          <MdMoreHoriz aria-hidden="true" />
        </button>
        <div
          className={`w-full justify-end gap-1 sm:flex sm:w-auto ${showActions ? 'flex' : 'hidden'}`}
        >
          {permissions?.includes('unit.create') && (
            <IconButton
              className="border-transparent bg-transparent"
              label={add}
              title={add}
              icon={MdAdd}
              onClick={() =>
                onAction({ mode: 'create', unit: null, parentId: node.id })
              }
            />
          )}
          {permissions?.includes('unit.update') && (
            <IconButton
              className="border-transparent bg-transparent"
              label={move}
              title={move}
              icon={MdDriveFileMoveOutline}
              onClick={() =>
                onAction({ mode: 'move', unit: node, parentId: node.parentId })
              }
            />
          )}
          {permissions?.includes('unit.update') && (
            <IconButton
              className="border-transparent bg-transparent"
              label={edit}
              title={edit}
              icon={MdEdit}
              onClick={() =>
                onAction({ mode: 'edit', unit: node, parentId: node.parentId })
              }
            />
          )}
          {permissions?.includes('unit.delete') && (
            <IconButton
              className="border-transparent bg-transparent"
              label={remove}
              title={remove}
              icon={MdDeleteOutline}
              onClick={() => props.onDelete(node)}
            />
          )}
        </div>
      </div>
      {hasChildren && expanded && (
        <ul className="m-0 list-none p-0">
          {node.children.map((child) => (
            <UnitTreeNode key={child.id} node={child} {...props} />
          ))}
        </ul>
      )}
    </li>
  );
}
