import { createIntegrationClient } from '@gps-attendance/sdk/server';

// Identity và unitCode do backend HRM đã xác thực, tách khỏi body HTTP.
export function hrm(config, employee) {
  const client = createIntegrationClient(config);
  return {
    report: (externalIds) =>
      client.analytics(
        {
          subject: employee.code,
          grants: [
            {
              permission: 'analytics.read',
              scope: 'unit',
              unitId: employee.unitCode,
            },
          ],
        },
        { externalIds, scope: 'finalized' },
      ),
    checkIn: (body) =>
      client.mobile(
        {
          subject: employee.code,
          grants: [{ permission: 'attendance.checkin', scope: 'own' }],
        },
        'POST',
        '/attendance/check-in',
        body,
      ),
  };
}
