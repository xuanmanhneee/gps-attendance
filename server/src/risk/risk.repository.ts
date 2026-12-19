import type { RiskPage, RiskAction } from '@gps-attendance/shared';
import type { Actor } from '../permissions/actor';
import type { ListRiskDto } from './dto/risk.dto';

export interface RiskRepository {
  score(userId: number): Promise<number>;
  alerts(actor: Actor): Promise<number>;
  list(actor: Actor, query: ListRiskDto): Promise<RiskPage>;
  change(
    actor: Actor,
    id: number,
    action: RiskAction,
    note: string,
  ): Promise<boolean>;
}
