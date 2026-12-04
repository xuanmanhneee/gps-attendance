import type { PolicyRateLimit } from './policy-rate-limit.type';

export interface AttendancePolicy {
  schemaVersion: 1;
  timeWindow: {
    timeZone: string;
    earlyCheckInPolicy: 'reject' | 'from_start_of_day';
    lateCheckInPolicy: 'reject' | 'until_end_of_day';
  };
  sessionLifecycle: {
    rosterInitializationLeadMinutes: number;
    deviceClaimRetentionMinutes: number;
  };
  attemptLimit: {
    maxAttemptsPerWindow: number;
    windowSeconds: number;
  };
  locationValidation: {
    maxSampleAgeSeconds: number;
    maxFutureClockSkewSeconds: number;
    rejectMockLocation: boolean;
    includeReportedAccuracyInRadiusCheck: boolean;
  };
  confidenceScoring: {
    weights: {
      deviceIntegrity: number;
      nonMockLocation: number;
      withinAllowedRadius: number;
    };
    validMinimumScore: number;
    reviewMinimumScore: number;
    temporaryIntegrityCoefficients: {
      tokenPresent: number;
      tokenMissing: number;
    };
  };
  reviewResolution: {
    windowMs: number;
  };
  rateLimits: {
    global: PolicyRateLimit;
    authenticated: {
      account: PolicyRateLimit;
      device: PolicyRateLimit;
    };
    unauthenticated: {
      ip: PolicyRateLimit;
      device: PolicyRateLimit;
    };
  };
}
