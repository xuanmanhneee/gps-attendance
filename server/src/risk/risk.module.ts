import { Module } from '@nestjs/common';
import { RiskService } from './risk.service';
import { RiskController } from './risk.controller';
import { PrismaRiskRepository } from './repositories/prisma-risk.repository';
import { RISK_REPOSITORY } from './risk.repository.token';
@Module({
  controllers: [RiskController],
  providers: [
    RiskService,
    { provide: RISK_REPOSITORY, useClass: PrismaRiskRepository },
  ],
  exports: [RiskService],
})
export class RiskModule {}
