import { Inject, Injectable } from '@nestjs/common';

import { CHECK_IN_ATTEMPT_REPOSITORY } from '../check-in.token';
import { ICheckInAttemptRepository } from '../repositories/check-in-attempt.repository';

@Injectable()
export class AttemptCheck {
  private readonly MAX_ATTEMPTS_PER_WINDOW = 3;
  private readonly ATTEMPT_WINDOW_SECONDS = 2 * 60;

  constructor(
    @Inject(CHECK_IN_ATTEMPT_REPOSITORY)
    private readonly attemptRepository: ICheckInAttemptRepository,
  ) {}

  async evaluate(input: {
    sessionId: number;
    userId: number;
  }): Promise<{ isTooMany: boolean }> {
    const accepted = await this.attemptRepository.tryRecordAttempt(
      input.sessionId,
      input.userId,
      this.MAX_ATTEMPTS_PER_WINDOW,
      this.ATTEMPT_WINDOW_SECONDS,
    );

    return {
      isTooMany: !accepted,
    };
  }
}
