import { useEffect, useState } from 'react';
import {
  PermissionScopes,
  type Permission,
  type PermissionGrant,
  type UnitResponse,
} from '@gps-attendance/shared';
import { toast } from 'react-toastify';
import { httpClient } from '../../api/http';
import { useAuth } from '../../hooks/useAuth';
import { useLocale } from '../../hooks/useLocale';
import type { AdminUser } from '../../types/admin-user';

type Member = { userId: number };
type Group = {
  id: string;
  name: string;
  permissions: string[];
  grants: PermissionGrant[];
  memberships: Member[];
};
type Catalog = {
  roles: Group[];
  units: { name: string; externalId: string }[];
  sessions: {
    id: number;
    title: string;
    externalId: string;
    assignments: Member[];
  }[];
};
const path = '/access/v2/admin/roles';
const field = 'rounded-lg border border-line bg-surface p-2 text-sm';
const button =
  'rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white disabled:opacity-50';
const target = (g: PermissionGrant) => g.sessionId ?? g.unitId ?? '';

export function RolePanel({
  users,
  units,
}: {
  users: AdminUser[];
  units: UnitResponse[];
}) {
  const { user } = useAuth();
  const vi = useLocale().locale === 'vi';
  const [data, setData] = useState<Catalog>();
  const [id, select] = useState('');
  const [name, setName] = useState('');
  const [rules, setRules] = useState<PermissionGrant[]>([]);
  const [clients, setClients] = useState<string[]>([]);
  const [members, setMembers] = useState<number[]>([]);
  const [permission, setPermission] = useState<Permission>('session.read');
  const [scope, setScope] = useState<string>('own');
  const [unit, filter] = useState('');
  const [session, setSession] = useState('');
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
            ? 'Không tải được nhóm quyền'
            : 'Unable to load groups'
          : '…'}
      </p>
    );
  const group = data.roles.find((g) => g.id === id);
  function open(g?: Group) {
    setSession('');
    select(g?.id ?? '');
    setName(g?.name ?? '');
    setClients(g?.permissions ?? []);
    setRules(g?.grants ?? []);
    setMembers(g?.memberships.map((m) => m.userId) ?? []);
  }
  async function save(request: () => Promise<unknown>, create = false) {
    setBusy(true);
    try {
      const result = (await request()) as Group;
      const next = await httpClient.getFresh<Catalog>(path);
      setData(next);
      open(next.roles.find((g) => g.id === (create ? result.id : id)));
      toast.success(vi ? 'Đã lưu' : 'Saved');
    } catch {
      toast.error(failed);
    } finally {
      setBusy(false);
    }
  }
  const editable =
    user?.manageRoles && !['admin', 'organizer', 'participant'].includes(id);
  const selected = data.sessions.find((s) => s.externalId === session);
  const targets =
    scope === 'unit'
      ? data.units.map((u) => [u.externalId, u.name])
      : scope === 'assigned'
        ? data.sessions.map((s) => [s.externalId, s.title])
        : [];
  const people = users.filter((u) => !unit || String(u.unitId) === unit);
  const roots = new Set(
    data.roles.find((g) => g.id === 'admin')?.memberships.map((m) => m.userId),
  );
  const original = new Set(group?.memberships.map((m) => m.userId));
  const checked = new Set(members);
  const affected = users.filter((u) => original.has(u.id));
  return (
    <fieldset
      disabled={busy}
      className="grid gap-4 rounded-xl border border-line bg-surface p-5 text-sm text-ink"
    >
      <label>
        {vi ? 'Nhóm quyền' : 'Group'}{' '}
        <select
          className={field}
          value={id}
          onChange={(e) =>
            open(data.roles.find((g) => g.id === e.target.value))
          }
        >
          <option value="">{vi ? 'Tạo nhóm mới' : 'New group'}</option>
          {data.roles.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name} ({g.memberships.length})
            </option>
          ))}
        </select>
      </label>
      <fieldset disabled={!editable} className="grid gap-3">
        <input
          className={field}
          placeholder={vi ? 'Tên nhóm' : 'Group name'}
          aria-label={vi ? 'Tên nhóm' : 'Group name'}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="flex gap-4">
          {['dashboard.login', 'mobile.login'].map((c) => (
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
              key={i}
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
        <p>
          {vi ? 'Người chịu ảnh hưởng' : 'Affected users'} ({affected.length}) ·{' '}
          {affected.map((u) => u.fullname + ' (' + u.code + ')').join(', ') ||
            '—'}
        </p>
        {editable && (
          <button
            className={button}
            disabled={!name.trim()}
            onClick={() => {
              const body = { name, rules, clients };
              void save(
                () =>
                  id
                    ? httpClient.put(path + '/' + id, body)
                    : httpClient.post(path, body),
                !id,
              );
            }}
          >
            {vi ? 'Lưu nhóm' : 'Save group'}
          </button>
        )}
        {editable && group && !group.memberships.length && (
          <button
            type="button"
            className="text-danger"
            onClick={() => {
              if (
                window.confirm(
                  vi ? 'Xóa nhóm trống này?' : 'Delete this empty group?',
                )
              )
                void save(() => httpClient.delete(path + '/' + id));
            }}
          >
            {vi ? 'Xóa nhóm' : 'Delete group'}
          </button>
        )}
      </fieldset>
      {id && id !== 'admin' && user?.assignRoles && (
        <>
          <div className="flex flex-wrap gap-2">
            <select
              className={field}
              aria-label={vi ? 'Đơn vị' : 'Unit'}
              value={unit}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="">{vi ? 'Mọi đơn vị' : 'All units'}</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <select
              className={field}
              aria-label={vi ? 'Phân công phiên' : 'Session assignment'}
              value={session}
              onChange={(e) => setSession(e.target.value)}
            >
              <option value="">
                {vi ? 'Thành viên nhóm' : 'Group members'}
              </option>
              {data.sessions.map((s) => (
                <option key={s.id} value={s.externalId}>
                  {s.title} #{s.id}
                </option>
              ))}
            </select>
          </div>
          {unit && !selected && (
            <div className="flex gap-3">
              <button
                type="button"
                className={field}
                onClick={() =>
                  setMembers([
                    ...new Set([
                      ...members,
                      ...people
                        .filter((u) => !roots.has(u.id) && u.code !== user.code)
                        .map((u) => u.id),
                    ]),
                  ])
                }
              >
                {vi ? 'Chọn cả đơn vị' : 'Select unit'}
              </button>
              <button
                type="button"
                className={field}
                onClick={() =>
                  setMembers(
                    members.filter(
                      (id) => roots.has(id) || !people.some((p) => p.id === id),
                    ),
                  )
                }
              >
                {vi ? 'Bỏ chọn đơn vị' : 'Deselect unit'}
              </button>
            </div>
          )}
          <div className="grid max-h-80 gap-2 overflow-auto">
            {people.length === 0 && (vi ? 'Không có người dùng' : 'No users')}
            {people.map((u) => (
              <label key={u.id}>
                <input
                  type="checkbox"
                  disabled={roots.has(u.id) || u.code === user.code}
                  checked={
                    selected
                      ? selected.assignments.some((m) => m.userId === u.id)
                      : checked.has(u.id)
                  }
                  onChange={(e) => {
                    const assigned = e.target.checked;
                    if (selected)
                      void save(() =>
                        httpClient.put(
                          path + '/assignments/' + selected.id + '/' + u.id,
                          { assigned },
                        ),
                      );
                    else
                      setMembers(
                        assigned
                          ? [...members, u.id]
                          : members.filter((x) => x !== u.id),
                      );
                  }}
                />{' '}
                {u.fullname} · {u.code}
              </label>
            ))}
          </div>
          {selected ? (
            <p>
              {vi
                ? 'Phân công áp dụng ngay cho phiên, độc lập với nhóm.'
                : 'Assignments apply immediately to the session, independently of groups.'}
            </p>
          ) : (
            <button
              className={button}
              onClick={() =>
                void save(() =>
                  httpClient.put(path + '/' + id + '/members', {
                    add: members.filter((id) => !original.has(id)),
                    remove: [...original].filter((id) => !checked.has(id)),
                  }),
                )
              }
            >
              {vi ? 'Lưu thành viên' : 'Save members'} ({members.length})
            </button>
          )}
        </>
      )}
    </fieldset>
  );
}
