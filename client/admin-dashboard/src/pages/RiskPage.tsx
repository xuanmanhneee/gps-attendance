import { useEffect, useState } from 'react';
import { MdRefresh } from 'react-icons/md';
import { toast } from 'react-toastify';
import {
  riskLevel,
  type RiskAction,
  type RiskItem,
  type RiskPage as Results,
} from '@gps-attendance/shared';
import { riskApi } from '../api/risk.api';
import { Dialog } from '../components/ui/Dialog';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/ui/DataState';
import { PageContainer } from '../components/ui/PageContainer';
import { Panel, PanelBody, PanelFooter } from '../components/ui/Panel';
import { useAuth } from '../hooks/useAuth';
import { useTranslation } from '../hooks/useTranslation';

type Action = Exclude<RiskAction, 'EXPLAIN'>;
const button =
  'rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-40';
const tone = {
  normal: 'bg-surface-subtle text-muted',
  warning: 'bg-warning-soft text-warning',
  review: 'bg-warning-soft text-warning',
  high: 'bg-danger-soft text-danger',
  critical: 'bg-danger-soft text-danger',
};
function choices(row: RiskItem, riskAll: boolean): Action[] {
  if (!riskAll)
    return row.active && row.status === 'OPEN' && !row.referral
      ? ['REFER']
      : [];
  const actions: Action[] = [];
  if (row.active) {
    if (row.status === 'OPEN') actions.push('CONFIRM', 'DISMISS');
    else actions.push('CLEAR');
  }
  if (row.locked) actions.push('UNLOCK');
  else if ((row.confirmedScore ?? 0) >= 100) actions.push('LOCK');
  return actions;
}
export default function RiskPage() {
  const { t, locale } = useTranslation();
  const { user } = useAuth();
  const riskAll = !!user?.riskAll;
  const [view, setView] = useState('all');
  const [userId, setUserId] = useState<number>();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Results | null>();
  const [edit, setEdit] = useState<{ row: RiskItem; action: Action }>();
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const refresh = () => setRevision((n) => n + 1);
  useEffect(() => {
    let current = true;
    setResult(undefined);
    riskApi
      .list(page, view, userId)
      .then((data) => {
        if (current) {
          if (!data.items.length && page > 1) setPage(page - 1);
          else setResult(data);
        }
      })
      .catch(() => {
        if (current) setResult(null);
      });
    return () => {
      current = false;
    };
  }, [page, view, userId, revision, riskAll]);
  async function save() {
    if (!edit || saving || !note.trim()) return;
    setSaving(true);
    try {
      await riskApi.change(edit.row.id, edit.action, note.trim());
      setEdit(undefined);
      refresh();
      window.dispatchEvent(new Event('risk-updated'));
    } catch {
      toast.error(t('risk.failed'));
    } finally {
      setSaving(false);
    }
  }
  return (
    <PageContainer>
      <Panel>
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <p className="mr-auto max-w-2xl text-sm text-muted">
            {t(riskAll ? 'risk.admin' : 'risk.organizer')}
          </p>
          {userId && (
            <button
              className={button}
              onClick={() => {
                setUserId(undefined);
                setPage(1);
              }}
            >
              {t('activity.reset')}
            </button>
          )}
          <select
            className={button + ' bg-surface'}
            aria-label={t('navigation.risk')}
            value={view}
            onChange={(e) => {
              setPage(1);
              setView(e.target.value);
            }}
          >
            {(
              [
                'all',
                'active',
                'referred',
                ...(riskAll ? ['high' as const] : []),
              ] as const
            ).map((v) => (
              <option key={v} value={v}>
                {t(`risk.${v}`)}
              </option>
            ))}
          </select>
          <button
            className={button + ' flex items-center gap-1'}
            onClick={refresh}
          >
            <MdRefresh aria-hidden />
            {t('common.refresh')}
          </button>
        </div>
        <PanelBody className="overflow-auto">
          {result === undefined ? (
            <LoadingState />
          ) : result === null ? (
            <ErrorState onRetry={refresh} />
          ) : !result.items.length ? (
            <EmptyState title={t('risk.none')} />
          ) : (
            <table className="w-full min-w-[840px] text-left text-[13px] text-ink">
              <thead className="sticky top-0 bg-surface-subtle text-xs text-muted">
                <tr>
                  {(
                    [
                      'activity.account',
                      'navigation.risk',
                      'devices.status',
                      ...(riskAll ? ['risk.score' as const] : []),
                      'risk.action',
                    ] as const
                  ).map((k) => (
                    <th className="px-4 py-3" key={k} scope="col">
                      {t(k)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.items.map((row) => {
                  const level = riskLevel(row.score ?? 0);
                  return (
                    <tr
                      key={row.id}
                      className="align-top hover:bg-surface-subtle"
                    >
                      <td className="px-4 py-4">
                        <button
                          title={t('risk.history')}
                          className="font-semibold text-accent-strong hover:underline"
                          onClick={() => {
                            setUserId(row.userId);
                            setPage(1);
                            setView('all');
                          }}
                        >
                          {row.username}
                        </button>
                        <div className="mt-1 text-xs text-muted">
                          {row.title}
                        </div>
                        <time className="text-xs text-muted">
                          {new Date(row.createdAt).toLocaleString(locale)}
                        </time>
                        {row.locked && (
                          <div className="text-danger">{t('risk.locked')}</div>
                        )}
                      </td>
                      <td className="max-w-sm break-words px-4 py-4">
                        <strong>{t(`risk.${row.kind}`)}</strong>
                        {row.sharedLogin && (
                          <div className="mt-1 text-xs text-muted">
                            {t('risk.pair', {
                              linked: row.sharedLogin.linkedUserId,
                              login: row.sharedLogin.loginUserId,
                            })}
                          </div>
                        )}
                        <div className="mt-1 text-xs text-muted">
                          {t('risk.flag', { id: row.id })}
                          {row.auditId && ' · Audit #' + row.auditId}
                        </div>
                        {(['explanation', 'referral', 'decision'] as const).map(
                          (k) =>
                            row[k] && (
                              <p key={k} className="mt-2 text-xs">
                                <b>{t(`risk.${k}`)}</b> · {row[k]}
                              </p>
                            ),
                        )}
                      </td>
                      <td className="px-4 py-4">
                        {t(`risk.${row.status}`)}
                        <div
                          className={
                            row.active ? 'mt-1 text-warning' : 'mt-1 text-muted'
                          }
                        >
                          {row.active && row.points > 0
                            ? '+' + t('risk.points', { n: row.points })
                            : t('risk.noPoints')}
                        </div>
                      </td>
                      {riskAll && (
                        <td className="px-4 py-4">
                          <span
                            className={
                              'inline-block rounded-md px-2 py-1 font-semibold ' +
                              tone[level]
                            }
                          >
                            {row.score} · {t(`risk.${level}`)}
                          </span>
                          <div className="mt-1 text-xs text-muted">
                            {t('risk.CONFIRMED')} · {row.confirmedScore}
                          </div>
                          {row.device && (
                            <div className="mt-2 text-xs text-muted">
                              {t('navigation.devices')} ·{' '}
                              {t('risk.points', { n: row.deviceScore ?? 0 })}
                              <div className="font-mono">{row.device}</div>
                            </div>
                          )}
                        </td>
                      )}
                      <td className="px-4 py-4">
                        <div className="flex max-w-56 flex-wrap gap-2">
                          {choices(row, riskAll)
                            .filter((action) =>
                              user?.permissions.some(
                                (p) => p === 'risk.' + action.toLowerCase(),
                              ),
                            )
                            .map((action) => (
                              <button
                                className={button}
                                key={action}
                                onClick={() => {
                                  setNote('');
                                  setEdit({ row, action });
                                }}
                              >
                                {t(`risk.${action}`)}
                              </button>
                            ))}
                        </div>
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
      {edit && (
        <Dialog
          ariaLabel={t(`risk.${edit.action}`)}
          canClose={!saving}
          onClose={() => setEdit(undefined)}
          panelClassName="max-w-md p-5 text-ink"
        >
          <h2 className="font-bold">
            {t(`risk.${edit.action}`)} · {edit.row.username}
          </h2>
          <p className="mt-2 text-sm text-muted">
            {edit.row.title} · {t(`risk.${edit.row.kind}`)}
          </p>
          <label className="mt-4 block text-sm">
            {t('risk.note')}
            <textarea
              className="mt-2 w-full rounded-lg border border-line bg-surface p-3"
              maxLength={500}
              rows={4}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="mt-4 flex justify-end gap-2">
            <button
              className={button}
              disabled={saving}
              onClick={() => setEdit(undefined)}
            >
              {t('risk.close')}
            </button>
            <button
              className={
                'rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-40 ' +
                (edit.action === 'LOCK' ? 'bg-danger' : 'bg-accent-strong')
              }
              disabled={saving || !note.trim()}
              onClick={() => void save()}
            >
              {t(`risk.${edit.action}`)}
            </button>
          </div>
        </Dialog>
      )}
    </PageContainer>
  );
}
