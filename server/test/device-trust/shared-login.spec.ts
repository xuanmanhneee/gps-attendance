import { DeviceRegistrationController } from '../../src/device-trust/device-registration.controller';
import { generateKeyPairSync, sign } from 'node:crypto';
import { deviceProofMessage } from '@gps-attendance/shared';

it('đăng nhập phụ có chữ ký không gắn cờ, không cấp quyền của chủ máy', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const pk = publicKey
    .export({ format: 'der', type: 'spki' })
    .toString('base64');
  const device = {
    deviceId: 'borrowed',
    model: 'test',
    platform: 'android' as const,
  };
  const nonce = 'x'.repeat(32);
  const signature = sign(
    'sha256',
    Buffer.from(deviceProofMessage(2, nonce, device, pk)),
    privateKey,
  ).toString('base64');
  const service = {
    register: jest
      .fn()
      .mockResolvedValue({
        id: null,
        trustStatus: 'UNVERIFIED',
        ownedByOther: true,
        approved: false,
      }),
  };
  const controller = new DeviceRegistrationController(
    service as never,
    { consume: async () => true } as never,
  );
  const result = await controller.register({ userId: 2 } as never, {
    device,
    integrity: { publicKey: pk, signature, nonce, integrityToken: null },
  });
  expect(result).toMatchObject({
    id: null,
    ownedByOther: true,
    trustStatus: 'UNVERIFIED',
  });
  expect(result).not.toHaveProperty('sharedWarning');
});
