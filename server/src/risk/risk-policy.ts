import type { RiskKind } from '@gps-attendance/shared';
import type { RequestActivity } from '../audit-log/request-activity';

export function riskKinds(ctx: RequestActivity): RiskKind[] {
  if (!ctx.member || !ctx.result) return [];
  const reasons = ctx.reasons ?? [];
  const kinds: RiskKind[] = [];
  if (reasons.includes('DUPLICATE_DEVICE')) kinds.push('DUPLICATE_DEVICE');

  if (reasons.includes('MOCK_LOCATION')) kinds.push('MOCK_LOCATION');
  if (reasons.includes('INVALID_DEVICE_PROOF') && ctx.badSignature)
    kinds.push('DEVICE_SIGNATURE');
  if (reasons.includes('INTEGRITY_FAILED')) {
    if (ctx.badCertificate) kinds.push('APP_SIGNATURE');
    if (ctx.badDevice) kinds.push('DEVICE_INTEGRITY');
  }
  return kinds;
}
export const riskCutoff = () => new Date(Date.now() - 30 * 86400000);
export const activeRisk = () => ({
  createdAt: { gt: riskCutoff() },
  status: { in: ['OPEN', 'CONFIRMED'] },
});
