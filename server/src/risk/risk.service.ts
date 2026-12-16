import {
  ConflictException,
  Inject,
  Injectable,
  ForbiddenException,
} from '@nestjs/common';
import { RiskErrorCode, type RiskAction } from '@gps-attendance/shared';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import type { ListRiskDto, ChangeRiskDto } from './dto/risk.dto';
import type { RiskRepository } from './risk.repository';
import { RISK_REPOSITORY } from './risk.repository.token';

const actions: Record<AuthenticatedUser['role'], RiskAction[]> = {
  participant: ['EXPLAIN'],
  organizer: ['REFER'],
  admin: ['CONFIRM', 'DISMISS', 'CLEAR', 'LOCK', 'UNLOCK'],
};
@Injectable()
export class RiskService {
  constructor(@Inject(RISK_REPOSITORY) private readonly repo: RiskRepository) {}
  score(userId: number) {
    return this.repo.score(userId);
  }
  alerts(actor: AuthenticatedUser) {
    return this.repo.alerts(actor);
  }
  list(actor: AuthenticatedUser, query: ListRiskDto) {
    return this.repo.list(actor, query);
  }
  async change(
    actor: AuthenticatedUser,
    id: number,
    { action, note }: ChangeRiskDto,
  ) {
    const error = {
      code: RiskErrorCode.INVALID_CHANGE,
      message: 'Không thể cập nhật cờ này. Hãy làm mới danh sách.',
    };
    if (!actions[actor.role].includes(action))
      throw new ForbiddenException(error);
    if (!(await this.repo.change(actor, id, action, note)))
      throw new ConflictException(error);
    return null;
  }
}
