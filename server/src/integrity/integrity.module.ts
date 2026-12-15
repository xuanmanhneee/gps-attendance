import { Module } from '@nestjs/common';

import { INTEGRITY_VERIFIER } from './integrity-verifier';
import { MockIntegrityVerifier } from './mock-integrity.verifier';
import { OffIntegrityVerifier } from './off-integrity.verifier';

/**
 * INTEGRITY_MODE:
 * - `off` (mặc định): không xác minh.
 * - `mock`: verifier giả, chỉ dev/test (bị từ chối ở production).
 * Chế độ `play` (Play Integrity thật) sẽ thêm ở đây khi có credential; một giá
 * trị không nhận ra làm server từ chối khởi động thay vì lặng lẽ tắt xác minh.
 */
export function createIntegrityVerifier() {
  const mode = process.env.INTEGRITY_MODE || 'off';
  if (mode === 'off') return new OffIntegrityVerifier();
  if (mode === 'mock') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'INTEGRITY_MODE=mock không được dùng ở production: token giả tự tạo được',
      );
    }
    return new MockIntegrityVerifier();
  }
  throw new Error(`INTEGRITY_MODE không hợp lệ: "${mode}" (off | mock)`);
}

@Module({
  providers: [
    { provide: INTEGRITY_VERIFIER, useFactory: createIntegrityVerifier },
  ],
  exports: [INTEGRITY_VERIFIER],
})
export class IntegrityModule {}
