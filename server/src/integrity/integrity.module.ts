import { Module } from '@nestjs/common';

import { INTEGRITY_VERIFIER } from './integrity-verifier';
import { MockIntegrityVerifier } from './mock-integrity.verifier';
import { OffIntegrityVerifier } from './off-integrity.verifier';
import { PlayIntegrityVerifier } from './play-integrity.verifier';

/**
 * INTEGRITY_MODE:
 * - `off` (mặc định): không xác minh.
 * - `mock`: verifier giả, chỉ dev/test (bị từ chối ở production).
 * - `play`: xác minh Android qua Google Play Integrity.
 */
export function createIntegrityVerifier() {
  const mode = process.env.INTEGRITY_MODE || 'off';
  if (mode === 'off') return new OffIntegrityVerifier();
  if (mode === 'play') return new PlayIntegrityVerifier();
  if (mode === 'mock') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'INTEGRITY_MODE=mock không được dùng ở production: token giả tự tạo được',
      );
    }
    return new MockIntegrityVerifier();
  }
  throw new Error(`INTEGRITY_MODE không hợp lệ: "${mode}" (off | mock | play)`);
}

@Module({
  providers: [
    { provide: INTEGRITY_VERIFIER, useFactory: createIntegrityVerifier },
  ],
  exports: [INTEGRITY_VERIFIER],
})
export class IntegrityModule {}
