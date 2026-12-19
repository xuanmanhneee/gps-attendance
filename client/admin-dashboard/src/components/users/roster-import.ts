import type {
  AdminUser,
  CreateAccountWithUserRequest,
} from '../../types/admin-user';
export function previewRoster(
  rows: string[][],
  users: AdminUser[],
  targets: { id: number; name: string }[],
  assigned?: Map<number, Set<number>>,
) {
  const directory = new Map(users.map((user) => [user.code, user]));
  const names = new Map(targets.map((item) => [item.id, item.name]));
  const seen = new Set<string>();
  return rows.map((cells, index) => {
    const [code = '', raw = '', fullname = '', username = '', , login = ''] =
      cells.map((value) => String(value).trim());
    const password = String(cells[4] ?? '');
    const user = directory.get(code),
      target = Number(raw);
    const key = assigned ? JSON.stringify([code, target]) : code;
    let error = '',
      account: CreateAccountWithUserRequest | undefined;
    if (!code) error = 'Thiếu mã';
    else if (seen.has(key)) error = 'Mã trùng trong tệp';
    else if (!names.has(target)) error = 'Ngoài quyền hoặc sai ID';
    else if (assigned) {
      if (!user) error = 'Mã chưa tồn tại';
      else if (assigned.get(target)?.has(user.id)) error = 'Đã gán tag';
    } else if (fullname || username || password || login) {
      if (user) error = 'Mã đã tồn tại';
      else if (
        !fullname ||
        !username ||
        username.length > 50 ||
        password.length < 6 ||
        password.length > 100 ||
        (login !== 'mobile.login' && login !== 'dashboard.login')
      )
        error = 'Kiểm tra họ tên, tài khoản, mật khẩu và quyền đăng nhập';
      else
        account = {
          code,
          unitId: target,
          fullname,
          username,
          password,
          login,
        };
    } else if (!user) error = 'Mã chưa tồn tại';
    else if (user.unitId === target) error = 'Đã thuộc đơn vị';
    seen.add(key);
    return {
      line: index + 2,
      code,
      target,
      userId: user?.id ?? 0,
      label: [user?.fullname ?? fullname, username, login, names.get(target)]
        .filter(Boolean)
        .join(' · '),
      error,
      ...(account ? { account } : {}),
    };
  });
}
