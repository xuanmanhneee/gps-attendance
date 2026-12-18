import type { IReviewHistoryRepository } from '../../review-history.repository';
import type {
  ReviewHistoryEntry,
  ReviewHistoryRecord,
} from '../../review.model';

export class InMemoryReviewHistoryRepository implements IReviewHistoryRepository {
  private sequence = 0;
  private readonly records: ReviewHistoryRecord[] = [];

  async record(entry: ReviewHistoryEntry): Promise<void> {
    this.records.unshift({
      ...entry,
      id: String(++this.sequence),
      reasons: [...entry.reasons],
    });
  }

  async findByResolver(
    resolverId: number,
  ): Promise<ReviewHistoryRecord[]> {
    return this.records
      .filter((record) => record.resolverId === resolverId)
      .map((record) => ({
        ...record,
        reasons: [...record.reasons],
        resolvedAt: new Date(record.resolvedAt),
      }));
  }
}
