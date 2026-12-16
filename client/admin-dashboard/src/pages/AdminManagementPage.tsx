import { RosterImport } from '../components/users/RosterImport';
import { useSearchParams } from 'react-router-dom';
import { ScrollArea } from '../components/layout/ScrollArea';
import { ErrorState } from '../components/ui/DataState';

import { PageHeading } from '../components/ui/PageHeading';
import { UnitsPanel } from '../components/units/UnitsPanel';
import { UsersPanel } from '../components/users/UsersPanel';
import { useUnits } from '../hooks/useUnits';
import { useUsers } from '../hooks/useUsers';
import { useTranslation } from '../hooks/useTranslation';

const AdminManagementPage = () => {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const showUnits = params.get('tab') === 'units';
  const usersState = useUsers();
  const unitsState = useUnits();

  return (
    <ScrollArea className="px-4 py-5 sm:px-6">
      <PageHeading
        title={t('adminManagement.title')}
        description={t('adminManagement.description')}
      />

      <div className="mb-5 flex shrink-0 gap-1 rounded-xl border border-line bg-surface-subtle p-1">
        <button
          type="button"
          aria-pressed={!showUnits}
          onClick={() => setParams({})}
          className={`flex-1 rounded-lg px-4 py-2.5 text-[12px] font-bold transition-colors sm:flex-none ${
            !showUnits
              ? 'bg-surface text-accent-strong shadow-sm'
              : 'text-muted hover:text-ink'
          }`}
        >
          {t('adminManagement.usersTab')}
        </button>
        <button
          type="button"
          aria-pressed={showUnits}
          onClick={() => setParams({ tab: 'units' })}
          className={`flex-1 rounded-lg px-4 py-2.5 text-[12px] font-bold transition-colors sm:flex-none ${
            showUnits
              ? 'bg-surface text-accent-strong shadow-sm'
              : 'text-muted hover:text-ink'
          }`}
        >
          {t('adminManagement.unitsTab')}
        </button>
      </div>

      {showUnits ? (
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
