export const AccountErrorCode = {
  USERNAME_ALREADY_EXISTS: 'ACCOUNT_USERNAME_ALREADY_EXISTS',
} as const;

export type AccountErrorCode =
  (typeof AccountErrorCode)[keyof typeof AccountErrorCode];
