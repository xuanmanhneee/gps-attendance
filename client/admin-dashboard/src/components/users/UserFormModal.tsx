import { useRef, useState } from 'react';
import { IoClose } from 'react-icons/io5';

import type { UnitResponse } from '@gps-attendance/shared';
import { useTranslation } from '../../hooks/useTranslation';
import type { CreateAccountWithUserRequest } from '../../types/admin-user';
import { Dialog } from '../ui/Dialog';

type UserFormModalProps = {
  units: UnitResponse[];
  isSubmitting: boolean;
  formError: string | null;
  onClose: () => void;
  onSubmit: (values: CreateAccountWithUserRequest) => void;
};

export const UserFormModal = ({
  units,
  isSubmitting,
  formError,
  onClose,
  onSubmit,
}: UserFormModalProps) => {
  const { t } = useTranslation();
  const codeRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [fullname, setFullname] = useState('');
  const [groupId, setGroupId] = useState<'organizer' | 'participant'>(
    'participant',
  );
  const [unitId, setUnitId] = useState<number | null>(units[0]?.id ?? null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const errorMessage = validationError ?? formError;
  const inputClass =
    'rounded-lg border border-line bg-surface px-3 py-2 text-[13px] font-normal text-ink outline-none focus:border-accent-strong disabled:opacity-60';

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedCode = code.trim();
    const trimmedFullname = fullname.trim();
    const trimmedUsername = username.trim();

    if (!trimmedCode || !trimmedFullname || !trimmedUsername) {
      setValidationError(t('users.required'));
      return;
    }
    if (!unitId) {
      setValidationError(t('users.unitRequired'));
      return;
    }
    if (password.length < 6) {
      setValidationError(t('users.passwordMinLength'));
      return;
    }

    setValidationError(null);
    onSubmit({
      code: trimmedCode,
      fullname: trimmedFullname,
      groupId,
      unitId,
      username: trimmedUsername,
      password,
    });
  };

  return (
    <Dialog
      ariaLabel={t('users.create')}
      canClose={!isSubmitting}
      onClose={onClose}
      initialFocusRef={codeRef}
      panelClassName="max-w-2xl"
    >
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <div>
          <h2 className="font-display text-[15px] font-bold text-ink">
            {t('users.create')}
          </h2>
          <p className="mt-0.5 text-[11px] text-muted">
            {t('users.createHint')}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          aria-label={t('users.cancel')}
          className="grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-surface-subtle hover:text-ink disabled:opacity-50"
        >
          <IoClose aria-hidden="true" />
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="grid max-h-[calc(100dvh-9rem)] overflow-y-auto gap-4 px-5 py-4 sm:grid-cols-2"
      >
        <label className="flex flex-col gap-1.5 text-[12px] font-bold text-ink">
          {t('users.code')}
          <input
            ref={codeRef}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            disabled={isSubmitting}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[12px] font-bold text-ink">
          {t('users.fullname')}
          <input
            value={fullname}
            onChange={(event) => setFullname(event.target.value)}
            disabled={isSubmitting}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[12px] font-bold text-ink">
          {t('users.groupId')}
          <select
            value={groupId}
            onChange={(event) =>
              setGroupId(event.target.value as 'organizer' | 'participant')
            }
            disabled={isSubmitting}
            className={inputClass}
          >
            <option value="participant">{t('roles.participant')}</option>
            <option value="organizer">{t('roles.organizer')}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-[12px] font-bold text-ink">
          {t('users.unit')}
          <select
            value={unitId ?? ''}
            onChange={(event) =>
              setUnitId(event.target.value ? Number(event.target.value) : null)
            }
            disabled={isSubmitting || units.length === 0}
            className={inputClass}
          >
            {units.length === 0 && <option value="">{t('units.empty')}</option>}
            {units.length > 0 && (
              <option value="">{t('users.selectUnit')}</option>
            )}
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-[12px] font-bold text-ink">
          {t('users.username')}
          <input
            autoComplete="username"
            maxLength={50}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            disabled={isSubmitting}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[12px] font-bold text-ink">
          {t('users.password')}
          <input
            type="password"
            autoComplete="new-password"
            maxLength={100}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={isSubmitting}
            className={inputClass}
          />
        </label>

        {errorMessage && (
          <p
            role="alert"
            className="text-[12px] font-bold text-danger sm:col-span-2"
          >
            {errorMessage}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-1 sm:col-span-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-lg border border-line bg-surface-subtle px-4 py-2 text-[12px] font-bold text-ink disabled:opacity-50"
          >
            {t('users.cancel')}
          </button>
          <button
            type="submit"
            disabled={isSubmitting || units.length === 0}
            className="rounded-lg border border-accent-strong bg-accent-strong px-4 py-2 text-[12px] font-bold text-white disabled:opacity-50"
          >
            {isSubmitting ? t('users.creating') : t('users.save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
};
