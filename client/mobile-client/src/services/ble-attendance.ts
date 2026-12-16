import { PermissionsAndroid, Platform } from 'react-native';
import {
  BLE_IOS_UUID_PREFIX_HEX,
  BLE_SERVICE_UUID,
  type BleEvidence,
  type BleBeaconToken,
} from '@gps-attendance/shared';
import { BleAttendanceNative } from '../../modules/ble-attendance/src';

export type BluetoothState =
  | 'PoweredOn'
  | 'PoweredOff'
  | 'Unauthorized'
  | 'Unsupported'
  | 'NativeModuleUnavailable'
  | 'Unknown';

export type BleScanStatus =
  | 'idle'
  | 'scanning'
  | 'detected'
  | 'wrong_floor'
  | 'session_mismatch'
  | 'weak_signal'
  | 'powered_off'
  | 'permission_denied'
  | 'beacon_not_found'
  | 'unavailable'
  | 'unsupported'
  | 'scan_failed'
  | 'disabled';

export interface BleScanResult {
  status: BleScanStatus;
  evidence: BleEvidence;
}

export const BLE_SCAN_DURATION_MS = 4000;

type NativeResult = {
  serviceUuid: string;
  serviceDataHex?: string;
  rssi: number;
};

interface ParsedAdvertisement {
  sessionShortId: string;
  floor: number;
  rollingToken: string;
  advertisementType: 'ANDROID_SERVICE_DATA' | 'IOS_ROTATING_UUID';
  rssi: number;
}

const EMPTY_EVIDENCE = (
  bluetoothEnabled: boolean,
  scanDurationMs: number,
): BleEvidence => ({
  bluetoothEnabled,
  detected: false,
  scanDurationMs,
  advertisementType:
    Platform.OS === 'ios' ? 'IOS_ROTATING_UUID' : 'ANDROID_SERVICE_DATA',
});

export async function requestBluetoothPermissions(
  requireAdvertising = false,
): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return Platform.OS === 'ios' && BleAttendanceNative !== null;
  }
  if (!BleAttendanceNative) return false;

  const permissions =
    Number(Platform.Version) >= 31
      ? [
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
          ...(requireAdvertising
            ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE]
            : []),
        ]
      : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const result = await PermissionsAndroid.requestMultiple(permissions);
  return permissions.every(
    (permission) => result[permission] === PermissionsAndroid.RESULTS.GRANTED,
  );
}

export async function getBluetoothState(): Promise<BluetoothState> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return 'Unsupported';
  if (!BleAttendanceNative) return 'NativeModuleUnavailable';
  if (
    Platform.OS === 'android' &&
    !(await hasRequiredAndroidPermissions())
  ) {
    return 'Unauthorized';
  }
  const state = await BleAttendanceNative.getBluetoothStateAsync();
  if (
    state === 'PoweredOn' ||
    state === 'PoweredOff' ||
    state === 'Unauthorized' ||
    state === 'Unsupported' ||
    state === 'NativeModuleUnavailable'
  ) {
    return state;
  }
  return 'Unknown';
}

export function subscribeBluetoothState(
  listener: (state: BluetoothState) => void,
): { remove(): void } | null {
  return (
    BleAttendanceNative?.addListener?.('onBluetoothStateChanged', (event) => {
      const state = event.state;
      listener(
        state === 'PoweredOn' ||
          state === 'PoweredOff' ||
          state === 'Unauthorized' ||
          state === 'Unsupported'
          ? state
          : 'Unknown',
      );
    }) ?? null
  );
}

