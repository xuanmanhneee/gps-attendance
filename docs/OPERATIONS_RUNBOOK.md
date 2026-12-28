# Sổ tay Vận hành (Operations Runbook)

## 1. Xử lý sự cố trên luồng hiện tại (`attendance_checkin_outbox` polling)

- **Kiểm tra backlog & DLQ qua metrics:**
  - `attendance_checkin_outbox_backlog` tăng liên tục → kiểm tra log `backend-worker`, kết nối PostgreSQL/Redis và CPU.
  - `attendance_checkin_outbox_oldest_age_seconds` tăng > `60s` → worker đang chậm hoặc kẹt lease (`processing`).
  - `attendance_checkin_outbox_dead_letter` > `0` → có event thất bại đủ `8` lần.
- **Xem event DLQ trong PostgreSQL:**
  ```sql
  SELECT id, attempt_queue_id, attempts, last_error, created_at
  FROM attendance_checkin_outbox
  WHERE status = 'failed'
  ORDER BY id ASC
  LIMIT 50;
  ```
- **Replay sau khi khắc phục nguyên nhân gốc:**
  ```sql
  UPDATE attendance_checkin_outbox
  SET status = 'pending', attempts = 0, next_attempt_at = NOW(), last_error = NULL
  WHERE status = 'failed' AND id IN (...);
  ```

## 2. Xử lý sự cố trên luồng mục tiêu (Debezium CDC + Kafka)

| Tình huống | Dấu hiệu | Hành động xử lý |
|---|---|---|
| Kafka ngừng hoạt động | Producer/Connect báo lỗi kết nối | PostgreSQL vẫn nhận check-in và lưu `outbox_events`; theo dõi dung lượng WAL cho tới khi Kafka sống lại |
| Debezium connector `FAILED` | `GET /connectors/.../status` báo `FAILED` | Xem trace lỗi, khắc phục DB/Kafka, rồi `POST /connectors/gps-attendance-outbox-connector/tasks/0/restart` |
| Consumer Lag tăng kéo dài | `kafka-exporter` lag tăng đơn điệu | Kiểm tra tốc độ ghi PostgreSQL của consumer trước khi tăng replica consumer (giới hạn bởi số partition) |
| Event rơi vào `attendance.dlq` | Message mới trên DLQ | Kiểm tra schema/version/payload; chỉ replay về topic gốc sau khi consumer idempotent đã vá lỗi |
| Rollback về polling outbox | Lỗi nghiêm trọng ở tầng CDC/Consumer | Tạm dừng Kafka consumer ghi nghiệp vụ, bật lại duy nhất luồng polling (`attendance_checkin_outbox`) và chạy đối soát |

## 3. Thứ tự cổng kiểm thử hiệu năng (mỗi thay đổi kiến trúc lớn)

1. Smoke tải thấp → xác nhận `verify-load.ts` (`outboxPending=0`, `outboxProcessing=0`, `outboxFailed=0`, `duplicateRecords=0`).
2. Write Path (`rate.js`, mục tiêu ban đầu `200 req/s`).
3. Mixed Read + Write (`check-in-mixed.js`, mục tiêu ban đầu `150 req/s`).
4. Race Condition (`check-in-race.js`, 4 ca: shared-device, same-user, concurrent idempotency, payload mismatch).
5. Soak dài (`100 req/s`), sau đó mới xét Spike/Stress nếu được duyệt riêng.

> **Tiêu chí dừng ngay bài test:** phát sinh `duplicateRecords > 0`, mất request đã trả HTTP `200`, `too-many-clients`, hoặc `INVALID_INFRA_INTERRUPTED`.
