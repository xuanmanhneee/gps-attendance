import { useEffect, useState, type FormEvent } from 'react';
import { MdContentCopy, MdRefresh } from 'react-icons/md';
import { toast } from 'react-toastify';
import {
  ApiError,
  DeviceTrustErrorCode,
  DeviceTrustStatus,
  type DeviceListResponse,
  type DeviceRequest,
  type RegisteredDeviceItem,
} from '@gps-attendance/shared';
import { deviceTrustApi } from '../api/device-trust.api';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/ui/DataState';
import { Dialog } from '../components/ui/Dialog';
import { PageContainer } from '../components/ui/PageContainer';
import { Panel, PanelBody, PanelFooter } from '../components/ui/Panel';
import { useAuth } from '../hooks/useAuth';
import { useTranslation } from '../hooks/useTranslation';

const statuses = Object.values(DeviceTrustStatus);
const tones = {
  TRUSTED: 'bg-positive-soft text-positive',
  BLOCKED: 'bg-danger-soft text-danger',
  UNVERIFIED: 'bg-warning-soft text-warning',
};
const actions = {
  TRUSTED: 'devices.approve',
  BLOCKED: 'devices.block',
  UNVERIFIED: 'devices.unverify',
  reset: 'devices.reset',
} as const;
type Action = keyof typeof actions;
const field =
  'rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent-strong';
const button =
  'rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-40';

