import {
  authorize,
  riskPermission,
  has,
  current,
  denied,
  rejectGrants,
} from '../permissions/policy';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { RiskErrorCode } from '@gps-attendance/shared';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import type { ListRiskDto, ChangeRiskDto } from './dto/risk.dto';
import type { RiskRepository } from './risk.repository';
import { RISK_REPOSITORY } from './risk.repository.token';

@Injectable()
export class RiskService {
  constructor(@Inject(RISK_REPOSITORY) private readonly repo: RiskRepository) {}
  score(userId: number) {
    authorize('attendance.checkin', userId);
    return this.repo.score(userId);
  }
  alerts(actor: AuthenticatedUser) {
    return this.repo.alerts(authorize('risk.alerts', actor.userId));
  }
  list(actor: AuthenticatedUser, query: ListRiskDto) {
    const real = current().actor;
    if (
      actor.userId !== real.userId ||
      (!has(real, 'risk.read') && !has(real, 'risk.readSession'))
    )
      denied();
    return this.repo.list(real, query);
  }
  async change(actor: AuthenticatedUser, id: number, input: ChangeRiskDto) {
    rejectGrants(input);
    const { action, note } = input;
    const real = authorize(riskPermission(action), actor.userId);
    const error = {
      code: RiskErrorCode.INVALID_CHANGE,
      message: 'Không thể cập nhật cờ này. Hãy làm mới danh sách.',
    };
    if (!(await this.repo.change(real, id, action, note)))
      throw new ConflictException(error);
    return null;
  }
}
