import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

import { DEFAULT_REVIEW_RESOLUTION_WINDOW_MS } from '../../attendance-record/attendance-review.constants';
import type { AttendancePolicy } from './attendance-policy.types';
import type { PolicyRateLimit } from './policy-rate-limit.type';

export const DEFAULT_ATTENDANCE_POLICY: Readonly<AttendancePolicy> = {
  schemaVersion: 1,
  timeWindow: {
    timeZone: 'Asia/Bangkok',
    earlyCheckInPolicy: 'reject',
    lateCheckInPolicy: 'reject',
  },
  sessionLifecycle: {
    rosterInitializationLeadMinutes: 5,
    deviceClaimRetentionMinutes: 60,
  },
  attemptLimit: {
    maxAttemptsPerWindow: 3,
    windowSeconds: 120,
  },
  locationValidation: {
    maxSampleAgeSeconds: 120,
    maxFutureClockSkewSeconds: 30,
    rejectMockLocation: true,
    includeReportedAccuracyInRadiusCheck: true,
  },
  confidenceScoring: {
    weights: {
      deviceIntegrity: 35,
      nonMockLocation: 25,
      withinAllowedRadius: 40,
    },
    validMinimumScore: 80,
    reviewMinimumScore: 60,
    temporaryIntegrityCoefficients: {
      tokenPresent: 0.7,
      tokenMissing: 0.5,
    },
  },
  reviewResolution: {
    windowMs: DEFAULT_REVIEW_RESOLUTION_WINDOW_MS,
  },
  rateLimits: {
    global: { limit: 120, ttlSeconds: 60 },
    authenticated: {
      account: { limit: 5, ttlSeconds: 60 },
      device: { limit: 5, ttlSeconds: 60 },
    },
    unauthenticated: {
      ip: { limit: 60, ttlSeconds: 60 },
      device: { limit: 30, ttlSeconds: 60 },
    },
  },
};

@Injectable()
export class PolicyLoaderService {
  readonly policy: Readonly<AttendancePolicy>;

  constructor(configService: ConfigService) {
    const policyPath = configService
      .get<string>('ATTENDANCE_POLICY_PATH')
      ?.trim();
    this.policy = policyPath
      ? this.loadFromFile(policyPath)
      : DEFAULT_ATTENDANCE_POLICY;
  }

