import type { LmsNotification } from "../database/lms.repository.ts";

export type NotificationListener = (notification: LmsNotification) => void;

/**
 * Pub/sub in-memory phục vụ đồng thời SSE (/v0/lms/notifications/stream)
 * và Long Polling (/v0/lms/notifications/poll) cho ứng dụng sinh viên.
 */
export class NotificationHub {
  private readonly listeners = new Map<string, Set<NotificationListener>>();

  subscribe(studentCode: string, listener: NotificationListener): () => void {
    let bucket = this.listeners.get(studentCode);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(studentCode, bucket);
    }
    bucket.add(listener);
    return () => {
      const current = this.listeners.get(studentCode);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(studentCode);
      }
    };
  }

  publish(notification: LmsNotification): void {
    const bucket = this.listeners.get(notification.studentCode);
    if (!bucket || bucket.size === 0) return;
    for (const listener of [...bucket]) {
      try {
        listener(notification);
      } catch {
        // Không để 1 kết nối lỗi chặn các listener khác
      }
    }
  }

  /**
   * Chờ thông báo mới tới cho `studentCode` trong tối đa `timeoutMs` (Long Polling).
   * Trả về ngay lập tức khi có thông báo mới, hoặc `[]` khi hết thời gian chờ / client hủy kết nối.
   */
  waitForNew(
    studentCode: string,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<LmsNotification[]> {
    if (signal?.aborted) return Promise.resolve([]);

    return new Promise((resolve) => {
      let settled = false;
      let timerId: ReturnType<typeof setTimeout> | undefined;
      let unsubscribe = () => {};

      const finish = (items: LmsNotification[]) => {
        if (settled) return;
        settled = true;
        if (timerId !== undefined) clearTimeout(timerId);
        unsubscribe();
        signal?.removeEventListener("abort", onAbort);
        resolve(items);
      };

      const onAbort = () => finish([]);
      signal?.addEventListener("abort", onAbort, { once: true });

      unsubscribe = this.subscribe(studentCode, (notification) => {
        finish([notification]);
      });

      timerId = setTimeout(() => finish([]), Math.max(100, timeoutMs));
    });
  }
}
