import { useState } from 'react';
import { UNIT_ACTION_CONFIRMATION } from '@gps-attendance/shared';
import { UnitConfirmation } from './UnitConfirmation';
import { IoClose } from 'react-icons/io5';
import { useTranslation } from '../../hooks/useTranslation';
import { Dialog } from '../ui/Dialog';
import {
  MAX_UNIT_NAME_LENGTH,
  type UnitTreeItemViewModel,
} from './unit.view-model';

export type UnitFormValues = {
  name: string;
  parentId: number | null;
  confirmation?: string;
};
export type UnitAction = {
  mode: 'create' | 'edit' | 'move';
  unit: UnitTreeItemViewModel | null;
  parentId: number | null;
};

type UnitFormModalProps = {
  action: UnitAction;
  units: UnitTreeItemViewModel[];
  forbiddenParentIds: Set<number>;
  isSubmitting: boolean;
  formError: string | null;
  onClose: () => void;
  onSubmit: (values: UnitFormValues) => void;
};

export function UnitFormModal({
  action,
  units,
  forbiddenParentIds,
  isSubmitting,
  formError,
  onClose,
  onSubmit,
}: UnitFormModalProps) {
  const { t } = useTranslation();
  const editingUnit = action.unit;
  const moving = action.mode === 'move';
  const title = moving
    ? t('units.move')
    : editingUnit
      ? t('units.edit')
      : t('units.create');
  const [name, setName] = useState(editingUnit?.label ?? '');
  const [parentId, setParentId] = useState(action.parentId);
  const [validationError, setValidationError] = useState<string | null>(null);
  const parent = units.find((unit) => unit.id === parentId);
  const parentOptions = units.filter(
    (unit) => !forbiddenParentIds.has(unit.id),
  );
  const trimmedName = name.trim();
  const nameLength = trimmedName.length;
  const isParentUnchanged = editingUnit?.parentId === parentId;
  const [confirmation, setConfirmation] = useState('');
  const changingParent = !!editingUnit && !isParentUnchanged;
  const isNameUnchanged = editingUnit
    ? editingUnit.label === trimmedName
    : trimmedName.length === 0;
  const isUnchanged =
    Boolean(editingUnit) && isNameUnchanged && isParentUnchanged;

  const disabled =
    isSubmitting ||
    isUnchanged ||
    (changingParent && confirmation.trim() !== UNIT_ACTION_CONFIRMATION);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (disabled) return;
    if (nameLength === 0) {
      setValidationError(t('units.nameRequired'));
      return;
    }
    if (nameLength > MAX_UNIT_NAME_LENGTH) {
      setValidationError(t('units.nameTooLong', { max: MAX_UNIT_NAME_LENGTH }));
      return;
    }
    setValidationError(null);
    onSubmit({
      name: trimmedName,
      parentId,
      ...(changingParent && { confirmation: confirmation.trim() }),
    });
    setConfirmation('');
  };

  return (
    <Dialog
      ariaLabel={title}
      canClose={!isSubmitting}
      onClose={onClose}
      panelClassName="max-w-lg max-h-[90vh] overflow-y-auto"
    >
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 className="font-display text-[15px] font-bold text-ink">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          aria-label={t('units.cancel')}
          className="grid h-7 w-7 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-subtle hover:text-ink disabled:opacity-50"
        >
          <IoClose aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4 px-5 py-4">
        <label className="flex flex-col gap-1.5 text-[12px] font-bold text-ink">
          {t('units.name')}
          <input
            type="text"
            value={name}
            maxLength={MAX_UNIT_NAME_LENGTH}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('units.namePlaceholder')}
            readOnly={moving}
            disabled={isSubmitting}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-[13px] font-normal text-ink outline-none transition focus:border-accent-strong disabled:opacity-60"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-[12px] font-bold text-ink">
          {t('units.parent')}
          <select
            value={parentId === null ? '' : String(parentId)}
            onChange={(event) => {
              setConfirmation('');
              setParentId(
                event.target.value === '' ? null : Number(event.target.value),
              );
            }}
            disabled={isSubmitting}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-[13px] font-normal text-ink outline-none transition focus:border-accent-strong disabled:opacity-60"
          >
            <option value="">{t('units.root')}</option>
            {parentOptions.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.path} · #{unit.id}
              </option>
            ))}
          </select>
        </label>

        <div
          className="rounded-lg bg-surface-subtle p-3 text-xs text-muted"
          aria-live="polite"
        >
          {editingUnit && (
            <p className="mb-1 break-words">
              {t('units.currentPath')} · {editingUnit.path} ·{' '}
              {t('units.level', { level: editingUnit.level })}
            </p>
          )}
          <p className="break-words font-bold text-ink">
            {t('units.newPath')} · {parent ? parent.path + ' / ' : ''}
            {trimmedName || '…'} ·{' '}
            {t('units.level', { level: parent ? parent.level + 1 : 0 })}
          </p>
          {editingUnit && !isParentUnchanged && forbiddenParentIds.size > 1 && (
            <p className="mt-2">
              {t('units.moveCount', { count: forbiddenParentIds.size - 1 })}
            </p>
          )}
        </div>
        {changingParent && (
          <UnitConfirmation
            action="move"
            value={confirmation}
            onChange={setConfirmation}
            disabled={isSubmitting}
          />
        )}
        {(validationError ?? formError) && (
          <p role="alert" className="text-[12px] font-bold text-danger">
            {validationError ?? formError}
          </p>
        )}

        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] text-muted">
            {t('units.nameLength', {
              current: nameLength,
              max: MAX_UNIT_NAME_LENGTH,
            })}
          </p>
          {editingUnit && isUnchanged && (
            <p className="text-[11px] font-bold text-muted">
              {t('units.noChanges')}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-lg border border-line bg-surface-subtle px-4 py-2 text-[12px] font-bold text-ink transition-colors hover:border-accent-strong hover:text-accent-strong disabled:opacity-50"
          >
            {t('units.cancel')}
          </button>
          <button
            type="submit"
            disabled={disabled}
            className="rounded-lg border border-accent-strong bg-accent-strong px-4 py-2 text-[12px] font-bold text-white transition-opacity disabled:opacity-50"
          >
            {isSubmitting
              ? editingUnit
                ? t('units.saving')
                : t('units.creating')
              : moving
                ? t('units.move')
                : t('units.save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
