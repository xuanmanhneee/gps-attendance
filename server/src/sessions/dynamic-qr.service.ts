import { createHmac, timingSafeEqual } from 'node:crypto';
import { InternalServerErrorException } from '@nestjs/common';

const lifetime = 30_000;

function sign(sessionId: number, issued: number) {
  const key = process.env.ATTENDANCE_QR_SECRET;
  if (!key || Buffer.byteLength(key) < 32 || key === process.env.JWT_SECRET)
    throw new InternalServerErrorException(
      'Chưa cấu hình khóa QR riêng hợp lệ',
    );
  return createHmac('sha256', key)
    .update(`attendance:${sessionId}:${issued}`)
    .digest('base64url');
}

export function issueQr(sessionId: number, now = Date.now()) {
  return {
    token: `${now}.${sign(sessionId, now)}`,
    expiresAt: new Date(now + lifetime).toISOString(),
  };
}

export function verifyQr(token: string, sessionId: number, now = Date.now()) {
  const match = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return false;
  const issued = Number(match[1]);
  return (
    issued <= now &&
    now - issued < lifetime &&
    timingSafeEqual(Buffer.from(match[2]), Buffer.from(sign(sessionId, issued)))
  );
}
