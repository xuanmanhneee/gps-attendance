import { requireOptionalNativeModule } from 'expo';
import {
  deviceProofMessage,
  type Device,
  type DeviceChallenge,
  type DeviceRegistrationResponse,
  type MyDevice,
  type DeviceSignature,
  type Location,
} from '@gps-attendance/shared';
import { httpClient } from '../api/http';
import { buildDeviceInfo } from './device-info';

const key = requireOptionalNativeModule<{
  publicKey(): Promise<string>;
  sign(message: string): Promise<string>;
}>('AttendanceKey');

export class DeviceKeyUnavailable extends Error {}

export async function signDevice(
  userId: number,
  nonce: string,
  device: Device,
  checkIn?: { sessionId: number; location: Location },
): Promise<DeviceSignature> {
  if (!key) throw new DeviceKeyUnavailable();
  try {
    const publicKey = await key.publicKey();
    const signature = await key.sign(
      deviceProofMessage(userId, nonce, device, publicKey, checkIn),
    );
    return { publicKey, signature, nonce };
  } catch {
    throw new DeviceKeyUnavailable();
  }
}

export async function registerDevice() {
  if (!key) throw new DeviceKeyUnavailable();
  const device = await buildDeviceInfo();
  const { userId, nonce } = await httpClient.post<DeviceChallenge>(
    '/v0/devices/challenge',
  );
  const proof = await signDevice(userId, nonce, device);
  const registered = await httpClient.post<DeviceRegistrationResponse>(
    '/v0/devices/register',
    {
      device,
      integrity: { ...proof, integrityToken: null },
    },
  );
  return { ...device, ...registered };
}

export function getMyDevices() {
  return httpClient.get<MyDevice[]>('/v0/devices/me');
}
