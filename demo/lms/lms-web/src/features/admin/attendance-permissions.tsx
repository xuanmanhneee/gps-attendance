import { useEffect, useState } from 'react';
import { permissionGroups } from '../../../../src/integration/attendance-labels.ts';
import type { PermissionGrant } from '../../../../src/integration/attendance-grants.ts';
import { lmsApi, type AttendanceAccess } from '../../api/lms-api';

export function GrantPicker({
  selected,
  setSelected,
}: {
  selected: PermissionGrant[];
  setSelected: (next: PermissionGrant[]) => void;
}) {
  const [group, change] = useState(permissionGroups[0]);
  const has = (grant: PermissionGrant) =>
    selected.some(
      (s) => s.permission === grant.permission && s.scope === grant.scope,
    );
  return (
    <fieldset className="field--full min-w-0">
      <legend className="mb-2 font-semibold">
        Quyền điểm danh · {selected.length}
      </legend>
      <div className="mb-4 flex flex-wrap gap-2">
        {permissionGroups.map((section) => (
          <button
            key={section.name}
            type="button"
            aria-pressed={group === section}
            className="rounded-lg border border-gray-200 px-3 py-2 text-sm aria-pressed:border-brand-500 aria-pressed:bg-brand-50 aria-pressed:text-brand-700 dark:border-gray-700"
            onClick={() => change(section)}
          >
            {section.name} · {section.items.filter(has).length}/
            {section.items.length}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {group.items.map(({ permission, scope, title, description }) => {
          const grant = { permission, scope } as PermissionGrant;
          const checked = has(grant);
          return (
            <label
              key={permission + scope}
              title={permission + ' · ' + scope}
              className="flex cursor-pointer items-start gap-3 rounded-xl border border-gray-200 p-4 has-checked:border-brand-500 dark:border-gray-700"
            >
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0 accent-brand-600"
                checked={checked}
                onChange={() =>
                  setSelected(
                    checked
                      ? selected.filter(
                          (s) =>
                            s.permission !== permission || s.scope !== scope,
                        )
                      : [...selected, grant],
                  )
                }
              />
              <span className="min-w-0">
                <strong className="block text-sm font-medium">{title}</strong>
                <span
                  title={description}
                  className="mt-1 block truncate text-sm text-gray-500 dark:text-gray-400"
                >
                  {description}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function AttendancePermissions() {
  const [rows, setRows] = useState<AttendanceAccess[]>([]);
  const [code, setCode] = useState('');
  const [selected, setSelected] = useState<PermissionGrant[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    lmsApi.attendancePermissions().then(
      (list) => {
        if (live) setRows(list);
      },
      () => {
        if (live) setError('Không tải được danh sách người dùng.');
      },
    );
    return () => {
      live = false;
    };
  }, []);
  const user = rows.find((r) => r.code === code);
  function choose(value: string) {
    setCode(value);
    setSelected(rows.find((r) => r.code === value)?.grants ?? []);
    setMessage('');
    setError('');
  }
  async function save() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const saved = await lmsApi.setAttendancePermissions(code, selected);
      setRows(rows.map((r) => (r.code === code ? { ...r, ...saved } : r)));
      setSelected(saved.grants);
      setMessage(
        'Đã đối chiếu ' +
          saved.grants.length +
          ' quyền cho ' +
          code +
          ' · Attendance #' +
          saved.userId,
      );
    } catch {
      setError(
        'Chưa xác nhận được quyền với hệ thống điểm danh. Hãy kiểm tra kết nối và thử lại.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="form-panel" disabled={busy}>
      <header>
        <div>
          <h2>Quyền điểm danh</h2>
          <span>
            Thay đổi chỉ áp dụng cho người được chọn. Vai trò và quyền đăng nhập
            LMS được giữ nguyên.
          </span>
        </div>
      </header>
      <label className="field field--full">
        Người dùng
        <select value={code} onChange={(e) => choose(e.target.value)}>
          <option value="">Chọn người dùng</option>
          {rows.map((r) => (
            <option key={r.code} value={r.code}>
              {r.code} · {r.fullname} ({r.grants.length} quyền)
            </option>
          ))}
        </select>
      </label>
      {user && (
        <>
          <GrantPicker
            selected={selected}
            setSelected={(g) => {
              setSelected(g);
              setMessage('');
              setError('');
            }}
          />
          <div className="field--full flex flex-wrap gap-3">
            <button
              type="button"
              className="button button--primary"
              onClick={save}
            >
              {busy ? 'Đang lưu…' : 'Lưu quyền'}
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => choose(code)}
            >
              Hoàn tác thay đổi
            </button>
          </div>
        </>
      )}
      {message && (
        <div role="status" className="field--full alert alert--success">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="field--full alert alert--error">
          {error}
        </div>
      )}
    </fieldset>
  );
}
