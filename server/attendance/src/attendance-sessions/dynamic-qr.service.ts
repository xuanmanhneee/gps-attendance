import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable, InternalServerErrorException } from '@nestjs/common';

const ROTATION_SECONDS = 15;
const JWT_HEADER = Buffer.from(
  JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
).toString('base64url');

interface DynamicQrClaims {
  sessionId: number;
  nonce: string;
  iat: number;
  exp: number;
}

@Injectable()
export class DynamicQrService {
  issue(sessionId: number, nowMs = Date.now()): {
    token: string;
    expiresAt: string;
  } {
    const nowSeconds = Math.floor(nowMs / 1000);
    const issuedAt =
      Math.floor(nowSeconds / ROTATION_SECONDS) * ROTATION_SECONDS;
    const expiresAt = issuedAt + ROTATION_SECONDS;
    const claims: DynamicQrClaims = {
      sessionId,
      nonce: this.nonce(sessionId, issuedAt),
      iat: issuedAt,
      exp: expiresAt,
    };
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const content = `${JWT_HEADER}.${payload}`;
    const signature = this.sign(content).toString('base64url');

    return {
      token: `${content}.${signature}`,
      expiresAt: new Date(expiresAt * 1000).toISOString(),
    };
  }

  verify(token: string, sessionId: number, nowMs = Date.now()): boolean {
    if (token.length > 2048) return false;
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== JWT_HEADER) return false;

    const content = `${parts[0]}.${parts[1]}`;
    const suppliedSignature = Buffer.from(parts[2], 'base64url');
    const expectedSignature = this.sign(content);
    if (
      suppliedSignature.length !== expectedSignature.length ||
      !timingSafeEqual(suppliedSignature, expectedSignature)
    ) {
      return false;
    }

    let claims: unknown;
    try {
      claims = JSON.parse(
        Buffer.from(parts[1], 'base64url').toString('utf8'),
      ) as unknown;
    } catch {
      return false;
    }
    if (
      typeof claims !== 'object' ||
      claims === null ||
      !('sessionId' in claims) ||
      !('nonce' in claims) ||
      !('iat' in claims) ||
      !('exp' in claims)
    ) {
      return false;
    }

    const qrClaims = claims as Record<string, unknown>;
    const nowSeconds = Math.floor(nowMs / 1000);
    const currentSlot =
      Math.floor(nowSeconds / ROTATION_SECONDS) * ROTATION_SECONDS;

    return (
      typeof qrClaims.sessionId === 'number' &&
      Number.isSafeInteger(qrClaims.sessionId) &&
      qrClaims.sessionId === sessionId &&
      typeof qrClaims.nonce === 'string' &&
      typeof qrClaims.iat === 'number' &&
      Number.isSafeInteger(qrClaims.iat) &&
      typeof qrClaims.exp === 'number' &&
      Number.isSafeInteger(qrClaims.exp) &&
      qrClaims.nonce === this.nonce(sessionId, qrClaims.iat) &&
      qrClaims.iat === currentSlot &&
      qrClaims.exp === qrClaims.iat + ROTATION_SECONDS &&
      qrClaims.exp > nowSeconds
    );
  }

  private nonce(sessionId: number, issuedAt: number): string {
    return createHmac('sha256', this.secret())
      .update(`attendance-qr-nonce:${sessionId}:${issuedAt}`)
      .digest('base64url')
      .slice(0, 22);
  }

  private sign(content: string): Buffer {
    return createHmac('sha256', this.secret()).update(content).digest();
  }

  private secret(): string {
    const secret = process.env.ATTENDANCE_QR_SECRET;
    if (!secret || Buffer.byteLength(secret) < 32) {
      throw new InternalServerErrorException(
        'ATTENDANCE_QR_SECRET must contain at least 32 bytes',
      );
    }
    return secret;
  }
}