  private loadFromFile(configuredPath: string): AttendancePolicy {
    const path = isAbsolute(configuredPath)
      ? configuredPath
      : resolve(process.cwd(), configuredPath);

    let source: string;
    try {
      source = readFileSync(path, 'utf8');
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      throw new Error(
        `Unable to read attendance policy at "${path}": ${reason}`,
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(stripJsonComments(source));
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'invalid JSON';
      throw new Error(
        `Invalid attendance policy JSONC at "${path}": ${reason}`,
      );
    }

    return validateAttendancePolicy(parsed);
  }
}

function stripJsonComments(source: string): string {
  let output = '';
  let inString = false;
  let escaped = false;

  for (let index = 0; index < source.length; index += 1) {
    const current = source[index];
    const next = source[index + 1];

    if (inString) {
      output += current;
      if (escaped) {
        escaped = false;
      } else if (current === '\\') {
        escaped = true;
      } else if (current === '"') {
        inString = false;
      }
      continue;
    }

    if (current === '"') {
      inString = true;
      output += current;
      continue;
    }

    if (current === '/' && next === '/') {
      index += 2;
      while (index < source.length && source[index] !== '\n') index += 1;
      output += '\n';
      continue;
    }

    if (current === '/' && next === '*') {
      const end = source.indexOf('*/', index + 2);
      if (end < 0) throw new Error('Unterminated block comment');
      output += source.slice(index, end + 2).replace(/[^\r\n]/g, ' ');
      index = end + 1;
      continue;
    }

    output += current;
  }

  return removeTrailingCommas(output);
}

function removeTrailingCommas(source: string): string {
  let output = '';
  let inString = false;
  let escaped = false;

  for (let index = 0; index < source.length; index += 1) {
    const current = source[index];
    if (inString) {
      output += current;
      if (escaped) {
        escaped = false;
      } else if (current === '\\') {
        escaped = true;
      } else if (current === '"') {
        inString = false;
      }
      continue;
    }

    if (current === '"') {
      inString = true;
      output += current;
      continue;
    }

    if (current === ',') {
      let next = index + 1;
      while (/\s/.test(source[next] ?? '')) next += 1;
      if (source[next] === '}' || source[next] === ']') continue;
    }
    output += current;
  }

  return output;
}

function validateAttendancePolicy(value: unknown): AttendancePolicy {
  const root = objectAt(value, 'policy', [
    'schemaVersion',
    'timeWindow',
    'sessionLifecycle',
    'attemptLimit',
    'locationValidation',
    'confidenceScoring',
    'reviewResolution',
    'rateLimits',
  ]);
  if (root.schemaVersion !== 1) {
    throw new Error('Invalid attendance policy: schemaVersion must be 1');
  }

  const timeWindow = objectAt(root.timeWindow, 'timeWindow', [
    'timeZone',
    'earlyCheckInPolicy',
    'lateCheckInPolicy',
  ]);
  const sessionLifecycle = objectAt(root.sessionLifecycle, 'sessionLifecycle', [
    'rosterInitializationLeadMinutes',
    'deviceClaimRetentionMinutes',
  ]);
  const attemptLimit = objectAt(root.attemptLimit, 'attemptLimit', [
    'maxAttemptsPerWindow',
    'windowSeconds',
  ]);
  const locationValidation = objectAt(
    root.locationValidation,
    'locationValidation',
    [
      'maxSampleAgeSeconds',
      'maxFutureClockSkewSeconds',
      'rejectMockLocation',
      'includeReportedAccuracyInRadiusCheck',
    ],
  );
  const confidenceScoring = objectAt(
    root.confidenceScoring,
    'confidenceScoring',
    [
      'weights',
      'validMinimumScore',
      'reviewMinimumScore',
      'temporaryIntegrityCoefficients',
    ],
  );
  const weights = objectAt(
    confidenceScoring.weights,
    'confidenceScoring.weights',
    ['deviceIntegrity', 'nonMockLocation', 'withinAllowedRadius'],
  );
  const coefficients = objectAt(
    confidenceScoring.temporaryIntegrityCoefficients,
    'confidenceScoring.temporaryIntegrityCoefficients',
    ['tokenPresent', 'tokenMissing'],
  );
  const reviewResolution = objectAt(root.reviewResolution, 'reviewResolution', [
    'windowMs',
  ]);
  const rateLimits = objectAt(root.rateLimits, 'rateLimits', [
    'global',
    'authenticated',
    'unauthenticated',
  ]);
  const authenticated = objectAt(
    rateLimits.authenticated,
    'rateLimits.authenticated',
    ['account', 'device'],
  );
  const unauthenticated = objectAt(
    rateLimits.unauthenticated,
    'rateLimits.unauthenticated',
    ['ip', 'device'],
  );

  const timezone = stringAt(timeWindow.timeZone, 'timeWindow.timeZone');
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
  } catch {
    throw new Error(
      'Invalid attendance policy: "timeWindow.timeZone" must be an IANA timezone',
    );
  }

  const earlyCheckInPolicy = enumAt(
    timeWindow.earlyCheckInPolicy,
    'timeWindow.earlyCheckInPolicy',
    ['reject', 'from_start_of_day'],
  );
  const lateCheckInPolicy = enumAt(
    timeWindow.lateCheckInPolicy,
    'timeWindow.lateCheckInPolicy',
    ['reject', 'until_end_of_day'],
  );
  const result: AttendancePolicy = {
    schemaVersion: 1,
    timeWindow: { timeZone: timezone, earlyCheckInPolicy, lateCheckInPolicy },
    sessionLifecycle: {
      rosterInitializationLeadMinutes: integerAt(
        sessionLifecycle.rosterInitializationLeadMinutes,
        'sessionLifecycle.rosterInitializationLeadMinutes',
        0,
      ),
      deviceClaimRetentionMinutes: integerAt(
        sessionLifecycle.deviceClaimRetentionMinutes,
        'sessionLifecycle.deviceClaimRetentionMinutes',
        0,
      ),
    },
    attemptLimit: {
      maxAttemptsPerWindow: integerAt(
        attemptLimit.maxAttemptsPerWindow,
        'attemptLimit.maxAttemptsPerWindow',
        1,
      ),
      windowSeconds: integerAt(
        attemptLimit.windowSeconds,
        'attemptLimit.windowSeconds',
        1,
      ),
    },
    locationValidation: {
      maxSampleAgeSeconds: integerAt(
        locationValidation.maxSampleAgeSeconds,
        'locationValidation.maxSampleAgeSeconds',
        1,
      ),
      maxFutureClockSkewSeconds: integerAt(
        locationValidation.maxFutureClockSkewSeconds,
        'locationValidation.maxFutureClockSkewSeconds',
        0,
      ),
      rejectMockLocation: booleanAt(
        locationValidation.rejectMockLocation,
        'locationValidation.rejectMockLocation',
      ),
      includeReportedAccuracyInRadiusCheck: booleanAt(
        locationValidation.includeReportedAccuracyInRadiusCheck,
        'locationValidation.includeReportedAccuracyInRadiusCheck',
      ),
    },
    confidenceScoring: {
      weights: {
        deviceIntegrity: integerAt(
          weights.deviceIntegrity,
          'confidenceScoring.weights.deviceIntegrity',
          0,
          100,
        ),
        nonMockLocation: integerAt(
          weights.nonMockLocation,
          'confidenceScoring.weights.nonMockLocation',
          0,
          100,
        ),
        withinAllowedRadius: integerAt(
          weights.withinAllowedRadius,
          'confidenceScoring.weights.withinAllowedRadius',
          0,
          100,
        ),
      },
      validMinimumScore: integerAt(
        confidenceScoring.validMinimumScore,
        'confidenceScoring.validMinimumScore',
        0,
        100,
      ),
      reviewMinimumScore: integerAt(
        confidenceScoring.reviewMinimumScore,
        'confidenceScoring.reviewMinimumScore',
        0,
        100,
      ),
      temporaryIntegrityCoefficients: {
        tokenPresent: numberAt(
          coefficients.tokenPresent,
          'confidenceScoring.temporaryIntegrityCoefficients.tokenPresent',
          0,
          1,
        ),
        tokenMissing: numberAt(
          coefficients.tokenMissing,
          'confidenceScoring.temporaryIntegrityCoefficients.tokenMissing',
          0,
          1,
        ),
      },
    },
    reviewResolution: {
      windowMs: integerAt(
        reviewResolution.windowMs,
        'reviewResolution.windowMs',
        1,
      ),
    },
    rateLimits: {
      global: rateLimitAt(rateLimits.global, 'rateLimits.global'),
      authenticated: {
        account: rateLimitAt(
          authenticated.account,
          'rateLimits.authenticated.account',
        ),
        device: rateLimitAt(
          authenticated.device,
          'rateLimits.authenticated.device',
        ),
      },
      unauthenticated: {
        ip: rateLimitAt(unauthenticated.ip, 'rateLimits.unauthenticated.ip'),
        device: rateLimitAt(
          unauthenticated.device,
          'rateLimits.unauthenticated.device',
        ),
      },
    },
  };

