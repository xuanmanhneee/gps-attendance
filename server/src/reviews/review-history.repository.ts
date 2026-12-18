import type {
  ReviewHistoryEntry,
  ReviewHistoryRecord,
} from './review.model';

export interface IReviewHistoryRepository {
  record(entry: ReviewHistoryEntry): Promise<void>;
  findByResolver(resolverId: number): Promise<ReviewHistoryRecord[]>;
}
