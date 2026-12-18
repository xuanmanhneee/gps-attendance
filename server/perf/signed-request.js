import http from 'k6/http';
import { b64decode, b64encode } from 'k6/encoding';

function integer(bytes) {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start++;
  const value = Array.from(bytes.slice(start));
  if (value[0] >= 128) value.unshift(0);
  return [2, value.length, ...value];
}

// WebCrypto trả r || s. Mobile và server dùng DER.
function asDer(raw) {
  const bytes = new Uint8Array(raw);
  if (bytes.length !== 64) return raw;
  const parts = [...integer(bytes.slice(0, 32)), ...integer(bytes.slice(32))];
  return new Uint8Array([48, parts.length, ...parts]).buffer;
}

export async function signedRequest(
  fixture,
  user,
  key = user,
  register = false,
) {
  const path = register ? 'devices' : 'attendance';
  const headers = {
    Authorization: `Bearer ${user.token}`,
    'Content-Type': 'application/json',
  };
  const sessionId = fixture.sessionId;
  const response = http.post(
    `${__ENV.API_URL}/v2/${path}/challenge`,
    JSON.stringify(register ? {} : { sessionId }),
    { headers },
  );
  if (response.status !== 201) throw new Error('Device challenge failed');
  const { userId, nonce } = response.json().data;
  const device = {
    deviceId: key.deviceId,
    platform: 'android',
    model: 'Performance test device',
  };
  const location = {
    latitude: fixture.latitude,
    longitude: fixture.longitude,
    accuracy: 10,
    timestamp: Date.now(),
    isMockLocation: false,
  };
  const { publicKey } = key;
  const fields = [
    userId,
    nonce,
    publicKey,
    device.deviceId,
    device.platform,
    device.model,
  ];
  const message = JSON.stringify(
    register
      ? ['gps-register-v1', ...fields]
      : [
          'gps-check-in-v1',
          ...fields,
          sessionId,
          location.latitude,
          location.longitude,
          10,
          location.timestamp,
          false,
        ],
  );
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    b64decode(key.privateKey),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const raw = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new Uint8Array(Array.from(message, (c) => c.charCodeAt(0))).buffer,
  );
  const integrity = {
    publicKey,
    signature: b64encode(asDer(raw)),
    nonce,
    integrityToken: null,
  };
  const body = register
    ? { device, integrity }
    : { device, integrity, sessionId, location };
  return [
    'POST',
    `${__ENV.API_URL}/v2/${path}/${register ? 'register' : 'check-in'}`,
    JSON.stringify(body),
    { headers, tags: { endpoint: register ? 'register' : 'check-in' } },
  ];
}
