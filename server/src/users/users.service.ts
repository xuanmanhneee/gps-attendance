import { authorize, unitScope, has, hidden } from '../permissions/policy';
import { UnitService } from '#units/units.service';
import { UnitErrorCode } from '@gps-attendance/shared';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';

import type { User } from './user.model';
import type { IUserRepository } from './user.repository';
import { USER_REPOSITORY } from './user.repository.token';

@Injectable()
export class UsersService {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: IUserRepository,
    private readonly units: UnitService,
  ) {}

  async assignUnit(id: number, unitId: number) {
    authorize('user.assignUnit');
    if (!(await this.units.assignmentTarget(unitId)))
      throw new NotFoundException({
        code: UnitErrorCode.NOT_FOUND,
        message: 'Không tìm thấy đơn vị',
      });
    if (!(await this.userRepository.assignUnit(id, unitId)))
      throw new NotFoundException({
        code: UnitErrorCode.USER_NOT_FOUND,
        message: 'Không tìm thấy người dùng',
      });
    return { id, unitId };
  }
  updateName(id: number, fullname: string) {
    authorize('user.update', id);
    return this.userRepository.updateName(id, fullname);
  }

  async findById(id: number): Promise<User | undefined> {
    const actor = authorize('user.read');
    if (
      !has(actor, 'user.read', 'all') &&
      !(actor.userId === id && has(actor, 'user.read', 'own'))
    ) {
      const units = await unitScope('user.read');
      const user = await this.userRepository.findById(id);
      if (!user || !units?.includes(user.unitId)) hidden();
      return user;
    }
    return (await this.userRepository.findById(id)) ?? hidden();
  }

  async findAll(): Promise<User[]> {
    const units = await unitScope('user.list');
    if (units) return this.userRepository.findByUnitIds(units);
    return this.userRepository.findAll();
  }
}
