import { validate } from 'class-validator';
import { UpdateAccountStatusDto } from './update-account-status.dto';

describe('UpdateAccountStatusDto', () => {
  it('requires a non-blank note when locking or disabling an account', async () => {
    const dto = Object.assign(new UpdateAccountStatusDto(), {
      status: 'locked',
      note: '   ',
    });

    await expect(validate(dto)).resolves.not.toHaveLength(0);
  });

  it('allows activating an account without a note', async () => {
    const dto = Object.assign(new UpdateAccountStatusDto(), {
      status: 'active',
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('accepts a reason for disabling an account', async () => {
    const dto = Object.assign(new UpdateAccountStatusDto(), {
      status: 'disabled',
      note: 'Tài khoản không còn thuộc đơn vị',
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
  });
});
