import type { ApiErrorCode } from './error_codes';

export type ApiErrorLocale = 'vi' | 'en';

const ERROR_MESSAGES: Record<string, Record<ApiErrorLocale, string>> = {
  AUTH_INVALID_CREDENTIALS: {
    vi: 'Tên đăng nhập hoặc mật khẩu không đúng. Vui lòng đăng nhập lại.',
    en: 'The username or password is incorrect. Please sign in again.',
  },
  AUTH_ACCOUNT_NOT_LINKED: {
    vi: 'Tài khoản chưa được liên kết với hồ sơ người dùng.',
    en: 'This account is not linked to a user profile.',
  },
  AUTH_GOOGLE_UNAVAILABLE: {
    vi: 'Đăng nhập bằng Google hiện không khả dụng. Vui lòng thử lại sau.',
    en: 'Google sign-in is temporarily unavailable. Please try again later.',
  },
  AUTH_ROLE_NOT_ALLOWED: {
    vi: 'Tài khoản không có quyền thực hiện thao tác này.',
    en: 'This account is not allowed to perform this action.',
  },
  AUTH_TOKEN_EXPIRED: {
    vi: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    en: 'Your session has expired. Please sign in again.',
  },
  AUTH_CSRF_TOKEN_INVALID: {
    vi: 'Yêu cầu đã hết hạn. Vui lòng tải lại trang và thử lại.',
    en: 'This request has expired. Reload the page and try again.',
  },
  AUTH_UNAUTHORIZED: {
    vi: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    en: 'Your session has expired. Please sign in again.',
  },
  AUTH_PASSWORD_RESET_INVALID_CODE: {
    vi: 'Mã xác nhận không hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại.',
    en: 'The verification code is invalid or expired. Please check it and try again.',
  },
  AUTH_PASSWORD_RESET_TOO_MANY_ATTEMPTS: {
    vi: 'Bạn đã nhập sai mã quá nhiều lần. Vui lòng yêu cầu mã mới.',
    en: 'There have been too many incorrect attempts. Please request a new code.',
  },
  AUTH_PASSWORD_RESET_RATE_LIMITED: {
    vi: 'Bạn vừa yêu cầu quá nhiều lần. Vui lòng chờ rồi thử lại.',
    en: 'Too many requests. Please wait before trying again.',
  },
  AUTH_PASSWORD_RESET_UNAVAILABLE: {
    vi: 'Chức năng đặt lại mật khẩu hiện không khả dụng. Vui lòng thử lại sau.',
    en: 'Password reset is temporarily unavailable. Please try again later.',
  },
  AUTH_PASSWORD_CHANGE_REQUIRED: {
    vi: 'Vui lòng đổi mật khẩu trước khi tiếp tục.',
    en: 'Please change your password before continuing.',
  },
  UNAUTHORIZED: {
    vi: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    en: 'Your session has expired. Please sign in again.',
  },
  FORBIDDEN: {
    vi: 'Bạn không có quyền thực hiện thao tác này.',
    en: 'You do not have permission to perform this action.',
  },
  NOT_FOUND: {
    vi: 'Không tìm thấy dữ liệu yêu cầu. Dữ liệu có thể đã được thay đổi hoặc xóa.',
    en: 'The requested information could not be found. It may have changed or been removed.',
  },
  VALIDATION_ERROR: {
    vi: 'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.',
    en: 'Some information is invalid. Please check and try again.',
  },
  CONFLICT: {
    vi: 'Dữ liệu đã thay đổi hoặc bị trùng. Vui lòng tải lại và thử lại.',
    en: 'The information has changed or conflicts with existing data. Refresh and try again.',
  },
  TOO_MANY_REQUESTS: {
    vi: 'Bạn đang thực hiện quá nhiều yêu cầu. Vui lòng chờ một chút rồi thử lại.',
    en: 'Too many requests. Please wait a moment and try again.',
  },
  INTERNAL_ERROR: {
    vi: 'Hệ thống đang gặp sự cố. Vui lòng thử lại sau.',
    en: 'The system encountered a problem. Please try again later.',
  },
  UNKNOWN_ERROR: {
    vi: 'Không thể hoàn tất yêu cầu. Vui lòng thử lại sau.',
    en: 'The request could not be completed. Please try again later.',
  },
};

const STATUS_MESSAGES: Record<number, Record<ApiErrorLocale, string>> = {
  0: {
    vi: 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
    en: 'Unable to connect to the server. Check your network connection and try again.',
  },
  400: {
    vi: 'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.',
    en: 'Some information is invalid. Please check and try again.',
  },
  401: {
    vi: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    en: 'Your session has expired. Please sign in again.',
  },
  403: {
    vi: 'Bạn không có quyền thực hiện thao tác này.',
    en: 'You do not have permission to perform this action.',
  },
  404: {
    vi: 'Không tìm thấy dữ liệu yêu cầu. Dữ liệu có thể đã được thay đổi hoặc xóa.',
    en: 'The requested information could not be found. It may have changed or been removed.',
  },
  408: {
    vi: 'Máy chủ phản hồi chậm. Vui lòng thử lại sau.',
    en: 'The server is taking too long to respond. Please try again later.',
  },
  409: {
    vi: 'Dữ liệu đã thay đổi hoặc bị trùng. Vui lòng tải lại và thử lại.',
    en: 'The information has changed or conflicts with existing data. Refresh and try again.',
  },
  422: {
    vi: 'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.',
    en: 'Some information is invalid. Please check and try again.',
  },
  429: {
    vi: 'Bạn đang thực hiện quá nhiều yêu cầu. Vui lòng chờ một chút rồi thử lại.',
    en: 'Too many requests. Please wait a moment and try again.',
  },
};

export const getUserFacingApiErrorMessage = (
  code: string | null,
  status: number,
  locale: ApiErrorLocale = 'vi',
  isLoginRequest = false,
): string => {
  if (
    code &&
    code !== 'UNAUTHORIZED' &&
    code !== 'AUTH_UNAUTHORIZED' &&
    ERROR_MESSAGES[code]
  ) {
    return ERROR_MESSAGES[code][locale];
  }

  if (isLoginRequest && status === 401) {
    return ERROR_MESSAGES.AUTH_INVALID_CREDENTIALS[locale];
  }

  if (code && ERROR_MESSAGES[code]) {
    return ERROR_MESSAGES[code][locale];
  }

  if (STATUS_MESSAGES[status]) {
    return STATUS_MESSAGES[status][locale];
  }

  if (status >= 500) {
    return locale === 'vi'
      ? 'Máy chủ hiện không khả dụng. Vui lòng thử lại sau.'
      : 'The server is temporarily unavailable. Please try again later.';
  }

  return ERROR_MESSAGES.UNKNOWN_ERROR[locale];
};

export class ApiError extends Error {
  public readonly technicalMessage: string;

  constructor(
    public readonly code: ApiErrorCode | null,
    technicalMessage: string,
    public readonly status: number,
    public readonly retryAfterMs?: number,
    locale: ApiErrorLocale = 'vi',
    isLoginRequest = false,
  ) {
    super(
      getUserFacingApiErrorMessage(code, status, locale, isLoginRequest),
    );
    this.name = 'ApiError';
    this.technicalMessage = technicalMessage;
  }
}
