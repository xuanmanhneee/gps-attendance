export const PermissionErrorCode = {
  INVALID_DELEGATION: 'PERMISSION_INVALID_DELEGATION',
  UNAUTHENTICATED: 'PERMISSION_UNAUTHENTICATED',
  FORBIDDEN: 'PERMISSION_FORBIDDEN',
  NOT_FOUND: 'PERMISSION_NOT_FOUND',
} as const;

export type PermissionErrorCode =
  (typeof PermissionErrorCode)[keyof typeof PermissionErrorCode];