  const weightTotal =
    result.confidenceScoring.weights.deviceIntegrity +
    result.confidenceScoring.weights.nonMockLocation +
    result.confidenceScoring.weights.withinAllowedRadius;
  if (weightTotal !== 100) {
    throw new Error(
      `Invalid attendance policy: confidence scoring weights total ${weightTotal}, expected 100`,
    );
  }
  if (
    result.confidenceScoring.reviewMinimumScore >=
    result.confidenceScoring.validMinimumScore
  ) {
    throw new Error(
      'Invalid attendance policy: reviewMinimumScore must be less than validMinimumScore',
    );
  }

  return result;
}

function objectAt(
  value: unknown,
  path: string,
  expectedKeys: string[],
): Record<string, unknown> {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new Error(`Invalid attendance policy: "${path}" must be an object`);
  }
  const object = value as Record<string, unknown>;
  const actualKeys = Object.keys(object);
  const unknownKey = actualKeys.find((key) => !expectedKeys.includes(key));
  const missingKey = expectedKeys.find((key) => !(key in object));
  if (unknownKey) {
    throw new Error(
      `Invalid attendance policy: unknown key "${path}.${unknownKey}"`,
    );
  }
  if (missingKey) {
    throw new Error(
      `Invalid attendance policy: missing key "${path}.${missingKey}"`,
    );
  }
  return object;
}

function integerAt(
  value: unknown,
  path: string,
  minimum: number,
  maximum = Number.MAX_SAFE_INTEGER,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new Error(
      `Invalid attendance policy: "${path}" must be an integer from ${minimum} to ${maximum}`,
    );
  }
  return value;
}

function numberAt(
  value: unknown,
  path: string,
  minimum: number,
  maximum: number,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new Error(
      `Invalid attendance policy: "${path}" must be a number from ${minimum} to ${maximum}`,
    );
  }
  return value;
}

function booleanAt(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`Invalid attendance policy: "${path}" must be a boolean`);
  }
  return value;
}

function stringAt(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(
      `Invalid attendance policy: "${path}" must be a non-empty string`,
    );
  }
  return value;
}

function enumAt<T extends string>(
  value: unknown,
  path: string,
  allowed: readonly T[],
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new Error(
      `Invalid attendance policy: "${path}" must be one of ${allowed.join(', ')}`,
    );
  }
  return value as T;
}

function rateLimitAt(value: unknown, path: string): PolicyRateLimit {
  const rateLimit = objectAt(value, path, ['limit', 'ttlSeconds']);
  return {
    limit: integerAt(rateLimit.limit, `${path}.limit`, 1),
    ttlSeconds: integerAt(rateLimit.ttlSeconds, `${path}.ttlSeconds`, 1),
  };
}
