import { validateSync } from 'class-validator';
import { CreateAccountWithUserDto } from '../../../src/account/dto/create-account-with-user.dto';
it.each(['groupId', 'role', 'permissions', 'grants'])(
  'không nhận %s khi tạo tài khoản',
  (key) => {
    const dto = Object.assign(new CreateAccountWithUserDto(), {
      code: 'A',
      groupId: 'participant',
      fullname: 'A',
      unitId: 1,
      username: 'demo',
      password: 'secret',
      [key]: 'admin',
    });
    expect(
      validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }).map(
        (e) => e.property,
      ),
    ).toEqual([key]);
  },
);
