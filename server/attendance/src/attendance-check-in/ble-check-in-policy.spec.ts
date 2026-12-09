import { resolveBleCheckInPolicy } from './ble-check-in-policy';
import type { BleAssessment } from '../attendance-sessions/dynamic-ble-beacon.service';

const assessment = (
  mode: BleAssessment['mode'],
  passed: boolean,
): BleAssessment => ({
  mode,
  passed,
  status: passed ? 'PASS' : 'NOT_DETECTED',
  expectedFloor: 3,
  detectedFloor: passed ? 3 : null,
  rssi: passed ? -70 : null,
  rssiThreshold: -80,
  sessionShortIdValid: passed,
  rollingTokenValid: passed,
  scanDurationMs: passed ? 2500 : null,
});

describe('resolveBleCheckInPolicy', () => {
  it('keeps GPS success when BLE is optional and absent', () => {
    expect(
      resolveBleCheckInPolicy({
        gpsStatus: 'VALID',
        gpsReasons: [],
        ble: assessment('OPTIONAL', false),
        bleEvidenceDetected: false,
        qrTokenVerified: false,
        locationAccuracy: 10,
      }).status,
    ).toBe('VALID');
  });

  it('requires a valid QR fallback when BLE is mandatory', () => {
    const input = {
      gpsStatus: 'VALID' as const,
      gpsReasons: [],
      ble: assessment('REQUIRED', false),
      bleEvidenceDetected: false,
      qrTokenVerified: false,
      locationAccuracy: 10,
    };
    expect(resolveBleCheckInPolicy(input).status).toBe('REVIEW');
    expect(
      resolveBleCheckInPolicy({ ...input, qrTokenVerified: true }).status,
    ).toBe('VALID');
  });

  it('allows verified BLE to resolve a borderline GPS result', () => {
    expect(
      resolveBleCheckInPolicy({
        gpsStatus: 'REVIEW',
        gpsReasons: ['UNCERTAIN_BOUNDARY'],
        ble: assessment('OPTIONAL', true),
        bleEvidenceDetected: true,
        qrTokenVerified: false,
        locationAccuracy: 10,
      }).status,
    ).toBe('VALID');
  });

  it('keeps an out-of-range check-in in review even with BLE and QR', () => {
    const result = resolveBleCheckInPolicy({
      gpsStatus: 'REJECTED',
      gpsReasons: ['OUT_OF_RANGE'],
      ble: assessment('OPTIONAL', true),
      bleEvidenceDetected: true,
      qrTokenVerified: true,
      locationAccuracy: 10,
    });
    expect(result.status).toBe('REVIEW');
    expect(result.indoorQrOverride).toBe(false);
  });

  it('does not let BLE override mock-location rejection', () => {
    expect(
      resolveBleCheckInPolicy({
        gpsStatus: 'REJECTED',
        gpsReasons: ['MOCK_LOCATION'],
        ble: assessment('REQUIRED', true),
        bleEvidenceDetected: true,
        qrTokenVerified: true,
        locationAccuracy: 10,
      }).status,
    ).toBe('REJECTED');
  });
});
