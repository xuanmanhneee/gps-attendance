import { useEffect, useState } from 'react';
import { MdRefresh } from 'react-icons/md';
import {
  AuditAction,
  AuditEntityType,
  type ActivityPage as Results,
} from '@gps-attendance/shared';
import { activityApi, type ActivityFilters } from '../api/activity.api';
import { activityReason, integrityLabel } from '../config/activity';
import { dictionaries } from '../i18n';
import type { TranslationKey } from '../i18n/translation-keys';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/ui/DataState';
import { PageContainer } from '../components/ui/PageContainer';
import { Panel, PanelBody, PanelFooter } from '../components/ui/Panel';
import { useAuth } from '../hooks/useAuth';
import { useTranslation } from '../hooks/useTranslation';

const initial: ActivityFilters = {
  account: '',
  device: '',
  sessionId: '',
  action: '',
  from: '',
  until: '',
};
const field =
  'rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent-strong';
const button =
  'rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-40';
const actions = Object.values(AuditAction);
const organizerActions = [
  'CHECK_IN_VALID',
  'CHECK_IN_REJECTED',
  'CHECK_IN_ACTION_REQUIRED',
  'CHECK_IN_REVIEW',
  'DEVICE_SHARED',
  'RECORD_CORRECTED',
  'REVIEW_RESOLVED',
];
function tone(action: string) {
  if (action === 'LOGIN_FAILED' || action === 'CHECK_IN_REJECTED')
    return 'bg-danger-soft text-danger';
  if (action === 'DEVICE_SHARED' || action === 'CHECK_IN_REVIEW')
    return 'bg-warning-soft text-warning';
  if (action === 'CHECK_IN_VALID' || action === 'LOGIN_SUCCESS')
    return 'bg-positive-soft text-positive';
  return 'bg-accent-soft text-accent-strong';
}

