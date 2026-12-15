export const RiskErrorCode = { INVALID_CHANGE: 'RISK_INVALID_CHANGE' } as const;
export type RiskErrorCode = (typeof RiskErrorCode)[keyof typeof RiskErrorCode];
