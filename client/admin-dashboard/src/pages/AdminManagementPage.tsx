import { PermissionPanel } from '../components/users/PermissionPanel';
import { useAuth } from '../hooks/useAuth';
import { RosterImport } from '../components/users/RosterImport';
import { useSearchParams } from 'react-router-dom';
import { ScrollArea } from '../components/layout/ScrollArea';
import { ErrorState } from '../components/ui/DataState';

import { UnitsPanel } from '../components/units/UnitsPanel';
import { UsersPanel } from '../components/users/UsersPanel';
import { useUnits } from '../hooks/useUnits';
import { useUsers } from '../hooks/useUsers';
import { useTranslation } from '../hooks/useTranslation';

const AdminManagementPage = () => {
  const { user } = useAuth();
  const { t, locale } = useTranslation();
  const [params, setParams] = useSearchParams();
  const permissions =
    user?.readPermissions && params.get('tab') === 'permissions';
  const showUnits = params.get('tab') === 'units';
  const usersState = useUsers();
  const unitsState = useUnits();

  return (
    <ScrollArea className="p-5 md:p-7">
      <h1 className="sr-only">{t('adminManagement.title')}</h1>

      <div className="mb-6 inline-flex w-full shrink-0 gap-1 rounded-xl border border-line bg-surface-subtle/75 p-1 sm:w-auto">
        <button
          type="button"
          aria-pressed={!showUnits && !permissions}
          onClick={() => setParams({})}
          className={`flex-1 rounded-lg px-3.5 py-1.5 text-[13.5px] font-medium transition-all sm:flex-none ${
            !showUnits && !permissions
              ? 'bg-surface text-ink shadow-xs ring-1 ring-line'
              : 'text-muted hover:text-ink'
          }`}
        >
          {t('adminManagement.usersTab')}
        </button>
        <button
          type="button"
          aria-pressed={showUnits}
          onClick={() => setParams({ tab: 'units' })}
          className={`flex-1 rounded-lg px-3.5 py-1.5 text-[13.5px] font-medium transition-all sm:flex-none ${
            showUnits
              ? 'bg-surface text-ink shadow-xs ring-1 ring-line'
              : 'text-muted hover:text-ink'
          }`}
        >
          {t('adminManagement.unitsTab')}
        </button>
        {user?.readPermissions && (
          <button
            type="button"
            className="px-4 py-2 text-sm font-semibold aria-pressed:bg-surface"
            aria-pressed={permissions}
            onClick={() => setParams({ tab: 'permissions' })}
          >
            {locale === 'vi' ? 'Quyền người dùng' : 'User permissions'}
          </button>
        )}
      </div>

      {permissions ? (
        <PermissionPanel />
      ) : showUnits ? (
        <UnitsPanel unitsState={unitsState} />
      ) : (
        <>
          {unitsState.error && (
            <ErrorState
              description={t('units.loadError')}
              onRetry={() => void unitsState.reload()}
            />
          )}
          <RosterImport units={unitsState.units} reload={usersState.reload} />
          <UsersPanel usersState={usersState} units={unitsState.units} />
        </>
      )}
    </ScrollArea>
  );
};

export default AdminManagementPage;
