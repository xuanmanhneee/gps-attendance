export const RiskPoints = {
  DEVICE_SHARED: 0,
  DUPLICATE_DEVICE: 30,
  MOCK_LOCATION: 40,
  DEVICE_INTEGRITY: 20,
  APP_SIGNATURE: 50,
  DEVICE_SIGNATURE: 50,
} as const;
export type RiskKind = keyof typeof RiskPoints;
export const riskLevel = (score: number) =>
  score >= 100
    ? 'critical'
    : score >= 70
      ? 'high'
      : score >= 40
        ? 'review'
        : score >= 20
          ? 'warning'
          : 'normal';
export type RiskStatus = 'OPEN' | 'CONFIRMED' | 'DISMISSED' | 'CLEARED';
export type RiskAction =
  'EXPLAIN' | 'REFER' | 'CONFIRM' | 'DISMISS' | 'CLEAR' | 'LOCK' | 'UNLOCK';
export interface RiskItem {
  id: number;
  userId: number;
  username: string;
  sessionId: number;
  title: string;
  kind: RiskKind;
  points: number;
  status: RiskStatus;
  createdAt: string;
  active: boolean;
  score: number | null;
  confirmedScore: number | null;
  device: string | null;
  deviceScore: number | null;
  auditId: string | null;
  sharedLogin?: { linkedUserId: number; loginUserId: number };
  explanation: string | null;
  referral: string | null;
  decision: string | null;
  locked: boolean;
}
export interface RiskPage {
  items: RiskItem[];
  hasMore: boolean;
}