function RequestQueue({
  revision,
  refresh,
}: {
  revision: number;
  refresh: () => void;
}) {
  const { t, locale } = useTranslation();
  const [rows, setRows] = useState<DeviceRequest[] | null>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void deviceTrustApi.requests().then(
      (data) => {
        if (active) setRows(data);
      },
      () => {
        if (active) setRows(null);
      },
    );
    return () => {
      active = false;
    };
  }, [revision]);
  async function decide(
    row: DeviceRequest,
    status: 'APPROVED' | 'REJECTED',
    note: string,
  ) {
    if (busy || !note) return;
    setBusy(true);
    try {
      await deviceTrustApi.decide(row.id, status, note);
      toast.success(t('devices.saved'));
    } catch {
      toast.error(t('devices.failed'));
    } finally {
      setBusy(false);
      refresh();
    }
  }
  const deviceInfo = (device: DeviceRequest['target'], label: string) => (
    <div className="min-w-0 rounded-lg bg-surface-subtle px-3 py-2">
      <div className="text-xs text-muted">{label}</div>
      <div className="break-words font-semibold">
        {device.model || device.platform}{' '}
        <span className="text-muted">#{device.id}</span>
      </div>
      <details className="mt-1 text-xs text-muted">
        <summary className="cursor-pointer text-accent-strong">
          {t('devices.keyDetails')}
        </summary>
        <code className="block break-all py-1">
          {device.fingerprint ?? t('devices.noKey')}
        </code>
      </details>
    </div>
  );
  return (
    <Panel>
      <PanelBody className="max-h-96 overflow-auto p-4">
        <h2 className="font-semibold text-ink">
          {t('devices.requests')} {rows && '(' + rows.length + ')'}
        </h2>
        {rows === null ? (
          <ErrorState onRetry={refresh} />
        ) : rows === undefined ? (
          <LoadingState />
        ) : !rows.length ? (
          <p className="mt-2 text-sm text-muted">{t('devices.noRequests')}</p>
        ) : (
          rows.map((row) => (
            <form
              key={row.id}
              className="mt-3 grid gap-2 border-t border-line pt-3 text-sm text-ink"
              onSubmit={(event) => {
                event.preventDefault();
                const submitter = (event.nativeEvent as SubmitEvent).submitter;
                if (!(submitter instanceof HTMLButtonElement)) return;
                const note = String(
                  new FormData(event.currentTarget).get('note') ?? '',
                ).trim();
                void decide(
                  row,
                  submitter.value === 'approve' ? 'APPROVED' : 'REJECTED',
                  note,
                );
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <strong>
                  {row.userFullname} · {row.userCode}
                </strong>
                <time className="text-xs text-muted" dateTime={row.createdAt}>
                  {new Date(row.createdAt).toLocaleString(locale)}
                </time>
              </div>
              <p className="break-words text-muted">
                <span className="font-medium text-ink">
                  {row.previous ? t('devices.swap') : t('devices.add')}
                </span>
                {' · '}
                {row.reason}
              </p>
              <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr))]">
                {row.previous &&
                  deviceInfo(row.previous, t('devices.previousDevice'))}
                {deviceInfo(row.target, t('devices.requestedDevice'))}
              </div>
              {row.fastCheckInSuspended && (
                <strong className="text-warning">{t('devices.shared')}</strong>
              )}
              <div className="flex flex-wrap gap-2">
                <input
                  className={field + ' min-w-0 flex-[1_1_12rem]'}
                  aria-label={t('devices.decision')}
                  placeholder={t('devices.decision')}
                  name="note"
                  required
                  maxLength={500}
                  pattern=".*\S.*"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-accent-strong px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
                  disabled={busy}
                  value="approve"
                >
                  {t('devices.approve')}
                </button>
                <button
                  type="submit"
                  className={button + ' text-danger'}
                  disabled={busy}
                  value="reject"
                >
                  {t('devices.reject')}
                </button>
              </div>
            </form>
          ))
        )}
      </PanelBody>
    </Panel>
  );
}
export default function DevicesPage() {
  const { t, locale } = useTranslation();
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<DeviceListResponse | null>();
  const [selected, setSelected] = useState<RegisteredDeviceItem | null>(null);
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      async () => {
        setResult(undefined);
        try {
          const data = await deviceTrustApi.list(page, search, status);
          if (!active) return;
          if (page > Math.max(1, data.totalPages))
            setPage(Math.max(1, data.totalPages));
          else setResult(data);
        } catch {
          if (active) setResult(null);
        }
      },
      search ? 250 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [page, search, status, revision]);

  const copyId = async (id: string, fingerprint = false) => {
    try {
      await navigator.clipboard.writeText(id);
      toast.success(
        t(fingerprint ? 'devices.fingerprintCopied' : 'devices.copied'),
      );
    } catch {
      toast.error(t('devices.copyFailed'));
    }
  };

  return (
    <PageContainer>
      {user?.permissions.includes('device.request.decide') && (
        <RequestQueue revision={revision} refresh={refresh} />
      )}
      <Panel>
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <input
            type="search"
            className={field + ' min-w-48 flex-1'}
            placeholder={t('devices.search')}
            aria-label={t('devices.search')}
            maxLength={255}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <select
            className={field}
            aria-label={t('devices.status')}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">{t('devices.all')}</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {t(`devices.${s}`)}
              </option>
            ))}
          </select>
          <button
            className={button + ' flex items-center gap-2'}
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
            <EmptyState />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3 px-5 py-3 text-xs text-muted">
                {t('devices.pageStats')}
                {statuses.map((s) => (
                  <span key={s} className="flex gap-1.5">
                    {t(`devices.${s}`)}{' '}
                    <strong className="text-ink">
                      {result.items.filter((d) => d.trustStatus === s).length}
                    </strong>
                  </span>
                ))}
              </div>
              <table className="w-full min-w-[740px] text-left text-[13px] text-ink">
                <thead className="sticky top-0 bg-surface-subtle text-xs text-muted">
                  <tr>
                    {(
                      [
                        'devices.user',
                        'navigation.devices',
                        'devices.status',
                        'devices.lastSeen',
                        'devices.actions',
                      ] as const
                    ).map((key) => (
                      <th key={key} scope="col" className="px-5 py-3">
                        {t(key)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {result.items.map((d) => (
                    <tr key={d.id} className="hover:bg-surface-subtle">
                      <td className="px-5 py-3 font-semibold">
                        {d.userFullname}
                        <div className="text-xs font-normal text-muted">
                          {d.userCode}
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        {d.model} · {d.platform}
                        <div className="flex items-center gap-2 text-xs text-muted">
                          <code className="max-w-72 break-all">
                            {d.deviceId}
                          </code>
                          <button
                            aria-label={t('devices.copy')}
                            title={t('devices.copy')}
                            className="p-1 hover:text-accent-strong"
                            onClick={() => void copyId(d.deviceId)}
                          >
                            <MdContentCopy />
                          </button>
                        </div>
                        {d.fingerprint ? (
                          <button
                            type="button"
                            className="flex items-center gap-2 py-1 text-xs text-muted hover:text-accent-strong"
                            title={d.fingerprint}
                            aria-label={t('devices.copyFingerprint')}
                            onClick={() =>
                              d.fingerprint && void copyId(d.fingerprint, true)
                            }
                          >
                            <code>SHA-256 · {d.fingerprint.slice(0, 16)}…</code>
                            <MdContentCopy aria-hidden />
                          </button>
                        ) : (
                          <span className="text-xs text-warning">
                            {t('devices.noKey')}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={
                            tones[d.trustStatus] +
                            ' whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold'
                          }
                        >
                          {t(`devices.${d.trustStatus}`)}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        {new Date(d.lastSeenAt).toLocaleString(locale)}
                        <div className="text-xs text-muted">
                          {t('devices.firstSeen', {
                            date: new Date(d.firstSeenAt).toLocaleDateString(
                              locale,
                            ),
                          })}
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <button
                          className={button}
                          onClick={() => setSelected(d)}
                        >
                          {t('devices.manage')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </PanelBody>
        {result && result.total > 0 && (
          <PanelFooter className="flex items-center gap-2 text-xs text-muted">
            <span className="mr-auto">
              {t('devices.page', {
                count: result.total,
                page: result.page,
                pages: result.totalPages,
              })}
            </span>
            <button
              className={button}
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              {t('devices.previous')}
            </button>
            <button
              className={button}
              disabled={page >= result.totalPages}
              onClick={() => setPage(page + 1)}
            >
              {t('devices.next')}
            </button>
          </PanelFooter>
        )}
      </Panel>
      {selected && (
        <ManageDevice
          device={selected}
          onClose={() => setSelected(null)}
          onSaved={refresh}
        />
      )}
    </PageContainer>
  );
}

function ManageDevice({
  device,
  onClose,
  onSaved,
}: {
  device: RegisteredDeviceItem;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [action, setAction] = useState<Action | ''>('');
  const [saving, setSaving] = useState(false);
  const label = (a: Action) =>
    t(
      a === 'UNVERIFIED' && device.trustStatus === 'BLOCKED'
        ? 'devices.unblock'
        : actions[a],
    );
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!action || saving) return;
    const form = new FormData(event.currentTarget);
    const note = String(form.get('note')).trim() || undefined;
    setSaving(true);
    try {
      if (action === 'reset') await deviceTrustApi.resetDevice(device.id, note);
      else await deviceTrustApi.updateTrust(device.id, action, note);
      toast.success(t('devices.saved'));
      onSaved();
      onClose();
    } catch (error) {
      toast.error(
        t(
          error instanceof ApiError &&
            error.code === DeviceTrustErrorCode.INVALID_CHANGE
            ? 'devices.invalidChange'
            : 'devices.failed',
        ),
      );
      setSaving(false);
    }
  };
  return (
    <Dialog
      ariaLabel={t('devices.manage')}
      canClose={!saving}
      onClose={onClose}
      panelClassName="max-w-md"
    >
      <form
        onSubmit={submit}
        className="max-h-[90dvh] overflow-y-auto p-5 text-sm text-ink"
      >
        <h2 className="font-bold">
          {device.userFullname} · {device.userCode}
        </h2>
        <div className="mb-4 mt-2 space-y-2 rounded-lg border border-line bg-surface-subtle p-3 text-xs">
          <p className="break-all font-semibold">
            {device.model} · {device.platform} ·{' '}
            {t(`devices.${device.trustStatus}`)}
          </p>
          <p className="break-all text-muted">ID · {device.deviceId}</p>
          {device.fingerprint ? (
            <code className="block select-all break-all">
              SHA-256 · {device.fingerprint}
            </code>
          ) : (
            <p className="text-warning">{t('devices.noKeyHint')}</p>
          )}
        </div>
        <fieldset disabled={saving} className="grid gap-3">
          <select
            required
            aria-label={t('devices.actions')}
            className={field}
            value={action}
            onChange={(e) => setAction(e.target.value as Action)}
          >
            <option value="" disabled>
              {t('devices.actions')}
            </option>
            {(Object.keys(actions) as Action[])
              .filter(
                (a) =>
                  user?.permissions.includes(
                    a === 'reset' ? 'device.reset' : 'device.trust',
                  ) &&
                  a !== device.trustStatus &&
                  (a !== 'TRUSTED' || !!device.fingerprint) &&
                  (device.trustStatus !== 'BLOCKED' || a !== 'reset'),
              )
              .map((a) => (
                <option key={a} value={a}>
                  {label(a)}
                </option>
              ))}
          </select>
          {action === 'TRUSTED' && (
            <p className="text-muted">{t('attendanceReview.trustHint')}</p>
          )}
          {action === 'reset' && (
            <p className="text-danger">{t('devices.resetHint')}</p>
          )}
          <textarea
            name="note"
            maxLength={500}
            aria-label={t('devices.note')}
            placeholder={t('devices.note')}
            className={field}
          />
          <div className="flex justify-end gap-2">
            <button type="button" className={button} onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={!action}
              className={
                'rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-40 ' +
                (action === 'reset' || action === 'BLOCKED'
                  ? 'bg-danger'
                  : 'bg-accent-strong')
              }
            >
              {action ? label(action) : t('devices.manage')}
            </button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}
