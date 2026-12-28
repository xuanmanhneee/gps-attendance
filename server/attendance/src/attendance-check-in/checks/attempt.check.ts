import { Inject, Injectable } from '@nestjs/common';
import type { AttendanceCheckInResult } from '@gps-attendance/shared';

import { ATTENDANCE_CHECK_IN_ATTEMPT_REPOSITORY } from '../attendance-check-in.token';
import {
  AttendanceAttemptInput,
  IAttendanceCheckInAttemptRepository,
} from '../repositories/attendance-check-in-attempt.repository';

@Injectable()
export class AttemptCheck {
  private readonly MAX_ATTEMPTS = 3;

  constructor(
    @Inject(ATTENDANCE_CHECK_IN_ATTEMPT_REPOSITORY)
    private readonly attemptRepository: IAttendanceCheckInAttemptRepository,
  ) {}

  async evaluate(
    input: AttendanceAttemptInput,
  ): Promise<{
    attemptId: string;
    isTooMany: boolean;
    replayResult?: AttendanceCheckInResult;
  }> {
    const attempt = await this.attemptRepository.createAttempt(input);

    return {
      attemptId: attempt.id,
      isTooMany: attempt.count > this.MAX_ATTEMPTS,
      replayResult: attempt.replayResult,
    };
  }
}
