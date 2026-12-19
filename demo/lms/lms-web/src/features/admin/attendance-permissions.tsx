import { ApiError } from '../../api/http-client';
import { useEffect, useState } from 'react';
import { permissionGroups } from '../../../../src/integration/attendance-labels.ts';
import { editable, type PermissionGrant } from '../../../../src/integration/attendance-grants.ts';
import { lmsApi, type AttendanceAccess } from '../../api/lms-api';

export function GrantPicker({
  selected,
  setSelected,
}: {
  selected: PermissionGrant[];
  setSelected: (next: PermissionGrant[]) => void;
}) {
  const [templates, setTemplates] = useState<{ name: string; grants: PermissionGrant[] }[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    lmsApi.attendanceTemplates().then(setTemplates, () => setFailed(true));
  }, []);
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
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span>Áp dụng mẫu</span>
        {templates.map(({ name, grants }) => (
          <button
            key={name}
            type="button"
            className="button button--secondary"
            onClick={() => setSelected([...grants])}
          >
            {name} ({grants.length})
          </button>
        ))}
        {failed && <span role="alert">Không tải được mẫu. Bạn vẫn có thể chọn từng quyền.</span>}
      </div>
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
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    lmsApi.attendancePermissions().then(
      (list) => {
        if (live) {
          setRows(list);
          setLoading(false);
        }
      },
      () => {
        if (live) {
          setLoading(false);
          setError('Không tải được quyền từ Attendance. Hãy kiểm tra kết nối rồi mở lại mục này.');
        }
      },
    );
    return () => {
      live = false;
    };
  }, []);
  const user = rows.find((r) => r.code === code);
  function choose(value: string) {
    setCode(value);
    setSelected(rows.find((r) => r.code === value)?.grants.filter(editable) ?? []);
    setMessage('');
    setError('');
  }
  async function save() {
    if (!user) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const saved = await lmsApi.setAttendancePermissions(
        code,
        selected,
        user.grants,
      );
      setRows(rows.map((r) => (r.code === code ? { ...r, ...saved } : r)));
      setSelected(saved.grants.filter(editable));
      setMessage(
        'Đã đối chiếu ' +
          saved.grants.length +
          ' quyền cho ' +
          code +
          ' · Attendance #' +
          saved.userId,
      );
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 409) {
        const list = await lmsApi.attendancePermissions().catch(() => null);
        const latest = list?.find((row) => row.code === code);
        if (list && latest) {
          setRows(list);
          setSelected(latest.grants.filter(editable));
          setError('Quyền đã thay đổi ở nơi khác. Đã tải lại quyền mới nhất. Hãy kiểm tra trước khi sửa tiếp.');
          return;
        }
      }
      setError(
        'Chưa xác nhận được quyền với hệ thống điểm danh. Mở lại mục này để kiểm tra quyền đã lưu trước khi thử lại.',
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
          <option value="">{loading ? 'Đang tải quyền từ Attendance…' : 'Chọn người dùng'}</option>
          {rows.map((r) => (
            <option key={r.code} value={r.code}>
              {r.code} · {r.fullname} ({r.userId ? r.grants.length + ' quyền' : 'Chưa đồng bộ'})
            </option>
          ))}
        </select>
      </label>
      {user && (
        <>
          {user.grants.some((g) => !editable(g)) && (
            <p className="field--full">
              Quyền do Attendance quản lý riêng, được giữ nguyên khi lưu{' '}
              {user.grants.filter((g) => !editable(g)).map((g) => g.permission + '/' + g.scope).join(', ')}
            </p>
          )}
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
