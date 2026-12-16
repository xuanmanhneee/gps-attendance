import { DynamicBleBeaconService } from './dynamic-ble-beacon.service';
import type { AttendanceSession } from './attendance-session.model';

describe('DynamicBleBeaconService', () => {
  const previousSecret = process.env.ATTENDANCE_QR_SECRET;
  const service = new DynamicBleBeaconService();
  const session: AttendanceSession = {
    id: 42,
    title: 'BLE test',
    latitude: 0,
    longitude: 0,
    radius: 50,
    room: { id: 1, code: 'A302', name: 'Room A302', floor: '3' },
    bleVerificationMode: 'REQUIRED',
    bleRssiThreshold: -75,
    openAt: new Date('2026-01-01T00:00:00.000Z'),
    closeAt: new Date('2026-01-01T01:00:00.000Z'),
    status: 'open',
    createdBy: 1,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  beforeAll(() => {
    process.env.ATTENDANCE_QR_SECRET =
      'ble-test-secret-0123456789-0123456789';
  });

  afterAll(() => {
    if (previousSecret === undefined) {
      delete process.env.ATTENDANCE_QR_SECRET;
    } else {
      process.env.ATTENDANCE_QR_SECRET = previousSecret;
    }
  });

  it('issues a valid Android service payload and an iOS rotating UUID', () => {
    const token = service.issueToken(
      session,
      new Date('2026-01-01T00:00:01.000Z'),
    );

    expect(token.serviceUuid).toBe(
      '7a4e0001-8c2b-4d9a-9f1e-2312718d0101',
    );
    expect(token.sessionShortId).toBe('0000002a');
    expect(token.iosServiceUuid.replace(/-/g, '')).toMatch(
      /^7a4e00018c2b0000002a03[0-9a-f]{10}$/i,
    );
    expect(token.rollingToken).toMatch(/^[0-9a-f]{10}$/i);
  });

  it('accepts current and immediately previous rolling windows only', () => {
    const issuedAt = new Date('2026-01-01T00:00:30.000Z');
    const current = service.issueToken(session, issuedAt);
    const previous = service.issueToken(
      session,
      new Date(issuedAt.getTime() - 30_000),
    );
    const evidence = (rollingToken: string) => ({
      bluetoothEnabled: true,
      detected: true,
      sessionShortId: current.sessionShortId,
      floor: 3,
      rollingToken,
      rssi: -70,
    });

    expect(service.assess(session, evidence(current.rollingToken), issuedAt).passed)
      .toBe(true);
    expect(service.assess(session, evidence(previous.rollingToken), issuedAt).passed)
      .toBe(true);

    const expired = service.issueToken(
      session,
      new Date(issuedAt.getTime() - 60_000),
    );
    expect(service.assess(session, evidence(expired.rollingToken), issuedAt).passed)
      .toBe(false);
  });

  it('uses the threshold and floor as gates and exposes review reasons', () => {
    const token = service.issueToken(
      session,
      new Date('2026-01-01T00:00:05.000Z'),
    );
    const evidence = {
      bluetoothEnabled: true,
      detected: true,
      sessionShortId: token.sessionShortId,
      floor: 2,
      rollingToken: token.rollingToken,
      rssi: -81,
    };

    expect(
      service.assess(
        session,
        evidence,
        new Date('2026-01-01T00:00:05.000Z'),
      ),
    ).toMatchObject({
      passed: false,
      reason: 'BLE_WRONG_FLOOR',
      rollingTokenValid: true,
    });
  });

  it('reports the floor of a stronger beacon from a different session', () => {
    const assessment = service.assess(
      session,
      {
        bluetoothEnabled: true,
        detected: true,
        sessionShortId: '0000002b',
        floor: 2,
        rollingToken: '0000000000',
        rssi: -65,
      },
      new Date('2026-01-01T00:00:05.000Z'),
    );

    expect(assessment).toMatchObject({
      passed: false,
      status: 'INVALID',
      reason: 'BLE_WRONG_FLOOR',
      sessionShortIdValid: false,
      rollingTokenValid: false,
      detectedFloor: 2,
      expectedFloor: 3,
    });
  });
});
