import {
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
  const { onAction, onDrag, onDrop, canDrop, expandedIds, onToggle } = props;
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
          'flex items-center gap-1 rounded-lg px-2 py-1.5 ' +
          (target
            ? 'hover:bg-accent-soft hover:ring-1 hover:ring-accent-strong'
            : 'hover:bg-surface-subtle')
        }
        style={{ paddingLeft: node.level * 20 + 8 }}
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
            className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-line text-muted"
          >
            <Chevron aria-hidden="true" />
          </button>
        ) : (
          <span className="w-6 shrink-0" />
        )}
        <div
          className="flex min-w-0 flex-1 cursor-grab items-center gap-1"
          draggable
          title={node.path}
          onDragStart={(event) => {
            event.dataTransfer.setData('text/plain', String(node.id));
            event.dataTransfer.effectAllowed = 'move';
            onDrag(node.id);
          }}
          onDragEnd={() => onDrag(null)}
        >
          <MdDragIndicator aria-hidden="true" className="shrink-0 text-muted" />
          <div className="min-w-0">
            <p className="truncate text-[13px] font-bold text-ink">{name}</p>
            <p className="text-[11px] text-muted">
              #{node.id} · {t('units.level', { level: node.level })}
              {hasChildren &&
                ' · ' + node.children.length + ' ' + t('units.children')}
            </p>
          </div>
        </div>
        <IconButton
          label={add}
          title={add}
          icon={MdAdd}
          onClick={() =>
            onAction({ mode: 'create', unit: null, parentId: node.id })
          }
        />
        <IconButton
          label={move}
          title={move}
          icon={MdDriveFileMoveOutline}
          onClick={() =>
            onAction({ mode: 'move', unit: node, parentId: node.parentId })
          }
        />
        <IconButton
          label={edit}
          title={edit}
          icon={MdEdit}
          onClick={() =>
            onAction({ mode: 'edit', unit: node, parentId: node.parentId })
          }
        />
        <IconButton
          label={remove}
          title={remove}
          icon={MdDeleteOutline}
          onClick={() => props.onDelete(node)}
        />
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
