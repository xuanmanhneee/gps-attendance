# Kiến trúc Chịu Tải Cao — GPS Smart Attendance DLU

## 1. Khảo sát hiện trạng thực tế (Giai đoạn 0)

| Thành phần | Hiện trạng trong repository | Vai trò hiện tại |
|---|---|---|
| Check-in API | `server/attendance/src/attendance-check-in/attendance-check-in.controller.ts` & `attendance-check-in.service.ts` | `POST /v0/attendance/check-in` hỗ trợ `Idempotency-Key` + SHA-256 `requestHash` |
| Durable Store | `RedisAttendanceCheckInStore` (`infra/redis/redis-attendance-check-in.store.ts`) | Ghi transaction PostgreSQL (`attendance_records` + `attendance_attempts` + `attendance_checkin_outbox`), rồi mới phản hồi HTTP |
| Polling Outbox | Bảng `attendance_checkin_outbox` (`20261228000000_durable_checkin_outbox`) | Worker nền polling với lease `60s`, exponential backoff `1s → 60s`, DLQ sau `8` lần thử |
| Ràng buộc trùng | `@@unique([sessionId, userId, idempotencyKey])` + partial unique `attendance_records_session_id_device_id_present_key` | Chống trùng request idempotent & chống 2 user dùng chung thiết bị `present` trong cùng phiên |
| Cache tách biệt | `RedisCacheService` (`redis-cache`, `allkeys-lru`, tắt AOF/RDB) | Gánh 6 key cache đọc nóng thuần túy; Redis chính giữ queue/buffer/lock/App Attest iOS |
| Pool PostgreSQL | `DB_POOL_MAX` tách riêng API/Worker (`2` / `3` trên stack perf) | Ngăn `too-many-clients` |
| Giám sát & Perf | Prometheus + Grafana + k6 (`check-in.js`, `rate.js`, `check-in-mixed.js`, `check-in-race.js`, `verify-load.ts`) | Đã có metrics backlog, retry, DLQ, Event Loop và pool wait |

> **Trạng thái kiểm chứng hiện tại:**
> - Bản polling outbox (`20261228000000_durable_checkin_outbox`) đã pass `26/26` unit tests và đã migrate lên host DB (`localhost:5432/gps_attendance`).
> - Lượt soak 30 phút `20261225T030331132Z-25264` (`100 req/s × 1800s`, **trước** durable outbox, `useNetworkShaping: false`) đạt `PASS` với `P95 = 7,71 ms`, `P99 = 17,55 ms`, Redis peak CPU `32,38%`.
> - **Chưa đo** throughput/latency của phiên bản durable outbox mới và **chưa triển khai live** Debezium/Kafka.

## 2. Kiến trúc mục tiêu (nâng cấp tăng dần)

```text
Mobile / Web Admin
  → Nginx (nginx.conf prod / nginx.perf.conf benchmark)
  → NestJS API ×N (Fastify, Idempotency-Key)
  → PostgreSQL ACID COMMIT (AttendanceRecord + AttendanceAttempt + outbox_events)
  → Debezium CDC (pgoutput / WAL logical replication)
  → Apache Kafka (attendance.events / audit / notifications / analytics / dlq)
  → Consumer Groups độc lập + ProcessedEvent (idempotent) + Offset Commit
```

### Nguyên tắc bắt buộc: Không double-dispatch Outbox
- **Không** trỏ Debezium vào bảng `attendance_checkin_outbox` trong khi `RedisAttendanceCheckInStore` vẫn đang polling bảng đó.
- Khi chuyển sang CDC, dùng bảng tách biệt **`outbox_events`** (cấu hình sẵn trong `infra/docker/debezium/connectors/attendance-outbox.json`) và chạy theo lộ trình:
  1. Giữ nguyên `attendance_checkin_outbox` (polling) đang hoạt động.
  2. Khởi chạy Kafka + Debezium + `outbox_events` ở chế độ **Shadow Consumption** (consumer chỉ đối soát, không ghi đè nghiệp vụ).
  3. Chuyển từng nhóm tác vụ hậu xử lý (`audit` → `notifications` → `analytics`).
  4. Chỉ gỡ luồng polling cũ sau khi đối soát và nghiệm thu ổn định.

## 3. Phân chia trách nhiệm

| Công nghệ | Trách nhiệm chính | Không dùng để |
|---|---|---|
| PostgreSQL | Nguồn dữ liệu bền vững chính thức & Outbox ACID | Lưu cache đọc nóng |
| Debezium | Đọc thay đổi từ WAL (`pgoutput`) | Chứa logic nghiệp vụ điểm danh |
| Apache Kafka | Phân phối & lưu trữ luồng sự kiện | Thay thế PostgreSQL |
| Redis (`redis-cache` + `redis`) | Cache nóng, rate-limit, lock, session | Là nguồn durability duy nhất của check-in |
| Worker / BullMQ | Tác vụ định kỳ & retry nội bộ phù hợp | Xử lý trùng event đã do Kafka quản lý |

## 4. Mục tiêu benchmark (chưa phải năng lực đã chứng minh)

| Chỉ số | Mục tiêu giai đoạn đầu | Mục tiêu mở rộng |
|---|---:|---:|
| Write Throughput | `200 req/s` | `1.000 req/s` |
| Mixed Workload | `150 req/s` | `500 req/s` |
| HTTP P95 / P99 (API tiếp nhận) | `≤ 500 ms` / `≤ 1.000 ms` | `≤ 300 ms` / `≤ 800 ms` |
| Tỷ lệ lỗi | `≤ 1%` | `≤ 0,5%` |
| Duplicate / Lost Accepted | `0` / `0` | `0` / `0` |

*Lưu ý: Phải tách riêng P95/P99 của API ghi (`check-in`), API đọc và độ trễ xử lý event (`consumer lag`).*
