import { AsyncLocalStorage } from 'node:async_hooks';
import type { ActivityItem } from '@gps-attendance/shared';
import type { IntegrityVerdict } from '../integrity/integrity-verifier';

export interface RequestActivity {
  operation?: string;
  sourceId?: number;
  subject?: string;
  connectionId?: string;
  resource?: string;
  userId?: number;
  sessionId?: number;
  member?: boolean;
  badSignature?: boolean;
  badCertificate?: boolean;
  badDevice?: boolean;
  recorded?: boolean;
  result?: 'VALID' | 'ACTION_REQUIRED' | 'REVIEW' | 'REJECTED';
  reasons?: readonly string[];
  device?: string;
  shared?: boolean;
  integrity?: IntegrityVerdict;
  play?: ActivityItem['play'];
  code?: string;
  stack?: string[];
}

export const activity = new AsyncLocalStorage<RequestActivity>();

export function track(values: RequestActivity) {
  const current = activity.getStore();
  if (current) Object.assign(current, values);
}
