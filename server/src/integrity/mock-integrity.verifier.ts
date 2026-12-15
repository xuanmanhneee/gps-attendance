import { Injectable } from '@nestjs/common';

import type {
  IntegrityVerdict,
  IntegrityVerifier,
  IntegrityVerifyInput,
} from './integrity-verifier';

/**
 * Verifier giả để chạy và test toàn bộ luồng (challenge → bằng chứng → verdict)
 * trước khi có Play Integrity / App Attest. CHỈ dùng dev/test: ai biết định dạng
 * token đều tự tạo được token hợp lệ, nên IntegrityModule từ chối khởi động
 * với INTEGRITY_MODE=mock ở production.
 *
 * Định dạng token: `mock:<valid|invalid>:<nonce>`.
 * - thiếu token / sai định dạng  → unavailable (giả lập thiết bị không hỗ trợ)
 * - `mock:invalid:*`             → invalid     (giả lập app bị sửa)
 * - `mock:valid:<nonce khác>`    → invalid     (giả lập replay / sai challenge)
 * - `mock:valid:<đúng nonce>`    → valid
 */
@Injectable()
export class MockIntegrityVerifier implements IntegrityVerifier {
  readonly requiresChallenge = true;

  verify(input: IntegrityVerifyInput): Promise<IntegrityVerdict> {
    const match = /^mock:(valid|invalid):(.+)$/.exec(input.token ?? '');
    if (!match) return Promise.resolve('unavailable');
    const [, verdict, nonce] = match;
    if (verdict === 'invalid' || nonce !== input.nonce) {
      return Promise.resolve('invalid');
    }
    return Promise.resolve('valid');
  }
}
