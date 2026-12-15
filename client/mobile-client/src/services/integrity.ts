import type {
  AttendanceIntegrityInput,
  DeviceIntegrity,
} from '@gps-attendance/attendance-client';
import { signDevice } from './device-proof';

export async function getIntegrity(
  input: AttendanceIntegrityInput,
): Promise<DeviceIntegrity> {
  const { userId, nonce, device } = input;
  if (!nonce || !userId) throw new Error('Thiếu challenge chữ ký thiết bị');
  const proof = await signDevice(userId, nonce, device, input);
  const integrityToken =
    process.env.EXPO_PUBLIC_MOCK_INTEGRITY === 'true'
      ? `mock:valid:${nonce}`
      : null;
  return { ...proof, integrityToken };
}
