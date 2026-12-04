import { ConfigService } from '@nestjs/config';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  DEFAULT_ATTENDANCE_POLICY,
  PolicyLoaderService,
} from './policy-loader.service';

describe('PolicyLoaderService', () => {
  let temporaryDirectory: string;

  beforeEach(() => {
    temporaryDirectory = mkdtempSync(join(tmpdir(), 'attendance-policy-'));
  });

  afterEach(() => {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  it('uses the safe defaults when ATTENDANCE_POLICY_PATH is not configured', () => {
    const service = new PolicyLoaderService(configService(undefined));

    expect(service.policy).toBe(DEFAULT_ATTENDANCE_POLICY);
    expect(service.policy.reviewResolution.windowMs).toBe(24 * 60 * 60 * 1000);
  });

  it('loads the checked-in JSONC example including comments and trailing commas', () => {
    const examplePath = resolve(
      __dirname,
      '../../../config/attendance-policy.example.jsonc',
    );
    const source = readFileSync(examplePath, 'utf8').replace(
      '"windowMs": 86400000',
      '"windowMs": 86400000, // accepted JSONC trailing comma',
    );
    const policyPath = writePolicy(source);
    const service = new PolicyLoaderService(configService(policyPath));

    expect(service.policy.confidenceScoring.weights).toEqual({
      deviceIntegrity: 35,
      nonMockLocation: 25,
      withinAllowedRadius: 40,
    });
    expect(service.policy.rateLimits.global).toEqual({
      limit: 120,
      ttlSeconds: 60,
    });
  });

  it('fails fast when the confidence weights do not total 100', () => {
    const examplePath = resolve(
      __dirname,
      '../../../config/attendance-policy.example.jsonc',
    );
    const source = readFileSync(examplePath, 'utf8').replace(
      '"deviceIntegrity": 35',
      '"deviceIntegrity": 36',
    );
    const policyPath = writePolicy(source);

    expect(() => new PolicyLoaderService(configService(policyPath))).toThrow(
      'weights total 101, expected 100',
    );
  });

  it('fails fast when a policy contains an unknown field', () => {
    const examplePath = resolve(
      __dirname,
      '../../../config/attendance-policy.example.jsonc',
    );
    const source = readFileSync(examplePath, 'utf8').replace(
      '"schemaVersion": 1,',
      '"schemaVersion": 1,\n  "unexpected": true,',
    );

    expect(
      () => new PolicyLoaderService(configService(writePolicy(source))),
    ).toThrow('unknown key "policy.unexpected"');
  });

  function writePolicy(source: string): string {
    const path = join(temporaryDirectory, 'policy.jsonc');
    writeFileSync(path, source, 'utf8');
    return path;
  }
});

function configService(policyPath: string | undefined): ConfigService {
  return {
    get: jest.fn().mockReturnValue(policyPath),
  } as unknown as ConfigService;
}
