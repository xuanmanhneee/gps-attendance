export const APP_ROLES = ['api', 'worker', 'all'] as const;

export type AppRole = (typeof APP_ROLES)[number];

export function getAppRole(value = process.env.APP_ROLE): AppRole {
  const role = value ?? 'all';
  if (!APP_ROLES.includes(role as AppRole)) {
    throw new Error(`APP_ROLE must be one of: ${APP_ROLES.join(', ')}`);
  }
  return role as AppRole;
}

export function shouldRunBackgroundWorkers(role = getAppRole()): boolean {
  return role !== 'api';
}
