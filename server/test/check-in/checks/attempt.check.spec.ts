import { AttemptCheck } from '../../../src/check-in/checks/attempt.check';
import { ICheckInAttemptRepository } from '../../../src/check-in/repositories/check-in-attempt.repository';

describe('AttemptCheck', () => {
  it('allows attempts up to the third one in a two-minute window', async () => {
    const repository: ICheckInAttemptRepository = {
      tryRecordAttempt: jest.fn().mockResolvedValue(true),
    };
    const check = new AttemptCheck(repository);

    await expect(check.evaluate({ sessionId: 3, userId: 7 })).resolves.toEqual({
      isTooMany: false,
    });
    expect(repository.tryRecordAttempt).toHaveBeenCalledWith(3, 7, 3, 120);
  });

  it('rejects the fourth attempt in the active window', async () => {
    const repository: ICheckInAttemptRepository = {
      tryRecordAttempt: jest.fn().mockResolvedValue(false),
    };
    const check = new AttemptCheck(repository);

    await expect(check.evaluate({ sessionId: 3, userId: 7 })).resolves.toEqual({
      isTooMany: true,
    });
  });
});
