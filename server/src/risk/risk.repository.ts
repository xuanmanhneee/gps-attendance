import type { RiskPage, RiskAction } from '@gps-attendance/shared';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import type { ListRiskDto } from './dto/risk.dto';

export interface RiskRepository {
  score(userId: number): Promise<number>;
  alerts(actor: AuthenticatedUser): Promise<number>;
  list(actor: AuthenticatedUser, query: ListRiskDto): Promise<RiskPage>;
  change(
    actor: AuthenticatedUser,
    id: number,
    action: RiskAction,
    note: string,
  ): Promise<boolean>;
}
