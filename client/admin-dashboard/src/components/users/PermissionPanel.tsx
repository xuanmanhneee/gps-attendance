import { useEffect, useState } from 'react';
import {
  LoginPermissions,
  PermissionScopes,
  grantKey,
  type Permission,
  type PermissionGrant,
} from '@gps-attendance/shared';
import { toast } from 'react-toastify';
import { httpClient } from '../../api/http';
import { useAuth } from '../../hooks/useAuth';
import { useLocale } from '../../hooks/useLocale';
type Person = {
  id: number;
  code: string;
  fullname: string;
  access: { permissions: string[]; grants: PermissionGrant[] } | null;
};
type Catalog = {
  users: Person[];
  units: { name: string; externalId: string | null }[];
  sessions: {
    id: number;
    title: string;
    externalId: string | null;
    assignments: { userId: number }[];
  }[];
};
function accessKey(person?: Person) {
  return JSON.stringify([
    [...(person?.access?.permissions ?? [])].sort(),
    person?.access?.grants.map(grantKey).sort() ?? [],
  ]);
}
const path = '/v2/admin/permissions';
const field = 'rounded-lg border border-line bg-surface p-2 text-sm';
const target = (g: PermissionGrant) => g.sessionId ?? g.unitId ?? '';
export function PermissionPanel() {
  const { user } = useAuth();
  const vi = useLocale().locale === 'vi';
  const [data, setData] = useState<Catalog>();
  const [id, select] = useState('');
  const [rules, setRules] = useState<PermissionGrant[]>([]);
  const [clients, setClients] = useState<string[]>([]);
  const [permission, setPermission] = useState<Permission>('session.read');
  const [scope, setScope] = useState<string>('own');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const failed = vi
    ? 'Không thể cập nhật. Kiểm tra quyền và dữ liệu.'
    : 'Update failed. Check permissions and inputs.';
  useEffect(() => {
    let live = true;
    void httpClient.getFresh<Catalog>(path).then(
      (c) => {
        if (live) setData(c);
      },
      () => {
        if (live) setError(true);
      },
    );
    return () => {
      live = false;
    };
  }, []);
  if (!data)
    return (
      <p role="status">
        {error
          ? vi
            ? 'Không tải được quyền'
            : 'Unable to load permissions'
          : '…'}
      </p>
    );

  const person = data.users.find((u) => String(u.id) === id);
  const protectedUser =
    person?.code === user?.code ||
    person?.access?.permissions.some(
      (p) => !LoginPermissions.some((c) => c === p),
    );
  const editable = person && user?.managePermissions && !protectedUser;
  const targets = (
    scope === 'unit'
      ? data.units.map((u) => [u.externalId, u.name])
      : data.sessions.map((s) => [s.externalId, s.title])
  ).filter(([k]) => k);
  function open(p?: Person) {
    select(p ? String(p.id) : '');
    setClients(p?.access?.permissions ?? []);
    setRules(p?.access?.grants ?? []);
  }
  async function save(url: string, body: object) {
    setBusy(true);
    try {
      if (url === path + '/' + id) {
        const latest = await httpClient.getFresh<Catalog>(path);
        const current = latest.users.find((u) => String(u.id) === id);
        if (!current || accessKey(current) !== accessKey(person)) {
          setData(latest);
          open(current);
          toast.error(vi
            ? 'Quyền đã thay đổi ở nơi khác. Đã tải lại, vui lòng kiểm tra trước khi sửa tiếp.'
            : 'Permissions changed elsewhere. Review the refreshed permissions before editing.');
          return;
        }
      }
      await httpClient.put(url, body);
      const next = await httpClient.getFresh<Catalog>(path);
      setData(next);
      if (url === path + '/' + id)
        open(next.users.find((u) => String(u.id) === id));
      toast.success(vi ? 'Đã lưu' : 'Saved');
    } catch {
      toast.error(failed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset
      disabled={busy}
      className="grid min-w-0 gap-4 rounded-xl border border-line bg-surface p-5 text-sm text-ink"
    >
      <label>
        {vi ? 'Người dùng' : 'User'}{' '}
        <select
          className={field}
          value={id}
          onChange={(e) =>
            open(data.users.find((u) => String(u.id) === e.target.value))
          }
        >
          <option value="">{vi ? 'Chọn người dùng' : 'Select a user'}</option>
          {data.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.code} · {u.fullname}
            </option>
          ))}
        </select>
      </label>
      {person && (
        <>
          {protectedUser && (
            <p>
              {vi
                ? 'Tài khoản được bảo vệ, chỉ xem.'
                : 'Protected account, read only.'}
            </p>
          )}
          <fieldset disabled={!editable} className="grid min-w-0 gap-3">
            <div className="flex gap-4">
              {LoginPermissions.map((c) => (
                <label key={c}>
                  <input
                    type="checkbox"
                    checked={clients.includes(c)}
                    onChange={(e) =>
                      setClients(
                        e.target.checked
                          ? [...clients, c]
                          : clients.filter((x) => x !== c),
                      )
                    }
                  />{' '}
                  {c}
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {rules.map((g, i) => (
                <button
                  type="button"
                  className={field}
                  key={grantKey(g)}
                  onClick={() => setRules(rules.filter((_, j) => i !== j))}
                >
                  {g.permission} · {g.scope} {target(g)} {editable ? '×' : ''}
                </button>
              ))}
            </div>
            {editable && (
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const key = String(
                    new FormData(e.currentTarget).get('target') ?? '',
                  );
                  if (
                    rules.some(
                      (g) =>
                        g.permission === permission &&
                        g.scope === scope &&
                        target(g) === key,
                    )
                  )
                    return;
                  setRules([
                    ...rules,
                    {
                      permission,
                      scope,
                      ...(scope === 'unit'
                        ? { unitId: key }
                        : scope === 'assigned'
                          ? { sessionId: key }
                          : {}),
                    } as PermissionGrant,
                  ]);
                }}
              >
                <select
                  className={field}
                  aria-label={vi ? 'Quyền' : 'Permission'}
                  value={permission}
                  onChange={(e) => {
                    const p = e.target.value as Permission;
                    setPermission(p);
                    setScope(PermissionScopes[p][0]);
                  }}
                >
                  {Object.keys(PermissionScopes).map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
                <select
                  className={field}
                  aria-label={vi ? 'Phạm vi' : 'Scope'}
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                >
                  {PermissionScopes[permission].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                {(scope === 'assigned' || scope === 'unit') && (
                  <select
                    className={field}
                    name="target"
                    aria-label={vi ? 'Đích' : 'Target'}
                    required
                  >
                    <option value="">—</option>
                    {targets.map(([k, v]) => (
                      <option key={k} value={k}>
                        {v} ({k})
                      </option>
                    ))}
                  </select>
                )}
                <button className={field} disabled={rules.length >= 100}>
                  {vi ? 'Thêm quyền' : 'Add permission'}
                </button>
              </form>
            )}

            {editable && (
              <button
                className="w-fit rounded-lg bg-accent-strong px-4 py-2 font-semibold text-white"
                onClick={() =>
                  void save(path + '/' + id, {
                    permissions: clients,
                    grants: rules,
                  })
                }
              >
                {vi ? 'Lưu quyền' : 'Save permissions'}
              </button>
            )}
          </fieldset>
          {!protectedUser && user?.assignPermissions && (
            <details>
              <summary className="cursor-pointer">
                {vi
                  ? 'Phân công phiên (áp dụng ngay)'
                  : 'Session assignments (immediate)'}
              </summary>
              {data.sessions.map((s) => (
                <label key={s.id} className="block py-1">
                  <input
                    type="checkbox"
                    checked={s.assignments.some((a) => a.userId === person.id)}
                    onChange={(e) =>
                      void save(path + '/assignments/' + s.id + '/' + id, {
                        assigned: e.target.checked,
                      })
                    }
                  />{' '}
                  {s.title} #{s.id}
                </label>
              ))}
            </details>
          )}
        </>
      )}
    </fieldset>
  );
}
