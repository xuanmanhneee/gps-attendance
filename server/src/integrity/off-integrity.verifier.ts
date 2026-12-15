import { Injectable } from '@nestjs/common';

import type { IntegrityVerdict, IntegrityVerifier } from './integrity-verifier';

/** Mặc định: không xác minh. Hành vi giống trước khi có integrity. */
@Injectable()
export class OffIntegrityVerifier implements IntegrityVerifier {
  readonly requiresChallenge = false;

  verify(): Promise<IntegrityVerdict> {
    return Promise.resolve('skipped');
  }
}
