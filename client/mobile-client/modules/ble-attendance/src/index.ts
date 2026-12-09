import { requireOptionalNativeModule } from 'expo-modules-core';

export interface BleAdvertisement {
  serviceUuid: string;
  serviceDataHex?: string;
  rssi: number;
}

export interface BleAttendanceNativeModule {
  getBluetoothStateAsync(): Promise<string>;
  startAdvertisingAsync(
    serviceUuid: string,
    serviceDataHex: string,
    iosServiceUuid: string,
  ): Promise<void>;
  stopAdvertisingAsync(): Promise<void>;
  scanAsync(
    serviceUuid: string,
    iosPrefixHex: string,
    durationMs: number,
  ): Promise<BleAdvertisement[]>;
  addListener?(
    eventName: 'onBluetoothStateChanged',
    listener: (event: { state: string }) => void,
  ): { remove(): void };
}

export const BleAttendanceNative =
  requireOptionalNativeModule<BleAttendanceNativeModule>('BleAttendance');
