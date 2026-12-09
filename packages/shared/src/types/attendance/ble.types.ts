export const BLE_SERVICE_UUID = '7a4e0001-8c2b-4d9a-9f1e-2312718d0101';
export const BLE_IOS_UUID_PREFIX_HEX = '7a4e00018c2b';

export interface BleBeaconToken {
  serviceUuid: string;
  sessionShortId: string;
  floor: number;
  rollingToken: string;
  iosServiceUuid: string;
  expiresInSeconds: number;
}
