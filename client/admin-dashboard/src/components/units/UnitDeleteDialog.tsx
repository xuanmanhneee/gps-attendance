import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import {
  UNIT_ACTION_CONFIRMATION,
  type UnitDeletePreview,
} from '@gps-attendance/shared';
import { UnitConfirmation } from './UnitConfirmation';
import { unitsApi } from '../../api/units.api';
import { useTranslation } from '../../hooks/useTranslation';
import type { UseUnitsResult } from '../../hooks/useUnits';
import { Dialog } from '../ui/Dialog';
import type { UnitTreeItemViewModel } from './unit.view-model';
import { resolveUnitErrorKey } from './unit-errors';

type Props = {
  unit: UnitTreeItemViewModel;
  onDelete: UseUnitsResult['deleteUnit'];
  onClose: () => void;
};

export function UnitDeleteDialog({ unit, onDelete, onClose }: Props) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<UnitDeletePreview | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] =
    useState<ReturnType<typeof resolveUnitErrorKey>>(null);
  const confirmed = confirmation.trim() === UNIT_ACTION_CONFIRMATION;
  const empty = preview?.children === 0 && preview.users === 0;

  useEffect(() => {
    let active = true;
    unitsApi.deletePreview(unit.id).then(
      (data) => {
        if (active) setPreview(data);
      },
      (reason) => {
        if (active)
          setError(resolveUnitErrorKey(reason) ?? 'units.deleteError');
      },
    );
    return () => {
      active = false;
    };
  }, [unit.id]);

  const submit = async () => {
    if (!empty || pending || error || !confirmed) return;
    setPending(true);
    try {
      await onDelete(unit.id, confirmation.trim());
      toast.success(t('units.deleted'));
      onClose();
    } catch (reason) {
      setPreview(null);
      setConfirmation('');
      setError(resolveUnitErrorKey(reason) ?? 'units.deleteError');
      setPending(false);
    }
  };

  return (
    <Dialog
      ariaLabel={t('units.delete')}
      canClose={!pending}
      onClose={onClose}
      panelClassName="max-w-md"
    >
      <div className="space-y-4 p-5 text-sm text-ink">
        <h2 className="font-bold">{t('units.delete')}</h2>
        <p className="break-words">
          {unit.path} · #{unit.id}
        </p>
        <div aria-live="polite">
          {!preview && !error && t('units.checking')}
          {preview && (
            <>
              <p>{t('units.deleteChildren', { children: preview.children })}</p>
              <p>
                {t('units.deleteUsers', {
                  users: preview.users,
                  participants: preview.participants,
                })}
              </p>
              {preview.children > 0 && (
                <p className="text-danger">{t('units.error.hasChildren')}</p>
              )}
              {preview.users > 0 && (
                <p className="text-danger">{t('units.error.hasUsers')}</p>
              )}
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="text-danger">
            {t(error)}
          </p>
        )}
        {empty && (
          <UnitConfirmation
            action="delete"
            value={confirmation}
            onChange={setConfirmation}
            disabled={pending}
          />
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className="rounded-lg border border-line px-4 py-2"
          >
            {t('units.cancel')}
          </button>
          <button
            type="button"
            disabled={!empty || pending || !confirmed}
            onClick={submit}
            className="rounded-lg bg-danger px-4 py-2 font-bold text-white disabled:opacity-50"
          >
            {t('units.delete')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
