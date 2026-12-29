export interface AuthGuardUser {
  mustChangePassword?: boolean;
}

/**
 * Quy tắc điều hướng bắt buộc đổi mật khẩu cho cả tài khoản import MSSV và reset mật khẩu.
 * Trả về đường dẫn cần chuyển hướng, hoặc `null` nếu được phép hiển thị trang hiện tại.
 */
export function resolveProtectedRouteRedirect(
  user: AuthGuardUser | null,
  allowMustChangePassword = false,
): string | null {
  if (!user) return '/login';
  if (user.mustChangePassword && !allowMustChangePassword) {
    return '/change-password';
  }
  if (!user.mustChangePassword && allowMustChangePassword) {
    return '/dashboard';
  }
  return null;
}
