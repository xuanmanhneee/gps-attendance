import { useAuth } from '../../hooks/useAuth';
import { useMemo, useState } from 'react';
import { MdAdd } from 'react-icons/md';
import { toast } from 'react-toastify';

import { useTranslation } from '../../hooks/useTranslation';
import type { UseUnitsResult } from '../../hooks/useUnits';
import {
  DataState,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../ui/DataState';
import { Panel, PanelHeader } from '../ui/Panel';
import { PrimaryButton } from '../ui/PrimaryButton';
import { resolveUnitErrorKey } from './unit-errors';
import {
  UnitFormModal,
  type UnitAction,
  type UnitFormValues,
} from './UnitFormModal';
import { UnitDeleteDialog } from './UnitDeleteDialog';
import { UnitTreeNode } from './UnitTreeNode';
import {
  collectDescendantIds,
  filterTree,
  flattenTree,
  expandedPath,
} from './unit-tree.utils';
import {
  mapUnitForestToViewModels,
  type UnitTreeItemViewModel,
} from './unit.view-model';

type UnitsPanelProps = {
  unitsState: UseUnitsResult;
};

const toLoadErrorMessage = (error: Error, fallback: string): string =>
  error.message && error.message !== 'Unable to load units'
    ? error.message
    : fallback;

export const UnitsPanel = ({ unitsState }: UnitsPanelProps) => {
  const { t } = useTranslation();
  const permissions = useAuth().user?.permissions;

  const { tree, isTreeLoading, treeError, reloadTree, createUnit, updateUnit } =
    unitsState;
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<number> | null>(null);
  const [deleting, setDeleting] = useState<UnitTreeItemViewModel | null>(null);
  const [action, setAction] = useState<UnitAction | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const treeItems = useMemo(() => mapUnitForestToViewModels(tree), [tree]);
  const units = useMemo(() => flattenTree(treeItems), [treeItems]);
  const filteredTree = useMemo(
    () => filterTree(treeItems, search),
    [treeItems, search],
  );
  const roots = new Set(treeItems.map((unit) => unit.id));
  const all = new Set(
    units.filter((unit) => unit.children.length).map((unit) => unit.id),
  );
  const searching = !!search.trim();
  const expandedIds = searching ? all : (expanded ?? roots);
  const dragged = units.find((unit) => unit.id === dragging);
  const source = action?.unit ?? dragged;
  const forbidden = useMemo(
    () =>
      source
        ? collectDescendantIds(source, new Set([source.id]))
        : new Set<number>(),
    [source],
  );
  const canDrop = (parentId: number | null) =>
    !!dragged &&
    dragged.parentId !== parentId &&
    (parentId === null || !forbidden.has(parentId));
  const open = (next: UnitAction) => {
    setDragging(null);
    setFormError(null);
    // Khi tìm kiếm, cây hiển thị chỉ chứa một phần nhánh.
    const unit = next.unit
      ? units.find((item) => item.id === next.unit?.id)
      : null;
    if (next.unit && !unit) return;
    setAction({ ...next, unit: unit ?? null });
  };
  const drop = (parentId: number | null) => {
    if (dragged && canDrop(parentId))
      open({ mode: 'move', unit: dragged, parentId });
  };
  const toggleNode = (id: number) => {
    const next = new Set(expandedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  };
  const resolveSubmitError = (
    submitError: unknown,
    isEdit: boolean,
  ): string => {
    // Map error code backend sang i18n; fallback message chuẩn, không nuốt lỗi.
    const errorKey = resolveUnitErrorKey(submitError);
    const detail = errorKey
      ? t(errorKey)
      : submitError instanceof Error && submitError.message
        ? submitError.message
        : t(isEdit ? 'units.updateError' : 'units.createError');

    return `${t(isEdit ? 'units.updateError' : 'units.createError')}: ${detail}`;
  };

  const handleSubmit = async (values: UnitFormValues) => {
    if (!action || isSubmitting) return;
    const editingUnit = action.unit;
    setIsSubmitting(true);
    setFormError(null);
    try {
      if (editingUnit) {
        await updateUnit(editingUnit.id, {
          ...(action.mode === 'edit' &&
            values.name !== editingUnit.label && { name: values.name }),
          ...(values.parentId !== editingUnit.parentId && {
            parentId: values.parentId,
            confirmation: values.confirmation,
          }),
        });
        toast.success(
          t(action.mode === 'move' ? 'units.moved' : 'units.updateSuccess'),
        );
      } else {
        await createUnit(values);
        toast.success(t('units.createSuccess'));
      }
      const path = expandedPath(units, values.parentId);
      setExpanded(
        new Set([
          ...(expanded ?? roots),
          ...path,
          ...(editingUnit ? [editingUnit.id] : []),
        ]),
      );
      setSearch('');
      setAction(null);
    } catch (error) {
      setFormError(resolveSubmitError(error, !!editingUnit));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full">
      <Panel variant="card">
        <PanelHeader
          title={t('units.treeTitle')}
          action={
            permissions?.includes('unit.create') && (
              <PrimaryButton
                label={t('units.create')}
                icon={MdAdd}
                onClick={() =>
                  open({ mode: 'create', unit: null, parentId: null })
                }
              />
            )
          }
        />
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('units.searchPlaceholder')}
            aria-label={t('units.searchPlaceholder')}
            className="min-w-0 flex-1 max-sm:basis-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-sm text-ink outline-none transition focus:border-accent-strong"
          />
          <button
            type="button"
            disabled={searching}
            className="text-xs font-semibold text-accent-strong disabled:opacity-50"
            onClick={() => setExpanded(all)}
          >
            {t('units.expandAll')}
          </button>
          <button
            type="button"
            disabled={searching}
            className="text-xs font-semibold text-accent-strong disabled:opacity-50"
            onClick={() => setExpanded(new Set())}
          >
            {t('units.collapseAll')}
          </button>
        </div>
        {canDrop(null) && (
          <div
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              drop(null);
            }}
            className="mx-4 mt-3 rounded-lg border border-dashed border-accent-strong p-3 text-center text-sm text-accent-strong hover:bg-accent-soft"
          >
            {t('units.dropRoot')}
          </div>
        )}
        <div className="overflow-x-auto p-1 sm:p-3">
          {isTreeLoading ? (
            <LoadingState />
          ) : treeError ? (
            <ErrorState
              description={toLoadErrorMessage(
                treeError,
                t('units.treeLoadError'),
              )}
              onRetry={() => void reloadTree()}
            />
          ) : treeItems.length === 0 ? (
            <EmptyState description={t('units.treeEmpty')} />
          ) : filteredTree.length === 0 ? (
            <DataState
              variant="empty"
              title={t('common.emptyTitle')}
              description={t('units.searchEmpty')}
            />
          ) : (
            <ul className="m-0 list-none p-0">
              {filteredTree.map((node) => (
                <UnitTreeNode
                  key={node.id}
                  node={node}
                  expandedIds={expandedIds}
                  onToggle={toggleNode}
                  onAction={open}
                  onDelete={setDeleting}
                  onDrag={setDragging}
                  onDrop={drop}
                  canDrop={canDrop}
                  searching={searching}
                />
              ))}
            </ul>
          )}
        </div>
      </Panel>
      {deleting && (
        <UnitDeleteDialog
          unit={deleting}
          onDelete={unitsState.deleteUnit}
          onClose={() => setDeleting(null)}
        />
      )}
      {action && (
        <UnitFormModal
          action={action}
          units={units}
          forbiddenParentIds={forbidden}
          isSubmitting={isSubmitting}
          formError={formError}
          onClose={() => {
            if (!isSubmitting) setAction(null);
          }}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
};
