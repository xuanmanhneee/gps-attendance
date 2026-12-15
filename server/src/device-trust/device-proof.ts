import { createHash, createPublicKey, verify } from 'node:crypto';
import {
  deviceProofMessage,
  type Device,
  type DeviceIntegrity,
  type Location,
} from '@gps-attendance/shared';
import type { VerifiedKey } from './device-trust.repository';
import { track } from '../audit-log/request-activity';

export function verifyDeviceProof(
  userId: number,
  device: Device,
  { nonce, publicKey, signature }: DeviceIntegrity,
  checkIn?: { sessionId: number; location: Location },
): VerifiedKey | null {
  if (!publicKey || !signature || !nonce) return null;
  try {
    const der = Buffer.from(publicKey, 'base64');
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
    // Chỉ nhận SPKI chuẩn với điểm P-256 không nén để mỗi khóa có một fingerprint.
    if (
      der.length !== 91 ||
      der[26] !== 4 ||
      key.asymmetricKeyType !== 'ec' ||
      key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' ||
      key.export({ format: 'der', type: 'spki' }).toString('base64') !==
        publicKey
    )
      return null;
    const bytes = Buffer.from(signature, 'base64');
    if (bytes.toString('base64') !== signature || !bytes.length) return null;
    if (
      !verify(
        'sha256',
        Buffer.from(
          deviceProofMessage(userId, nonce, device, publicKey, checkIn),
        ),
        key,
        bytes,
      )
    ) {
      if (checkIn) track({ badSignature: true });
      return null;
    }
    return {
      publicKey,
      fingerprint: createHash('sha256').update(der).digest('hex'),
    };
  } catch {
    return null;
  }
}
