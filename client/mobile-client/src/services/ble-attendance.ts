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
  durationMs = 2500,
): Promise<BleEvidence> {
  const startedAt = Date.now();
  if (!BleAttendanceNative) return EMPTY_EVIDENCE(false, 0);

  const permissionsGranted = await requestBluetoothPermissions();
  if (!permissionsGranted) return EMPTY_EVIDENCE(false, 0);

  const state = await getBluetoothState();
  if (
    state !== 'PoweredOn' &&
    state !== 'Unknown'
  ) {
    return EMPTY_EVIDENCE(false, 0);
  }

  const results: NativeResult[] = await BleAttendanceNative.scanAsync(
    BLE_SERVICE_UUID,
    BLE_IOS_UUID_PREFIX_HEX,
    durationMs,
  );
  const expectedSessionShortId = sessionShortIdHex(sessionId);
  const candidates = results
    .map(parseAdvertisement)
    .filter(
      (candidate): candidate is ParsedAdvertisement =>
        candidate !== null &&
        candidate.sessionShortId === expectedSessionShortId,
    )
    .sort((left, right) => right.rssi - left.rssi);
  const best = candidates[0];
  const elapsedMs = Math.max(0, Date.now() - startedAt);
  if (!best) return EMPTY_EVIDENCE(true, elapsedMs);

  return {
    bluetoothEnabled: true,
    detected: true,
    sessionShortId: best.sessionShortId,
    floor: best.floor,
    rssi: best.rssi,
    rollingToken: best.rollingToken,
    scanDurationMs: elapsedMs,
    advertisementType: best.advertisementType,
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

function sessionShortIdHex(sessionId: number): string {
  return (sessionId >>> 0).toString(16).padStart(8, '0').slice(-8);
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
