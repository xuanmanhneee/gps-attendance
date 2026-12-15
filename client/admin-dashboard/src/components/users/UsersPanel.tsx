import { useMemo, useState } from 'react';
import { MdAdd } from 'react-icons/md';
import { toast } from 'react-toastify';

import type { UnitResponse } from '@gps-attendance/shared';
import { useTranslation } from '../../hooks/useTranslation';
import type { UseUsersResult } from '../../hooks/useUsers';
import type { CreateAccountWithUserRequest } from '../../types/admin-user';
import { EmptyState, ErrorState, LoadingState } from '../ui/DataState';
import { Panel, PanelHeader } from '../ui/Panel';
import { PrimaryButton } from '../ui/PrimaryButton';
import { UserFormModal } from './UserFormModal';

type UsersPanelProps = {
  usersState: UseUsersResult;
  units: UnitResponse[];
};

export const UsersPanel = ({ usersState, units }: UsersPanelProps) => {
  const { t } = useTranslation();
  const { users, isLoading, error, reload, createAccountWithUser } = usersState;
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<
    'all' | 'admin' | 'organizer' | 'participant'
  >('all');
  const [unitFilter, setUnitFilter] = useState<'all' | number>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const unitById = useMemo(
    () => new Map(units.map((unit) => [unit.id, unit.name])),
    [units],
  );
  const filteredUsers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query && roleFilter === 'all' && unitFilter === 'all') return users;
    return users.filter(
      (user) =>
        `${user.code} ${user.fullname}`.toLocaleLowerCase().includes(query) &&
        (roleFilter === 'all' || user.role === roleFilter) &&
        (unitFilter === 'all' || user.unitId === unitFilter),
    );
  }, [roleFilter, search, unitFilter, users]);

  const handleCreate = async (request: CreateAccountWithUserRequest) => {
    setIsSubmitting(true);
    setFormError(null);
    try {
      await createAccountWithUser(request);
      setIsModalOpen(false);
      toast.success(t('users.createSuccess'));
    } catch (value) {
      setFormError(
        value instanceof Error && value.message
          ? value.message
          : t('users.createError'),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">
            {t('users.total')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-ink">
            {users.length}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">
            {t('users.organizers')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-accent-strong">
            {users.filter((user) => user.role === 'organizer').length}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">
            {t('users.participants')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-ink">
            {users.filter((user) => user.role === 'participant').length}
          </p>
        </div>
      </div>
      <Panel variant="card">
        <PanelHeader
          title={t('users.listTitle')}
          subtitle={t('users.listSubtitle')}
          action={
            <>
              {' '}
              <PrimaryButton
                label={t('users.create')}
                icon={MdAdd}
                onClick={() => {
                  setFormError(null);
                  setIsModalOpen(true);
                }}
              />{' '}
              <button
                type="button"
                onClick={() => void reload()}
                className="rounded-lg border border-line px-3 py-2 text-[12px] font-bold text-ink hover:border-accent-strong"
              >
                {t('common.refresh')}
              </button>
            </>
          }
        />
        <div className="grid gap-2 border-b border-line px-5 py-3 sm:grid-cols-[minmax(0,1fr)_12rem_12rem]">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('users.searchPlaceholder')}
            aria-label={t('users.searchPlaceholder')}
            className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-[12px] text-ink outline-none focus:border-accent-strong"
          />
          <select
            value={roleFilter}
            onChange={(event) =>
              setRoleFilter(event.target.value as typeof roleFilter)
            }
            aria-label={t('users.role')}
            className="rounded-lg border border-line bg-surface-subtle px-3 py-2 text-[12px] text-ink outline-none focus:border-accent-strong"
          >
            <option value="all">{t('users.filterAllRoles')}</option>
            <option value="admin">{t('roles.admin')}</option>
            <option value="organizer">{t('roles.organizer')}</option>
            <option value="participant">{t('roles.participant')}</option>
          </select>
          <select
            value={unitFilter}
            onChange={(event) =>
              setUnitFilter(
                event.target.value === 'all'
                  ? 'all'
                  : Number(event.target.value),
              )
            }
            aria-label={t('users.unit')}
            className="rounded-lg border border-line bg-surface-subtle px-3 py-2 text-[12px] text-ink outline-none focus:border-accent-strong"
          >
            <option value="all">{t('users.filterAllUnits')}</option>
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.name}
              </option>
            ))}
          </select>
        </div>
        {isLoading ? (
          <LoadingState />
        ) : error ? (
          <ErrorState
            description={t('users.loadError')}
            onRetry={() => void reload()}
          />
        ) : filteredUsers.length === 0 ? (
          <EmptyState
            description={
              search || roleFilter !== 'all' || unitFilter !== 'all'
                ? t('users.searchEmpty')
                : t('users.empty')
            }
          />
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full min-w-[680px] text-left text-[12px]">
              <thead className="sticky top-0 z-10 border-b border-line bg-surface-subtle text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3">{t('users.code')}</th>
                  <th className="px-5 py-3">{t('users.fullname')}</th>
                  <th className="px-5 py-3">{t('users.role')}</th>
                  <th className="px-5 py-3">{t('users.unit')}</th>
                  <th className="px-5 py-3">{t('users.id')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((user) => (
                  <tr
                    key={user.id}
                    className="border-b border-line last:border-0"
                  >
                    <td className="px-5 py-3 font-bold text-ink">
                      {user.code}
                    </td>
                    <td className="px-5 py-3 text-ink">{user.fullname}</td>
                    <td className="px-5 py-3 text-muted">
                      {t(`roles.${user.role}`)}
                    </td>
                    <td className="px-5 py-3 text-muted">
                      {unitById.get(user.unitId) ?? `#${user.unitId}`}
                    </td>
                    <td className="px-5 py-3 tabular-nums text-muted">
                      {user.id}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {isModalOpen && (
        <UserFormModal
          units={units}
          isSubmitting={isSubmitting}
          formError={formError}
          onClose={() => {
            if (!isSubmitting) setIsModalOpen(false);
          }}
          onSubmit={(values) => void handleCreate(values)}
        />
      )}
    </>
  );
};
