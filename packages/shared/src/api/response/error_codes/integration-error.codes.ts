export const IntegrationErrorCode = {
 EXTERNAL_ID_CONFLICT: 'INTEGRATION_EXTERNAL_ID_CONFLICT',
 REPORT_CHANGED:'INTEGRATION_REPORT_CHANGED',
} as const;
export type IntegrationErrorCode = (typeof IntegrationErrorCode)[keyof typeof IntegrationErrorCode];
