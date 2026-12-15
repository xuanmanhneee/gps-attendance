import type { Device, Location } from '../../types/attendance';

// Chuỗi UTF-8 có thứ tự cố định, tách biệt đăng ký và điểm danh.
export function deviceProofMessage(
  userId: number,
  nonce: string,
  device: Device,
  publicKey: string,
  checkIn?: { sessionId: number; location: Location },
): string {
  const fields = [
    userId,
    nonce,
    publicKey,
    device.deviceId,
    device.platform,
    device.model,
  ];
  if (!checkIn) return JSON.stringify(['gps-register-v1', ...fields]);
  const { latitude, longitude, accuracy, timestamp, isMockLocation } =
    checkIn.location;
  return JSON.stringify([
    'gps-check-in-v1',
    ...fields,
    checkIn.sessionId,
    latitude,
    longitude,
    accuracy,
    Math.round(timestamp),
    isMockLocation,
  ]);
}
