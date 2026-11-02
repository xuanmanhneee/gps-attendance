import { useState } from 'react';

import { PageHeading } from '../components/ui/PageHeading';
import { UnitsPanel } from '../components/units/UnitsPanel';
import { UsersPanel } from '../components/users/UsersPanel';
import { useUnits } from '../hooks/useUnits';
import { useUsers } from '../hooks/useUsers';
import { useTranslation } from '../hooks/useTranslation';

type AdminTab = 'users' | 'units';

const AdminManagementPage = () => {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const usersState = useUsers();
  const unitsState = useUnits();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeading
        title={t('adminManagement.title')}
        description={t('adminManagement.description')}
      />

      <div className="mb-5 flex shrink-0 gap-1 rounded-xl border border-line bg-surface-subtle p-1">
        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={`flex-1 rounded-lg px-4 py-2.5 text-[12px] font-bold transition-colors sm:flex-none ${
            activeTab === 'users'
              ? 'bg-surface text-accent-strong shadow-sm'
              : 'text-muted hover:text-ink'
          }`}
        >
          {t('adminManagement.usersTab')}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('units')}
          className={`flex-1 rounded-lg px-4 py-2.5 text-[12px] font-bold transition-colors sm:flex-none ${
            activeTab === 'units'
              ? 'bg-surface text-accent-strong shadow-sm'
              : 'text-muted hover:text-ink'
          }`}
        >
          {t('adminManagement.unitsTab')}
        </button>
      </div>

      <div className="min-h-0 flex-1">
        {activeTab === 'users' ? (
          <UsersPanel usersState={usersState} units={unitsState.units} showPageHeading={false} />
        ) : (
          <UnitsPanel unitsState={unitsState} showPageHeading={false} />
        )}
      </div>
    </div>
  );
};

export default AdminManagementPage;
