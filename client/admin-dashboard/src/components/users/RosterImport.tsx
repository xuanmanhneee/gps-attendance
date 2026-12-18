import { useAuth } from '../../hooks/useAuth';
import { useState } from 'react';
import { usersApi } from '../../api/users.api';
import { tagsApi } from '../../api/tags.api';
import { httpClient } from '../../api/http';
import { toast } from 'react-toastify';
import { useLocale } from '../../hooks/useLocale';
import { previewRoster } from './roster-import';

export function RosterImport({
  tags,
  units,
  reload,
}: {
  tags?: { id: number; name: string }[];
  units?: { id: number; name: string }[];
  reload?: () => Promise<void>;
}) {
  const { user } = useAuth();
  const vi = useLocale().locale === 'vi';
  const [rows, setRows] = useState<ReturnType<typeof previewRoster>>([]);
  const [busy, setBusy] = useState(false);
  const canAssign = user?.permissions.includes(
    tags ? 'tag.assign' : 'user.assignUnit',
  );
  if (!canAssign && (tags || !user?.createAccount)) return null;
  const header = tags
    ? ['code', 'tagId']
    : ['code', 'unitId', 'fullname', 'username', 'password', 'groupId'];
  async function preview(file: File) {
    setRows([]);
    setBusy(true);
    try {
      const x = await import('xlsx');
      const book = x.read(await file.arrayBuffer(), {
        type: 'array',
        raw: true,
        codepage: 65001,
      });
      const [fields, ...values] = x.utils.sheet_to_json<string[]>(
        book.Sheets[book.SheetNames[0]],
        { header: 1, defval: '', raw: false },
      );
      if (fields?.join() !== header.join()) throw Error();
      const users = await usersApi.getAll(true);
      const assigned = new Map<number, Set<number>>();
      if (tags)
        for (const tag of tags)
          if (values.some((row) => Number(row[1]) === tag.id))
            assigned.set(
              tag.id,
              new Set(await tagsApi.getAssignedUserIds(tag.id, true)),
            );
      setRows(
        previewRoster(
          values,
          users,
          tags ?? units ?? [],
          tags ? assigned : undefined,
        ),
      );
    } catch {
      toast.error(
        vi
          ? 'Không đọc được tệp hoặc danh mục. Kiểm tra mẫu.'
          : 'Check file format and permissions',
      );
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    setBusy(true);
    try {
      for (const row of rows) {
        if (row.error) continue;
        try {
          if (row.account ? !user?.createAccount : !canAssign) throw Error();
          if (row.account) await usersApi.createAccountWithUser(row.account);
          else if (tags) await tagsApi.assignUser(row.target, row.userId);
          else
            await httpClient.patch(
              '/v2/users/' + row.userId + '/unit/' + row.target,
            );
          row.error = 'OK';
        } catch {
          row.error = vi
            ? 'Không áp dụng được, kiểm tra quyền hoặc dữ liệu trùng'
            : 'Failed. Check permissions or duplicates';
        }
        delete row.account;
      }
      setRows([...rows]);
      await reload?.();
    } finally {
      setBusy(false);
    }
  }
  const count = rows.filter((row) => !row.error).length;
  return (
    <details className="mb-4 rounded-xl border border-line bg-surface p-4 text-sm">
      <summary className="cursor-pointer font-semibold">
        {vi ? 'Nhập Excel / CSV' : 'Import Excel / CSV'}
      </summary>
      <p className="my-2">
        {tags
          ? vi
            ? 'Gán tag theo mã người dùng'
            : 'Assign tags by user code'
          : vi
            ? 'Chỉ điền code và unitId để đổi đơn vị. Khi tạo tài khoản, điền đủ cột và bảo vệ tệp chứa mật khẩu.'
            : 'Use code and unitId only to move users. Fill all fields for new accounts. Protect files containing passwords.'}
      </p>
      <p>
        {(tags ?? units)
          ?.map((item) => item.id + ' · ' + item.name)
          .join(' / ')}
      </p>
      <a
        className="mr-4 underline"
        download="template.csv"
        href={
          'data:text/csv;charset=utf-8,' +
          encodeURIComponent('\uFEFF' + header.join(',') + '\r\n')
        }
      >
        {vi ? 'Tải mẫu' : 'Template'}
      </a>
      <input
        disabled={busy}
        type="file"
        accept=".xlsx,.csv"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void preview(file);
          event.target.value = '';
        }}
      />
      <div className="max-h-56 overflow-auto">
        {rows.map((row) => (
          <p key={row.line}>
            #{row.line} · {row.code} → {row.target} · {row.label} ·{' '}
            {row.error || '✓'}
          </p>
        ))}
      </div>
      {count > 0 && (
        <button
          className="my-2 rounded bg-accent-strong px-3 py-2 text-white"
          disabled={busy}
          onClick={apply}
        >
          {vi ? 'Xác nhận áp dụng' : 'Confirm changes'} ({count})
        </button>
      )}
    </details>
  );
}