export async function scanAttendanceBeacon(
  sessionId: number,
  durationMs = BLE_SCAN_DURATION_MS,
  rssiThreshold = -75,
  expectedFloor?: number,
): Promise<BleScanResult> {
  if (!BleAttendanceNative) {
    return {
      status: 'unavailable',
      evidence: EMPTY_EVIDENCE(false, 0),
    };
  }

  const permissionsGranted = await requestBluetoothPermissions();
  if (!permissionsGranted) {
    return {
      status: 'permission_denied',
      evidence: EMPTY_EVIDENCE(false, 0),
    };
  }

  const state = await getBluetoothState();
  if (state === 'PoweredOff') {
    return {
      status: 'powered_off',
      evidence: EMPTY_EVIDENCE(false, 0),
    };
  }
  if (state === 'Unauthorized') {
    return {
      status: 'permission_denied',
      evidence: EMPTY_EVIDENCE(false, 0),
    };
  }
  if (state === 'Unsupported') {
    return {
      status: 'unsupported',
      evidence: EMPTY_EVIDENCE(false, 0),
    };
  }
  if (state === 'NativeModuleUnavailable') {
    return {
      status: 'unavailable',
      evidence: EMPTY_EVIDENCE(false, 0),
    };
  }

  const scanStartedAt = Date.now();
  let results: NativeResult[];
  try {
    results = await BleAttendanceNative.scanAsync(
      BLE_SERVICE_UUID,
      BLE_IOS_UUID_PREFIX_HEX,
      durationMs,
    );
  } catch (error) {
    const code = getNativeErrorCode(error);
    const status =
      code === 'BLE_POWERED_OFF'
        ? 'powered_off'
        : code === 'BLE_PERMISSION_DENIED'
          ? 'permission_denied'
          : code === 'BLE_UNSUPPORTED' || code === 'BLE_SCAN_UNSUPPORTED'
            ? 'unsupported'
            : code === 'BLE_SCAN_FAILED'
              ? 'scan_failed'
              : null;
    if (!status) throw error;
    return {
      status,
      evidence: EMPTY_EVIDENCE(
        status !== 'powered_off',
        Date.now() - scanStartedAt,
      ),
    };
  }

  const expectedSessionShortId = toBleSessionShortId(sessionId);
  const candidates = results
    .map(parseAdvertisement)
    .filter(
      (candidate): candidate is ParsedAdvertisement => candidate !== null,
    )
    .sort((left, right) => right.rssi - left.rssi);
  const best = candidates[0];
  const elapsedMs = Math.max(0, Date.now() - scanStartedAt);
  if (!best) {
    return {
      status: 'beacon_not_found',
      evidence: EMPTY_EVIDENCE(true, elapsedMs),
    };
  }

  const status =
    expectedFloor !== undefined && best.floor !== expectedFloor
      ? 'wrong_floor'
      : best.sessionShortId !== expectedSessionShortId
        ? 'session_mismatch'
        : best.rssi < rssiThreshold
          ? 'weak_signal'
          : 'detected';
  return {
    status,
    evidence: {
      bluetoothEnabled: true,
      detected: true,
      sessionShortId: best.sessionShortId,
      floor: best.floor,
      rssi: best.rssi,
      rollingToken: best.rollingToken,
      scanDurationMs: elapsedMs,
      advertisementType: best.advertisementType,
    },
  };
}

export async function startAttendanceBeacon(
  token: BleBeaconToken,
): Promise<void> {
  if (!BleAttendanceNative) {
    throw new Error('BLE requires an installed native development build.');
  }
  if (!(await requestBluetoothPermissions(true))) {
    throw new Error('Bluetooth permission was not granted.');
  }
  const serviceDataHex = [
    token.sessionShortId,
    (token.floor & 0xff).toString(16).padStart(2, '0'),
    token.rollingToken,
  ].join('');
  await BleAttendanceNative.startAdvertisingAsync(
    token.serviceUuid,
    serviceDataHex,
    token.iosServiceUuid,
  );
}

export async function stopAttendanceBeacon(): Promise<void> {
  await BleAttendanceNative?.stopAdvertisingAsync();
}

function parseAdvertisement(
  result: NativeResult,
): ParsedAdvertisement | null {
  if (Platform.OS === 'android') {
    const data = result.serviceDataHex?.toLowerCase();
    if (!data || !/^[0-9a-f]{20}$/.test(data)) return null;
    return {
      sessionShortId: data.slice(0, 8),
      floor: parseSignedFloor(data.slice(8, 10)),
      rollingToken: data.slice(10),
      advertisementType: 'ANDROID_SERVICE_DATA',
      rssi: result.rssi,
    };
  }

  if (Platform.OS === 'ios') {
    const uuid = result.serviceUuid.replace(/-/g, '').toLowerCase();
    if (
      uuid.length !== 32 ||
      !uuid.startsWith(BLE_IOS_UUID_PREFIX_HEX.toLowerCase())
    ) {
      return null;
    }
    const payload = uuid.slice(BLE_IOS_UUID_PREFIX_HEX.length);
    return {
      sessionShortId: payload.slice(0, 8),
      floor: parseSignedFloor(payload.slice(8, 10)),
      rollingToken: payload.slice(10),
      advertisementType: 'IOS_ROTATING_UUID',
      rssi: result.rssi,
    };
  }

  return null;
}

function parseSignedFloor(hex: string): number {
  const value = Number.parseInt(hex, 16);
  return value > 127 ? value - 256 : value;
}

export function toBleSessionShortId(sessionId: number): string {
  return (sessionId >>> 0).toString(16).padStart(8, '0').slice(-8);
}

function getNativeErrorCode(error: unknown): string | null {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    return error.code;
  }
  return null;
}

async function hasRequiredAndroidPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const permissions =
    Number(Platform.Version) >= 31
      ? [
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        ]
      : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const granted = await Promise.all(
    permissions.map((permission) => PermissionsAndroid.check(permission)),
  );
  return granted.every(Boolean);
}
