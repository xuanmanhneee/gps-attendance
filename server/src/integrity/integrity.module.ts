import { Module } from '@nestjs/common';

import { INTEGRITY_VERIFIER } from './integrity-verifier';
import { MockIntegrityVerifier } from './mock-integrity.verifier';
import { OffIntegrityVerifier } from './off-integrity.verifier';
import { PlayIntegrityVerifier } from './play-integrity.verifier';

/**
 * INTEGRITY_MODE:
 * - `off` (mặc định): không xác minh.
 * - `mock`: verifier giả, chỉ dev/test (bị từ chối ở production).
 * - `play`: Play Integrity thật, cần PLAY_INTEGRITY_PACKAGE_NAME và credential
 *   Google (GOOGLE_APPLICATION_CREDENTIALS).
 * Một giá trị không nhận ra làm server từ chối khởi động thay vì lặng lẽ tắt
 * xác minh.
 */
export function createIntegrityVerifier() {
  const mode = process.env.INTEGRITY_MODE || 'off';
  if (mode === 'off') return new OffIntegrityVerifier();
  if (mode === 'play') {
    const packageName = process.env.PLAY_INTEGRITY_PACKAGE_NAME?.trim();
    if (!packageName) {
      throw new Error('INTEGRITY_MODE=play cần PLAY_INTEGRITY_PACKAGE_NAME');
    }
    return new PlayIntegrityVerifier(packageName);
  }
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
