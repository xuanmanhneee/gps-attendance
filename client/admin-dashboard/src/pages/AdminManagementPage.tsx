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
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const showUnits = params.get('tab') === 'units';
  const usersState = useUsers();
  const unitsState = useUnits();

  return (
    <ScrollArea className="px-4 py-5 sm:px-6">
      <h1 className="sr-only">{t('adminManagement.title')}</h1>

      <div className="mb-5 flex shrink-0 gap-3 border-b border-line">
        <button
          type="button"
          aria-pressed={!showUnits}
          onClick={() => setParams({})}
          className={`flex-1 border-b-2 px-3 py-3 text-sm font-semibold transition-colors sm:flex-none ${
            !showUnits
              ? 'border-accent-strong text-accent-strong'
              : 'border-transparent text-muted hover:text-ink'
          }`}
        >
          {t('adminManagement.usersTab')}
        </button>
        <button
          type="button"
          aria-pressed={showUnits}
          onClick={() => setParams({ tab: 'units' })}
          className={`flex-1 border-b-2 px-3 py-3 text-sm font-semibold transition-colors sm:flex-none ${
            showUnits
              ? 'border-accent-strong text-accent-strong'
              : 'border-transparent text-muted hover:text-ink'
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
