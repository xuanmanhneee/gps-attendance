import {
  createIntegrationClient,
  type Delegation,
  type SessionInput,
} from '@gps-attendance/sdk/server';
export function classroom(
  config: Parameters<typeof createIntegrationClient>[0],
  session: { code: string; teacher: boolean; assigned: string[] },
) {
  const api = createIntegrationClient(config);
  const actor: Delegation = {
    subject: session.code,
    grants: session.teacher
      ? ([
          'session.create',
          'session.read',
          'record.read',
          'session.cancel',
        ].map((permission) => ({
          permission,
          scope: 'own',
        })) as Delegation['grants'])
      : session.assigned.map((sessionId) => ({
          permission: 'session.read',
          scope: 'assigned',
          sessionId,
        })),
  };
  return {
    create: (input: SessionInput) => api.createSession(actor, input),
    records: (id: string) => api.records(actor, id),
    read: (id: string) => api.session(actor, id),
    cancel: (id: string) => api.cancel(actor, id),
  };
}
