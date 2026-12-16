import { UNIT_ACTION_CONFIRMATION } from '@gps-attendance/shared';
import { useTranslation } from '../../hooks/useTranslation';

type Props = {
  action: 'move' | 'delete';
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
};

export function UnitConfirmation({ action, value, onChange, disabled }: Props) {
  const { t } = useTranslation();
  return (
    <label className="block">
      {t(action === 'move' ? 'units.confirmMove' : 'units.confirmDelete', {
        phrase: UNIT_ACTION_CONFIRMATION,
      })}
      <input
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        disabled={disabled}
        className="mt-2 w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-ink"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}
