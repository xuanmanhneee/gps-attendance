import { requireOptionalNativeModule } from 'expo';
import {
  deviceProofMessage,
  type Device,
  type DeviceChallenge,
  type DeviceRegistrationResponse,
  type MyDevice,
  type DeviceRequest,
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

export async function getPublicKey() {
  if (!key) throw new DeviceKeyUnavailable();
  try {
    return await key.publicKey();
  } catch {
    throw new DeviceKeyUnavailable();
  }
}

export async function signDevice(
  userId: number,
  nonce: string,
  device: Device,
  checkIn?: { sessionId: number; location: Location },
  currentKey?: string,
): Promise<DeviceSignature> {
  if (!key) throw new DeviceKeyUnavailable();
  try {
    const publicKey = currentKey ?? (await key.publicKey());
    const signature = await key.sign(
      deviceProofMessage(userId, nonce, device, publicKey, checkIn),
    );
    return { publicKey, signature, nonce };
  } catch {
    throw new DeviceKeyUnavailable();
  }
}

async function registrationProof() {
  if (!key) throw new DeviceKeyUnavailable();
  const device = await buildDeviceInfo();
  const { userId, nonce } = await httpClient.post<DeviceChallenge>(
    '/v0/devices/challenge',
  );
  const proof = await signDevice(userId, nonce, device);
  return { device, integrity: { ...proof, integrityToken: null } };
}

export async function registerDevice() {
  const { device, integrity } = await registrationProof();
  const registered = await httpClient.post<DeviceRegistrationResponse>(
    '/v0/devices/register',
    {
      device,
      integrity,
    },
  );
  return { ...device, ...registered };
}

const requestPath = '/v0/devices/requests';
export function myRequests() {
  return httpClient.get<DeviceRequest[]>(requestPath);
}
export async function requestDevice(reason: string, previousId?: number) {
  return httpClient.post(requestPath, {
    ...(await registrationProof()),
    reason,
    previousId,
  });
}
export function cancelRequest(id: number) {
  return httpClient.post(requestPath + '/' + id + '/cancel');
}

export function getMyDevices() {
  return httpClient.get<MyDevice[]>('/v0/devices/me');
}
