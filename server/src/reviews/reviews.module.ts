import { Module } from '@nestjs/common';

import { RecordsModule } from '../records/records.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { RedisModule } from '../redis/redis.module';
import { ReviewsService } from './reviews.service';
import { REVIEW_REPOSITORY } from './review.repository.token';
import { RedisReviewRepository } from './infra/redis/redis-review.repository';
import { REVIEW_HISTORY_REPOSITORY } from './review-history.repository.token';
import { AuditLogReviewHistoryRepository } from './infra/audit-log/audit-log-review-history.repository';

@Module({
  imports: [RecordsModule, RedisModule, AuditLogModule],
  controllers: [],
  providers: [
    ReviewsService,
    {
      provide: REVIEW_REPOSITORY,
      useClass: RedisReviewRepository,
    },
    {
      provide: REVIEW_HISTORY_REPOSITORY,
      useClass: AuditLogReviewHistoryRepository,
    },
  ],
  exports: [
    ReviewsService,
    REVIEW_REPOSITORY,
    REVIEW_HISTORY_REPOSITORY,
  ],
})
export class ReviewsModule {}