export default function ActivityPage() {
  const { t, locale } = useTranslation();
  const auditAll = !!useAuth().user?.auditAll;
  const [filters, setFilters] = useState(initial);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Results | null>();
  const refresh = () => setRevision((x) => x + 1);
  const invalid = !!filters.until && filters.from > filters.until;
  function change(key: keyof ActivityFilters, value: string) {
    setFilters({ ...filters, [key]: value });
    setPage(1);
  }
  useEffect(() => {
    let current = true;
    setResult(undefined);
    if (invalid) return;
    const timer = setTimeout(async () => {
      try {
        const data = await activityApi.list(page, filters);
        if (current) setResult(data);
      } catch {
        if (current) setResult(null);
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [filters, page, revision, invalid, auditAll]);
  return (
    <PageContainer>
      <Panel>
        {!auditAll && (
          <p className="px-5 pt-4 text-sm text-muted">{t('activity.scope')}</p>
        )}
        <div className="flex flex-wrap items-end gap-3 border-b border-line p-4">
          {(
            [
              'account',
              'device',
              'sessionId',
              'action',
              'from',
              'until',
            ] as const
          ).map((key) => {
            if (!auditAll && key === 'device') return null;
            const date = key === 'from' || key === 'until';
            return (
              <label
                key={key}
                className="flex flex-col gap-1 text-xs font-medium text-muted"
              >
                {t(`activity.${key}`)}
                {key === 'action' ? (
                  <select
                    className={field}
                    value={filters.action}
                    onChange={(e) => change(key, e.target.value)}
                  >
                    <option value="">{t('activity.all')}</option>
                    {actions
                      .filter((a) => auditAll || organizerActions.includes(a))
                      .map((a) => (
                        <option key={a} value={a}>
                          {t(`activity.${a}`)}
                        </option>
                      ))}
                  </select>
                ) : (
                  <input
                    className={
                      field + (key === 'sessionId' ? ' w-24' : ' w-40')
                    }
                    type={date ? 'date' : 'search'}
                    maxLength={
                      key === 'sessionId' ? 10 : key === 'device' ? 64 : 100
                    }
                    value={filters[key]}
                    onChange={(e) =>
                      change(
                        key,
                        key === 'sessionId'
                          ? e.target.value.replace(/\D/g, '')
                          : e.target.value,
                      )
                    }
                  />
                )}
              </label>
            );
          })}
          <button
            className={button}
            onClick={() => {
              setFilters(initial);
              setPage(1);
            }}
          >
            {t('activity.reset')}
          </button>
          <button
            className={button + ' flex items-center gap-1'}
            onClick={refresh}
          >
            <MdRefresh aria-hidden />
            {t('common.refresh')}
          </button>
        </div>
        <PanelBody className="overflow-auto">
          {invalid ? (
            <p role="alert" className="p-5 text-sm text-danger">
              {t('activity.invalid')}
            </p>
          ) : result === undefined ? (
            <LoadingState />
          ) : result === null ? (
            <ErrorState onRetry={refresh} />
          ) : !result.items.length ? (
            <EmptyState />
          ) : (
            <table className="w-full min-w-[800px] text-left text-[13px] text-ink">
              <thead className="sticky top-0 bg-surface-subtle text-xs text-muted">
                <tr>
                  {(
                    ['time', 'account', 'action', 'subject', 'detail'] as const
                  ).map((key) => (
                    <th key={key} scope="col" className="px-5 py-3">
                      {t(`activity.${key}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.items.map((row) => {
                  const [id, user] = row.entityId.split(':');
                  const play = row.play;
                  const permission = row.entityType === 'PERMISSION';
                  const label = permission
                    ? `activity.permission.${row.action}`
                    : `activity.${row.action}`;
                  return (
                    <tr key={row.id} className="hover:bg-surface-subtle">
                      <td className="whitespace-nowrap px-5 py-3 tabular-nums">
                        {new Date(row.createdAt).toLocaleString(locale)}
                      </td>
                      <td className="px-5 py-3 font-semibold">
                        {row.actor ?? '—'}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={
                            'inline-block whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold ' +
                            tone(row.action)
                          }
                        >
                          {Object.hasOwn(dictionaries[locale], label)
                            ? t(label as TranslationKey)
                            : permission
                              ? t('activity.access')
                              : row.action}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        {permission
                          ? /^\d+$/.test(row.entityId)
                            ? t('activity.resource', { id })
                            : t('activity.access')
                          : row.entityType === AuditEntityType.AUTH
                            ? '—'
                            : row.entityType === AuditEntityType.RISK_FLAG
                              ? t('risk.flag', { id })
                              : row.entityType ===
                                  AuditEntityType.REGISTERED_DEVICE
                                ? t('activity.deviceLabel', { id })
                                : t('activity.sessionLabel', { id })}
                        {!permission && user && (
                          <div className="text-xs text-muted">
                            {t('activity.user', { id: user })}
                          </div>
                        )}
                        {auditAll && row.device && (
                          <div className="font-mono text-xs text-muted">
                            {row.device}
                          </div>
                        )}
                      </td>
                      <td className="max-w-md break-words px-5 py-3">
                        {permission ? (
                          <details className="text-xs">
                            <summary className="cursor-pointer text-accent-strong">
                              {t('activity.technical')}
                            </summary>
                            <code className="break-all">
                              {row.action} · {row.entityId}
                            </code>
                          </details>
                        ) : (
                          activityReason(row, t) || (!row.integrity ? '—' : '')
                        )}
                        {row.integrity && (
                          <div className="text-xs text-muted">
                            {t('activity.integrity')} ·{' '}
                            {integrityLabel(row.integrity, t)}
                          </div>
                        )}
                        {auditAll && play && (
                          <details className="mt-1 text-xs">
                            <summary className="cursor-pointer text-accent-strong">
                              Play Integrity
                            </summary>
                            <div className="py-1 font-mono">
                              {Object.entries(play).map(([key, value]) => (
                                <div key={key}>
                                  {key} = {String(value)}
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </PanelBody>
        <PanelFooter className="flex items-center gap-2 text-xs text-muted">
          <span className="mr-auto">{t('activity.page', { page })}</span>
          <button
            className={button}
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            {t('devices.previous')}
          </button>
          <button
            className={button}
            disabled={!result?.hasMore}
            onClick={() => setPage(page + 1)}
          >
            {t('devices.next')}
          </button>
        </PanelFooter>
      </Panel>
    </PageContainer>
  );
}
