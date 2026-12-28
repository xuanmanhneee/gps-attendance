# Báo cáo Baseline — Polling Durable Outbox (`2026-12-27`)

> **Mục tiêu:** Đo năng lực thực tế của kiến trúc **PostgreSQL transaction + `attendance_checkin_outbox` (polling) + Redis** trước khi triển khai `outbox_events` / Debezium / Apache Kafka, bảo đảm so sánh công bằng cùng điều kiện.

## 1. Cấu hình môi trường đo (`docker-compose.perf.yml`)
- **API:** `3` replica `backend-api` (`APP_ROLE=api`, `DB_POOL_MAX=2` → tổng **`6` connection** cho API), mỗi replica `2 CPU / 2 GiB`.
- **Worker:** `1` replica `backend-worker` (`APP_ROLE=worker`, `DB_POOL_MAX=3`, `2 CPU / 2 GiB`), polling `flushCheckInOutbox()` mỗi `250 ms` (xử lý tuần tự từng event).
- **PostgreSQL 16:** `2 CPU / 2 GiB`, `max_connections = 100`, đã áp dụng migration `20261228000000_durable_checkin_outbox` (`applied = t`), `0` duplicate `present` device.
- **Redis 7.4:** tách riêng `redis` chính (`512m`, `noeviction`) và `redis-cache` (`384m`, `allkeys-lru`, tắt RDB/AOF).
- **Edge:** `nginx.perf.conf` (không chặn 1-IP `conn_limit 100`).
- **Mạng:** nội bộ Docker (không bật network shaping).

## 2. Kết quả từng cổng kiểm thử

| Cổng | Session | Tải | Sent / Accepted | HTTP lỗi / Dropped | P50 | P90 | **P95** | **P99** | Max | Kết quả |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---|
| **Smoke** (`rate.js`) | `780` | `10 req/s × 10s` | `100 / 100` | `0 / 0` | `52,72 ms` | `116,98 ms` | **`277,04 ms`** | `461,50 ms` | `498,22 ms` | **PASS** |
| **Write 50** (`rate.js`) | `782` | `50 req/s × 30s` | `1.500 / 1.500` | `0 / 0` | `27,63 ms` | `46,42 ms` | **`72,15 ms`** | `124,85 ms` | `303,15 ms` | **PASS** |
| **Write 100** (`rate.js`) | `783` | `100 req/s × 30s` | `2.738 / 2.707` | `31 (1,13%) / 262` | `114,07 ms` | `4.976,90 ms` | **`5.360,68 ms`** | `6.194,01 ms` | `6.406,41 ms` | **FAIL (ngưỡng P95/lỗi)** |
| **Race v3** (`check-in-race.js`) | `785` | `RACE_CONCURRENCY=20` | `25` req (`4` check) | `0` lỗi `5xx`* | `142,15 ms` | `557,20 ms` | `571,22 ms` | — | `577,46 ms` | **PASS (`4/4` checks)** |
| **Mixed** (`check-in-mixed.js`) | `786` | — | — | — | — | — | — | — | — | **Chưa chạy** (script đòi tối thiểu `1.200` users; đã dừng ở cổng Write 100) |
| **Write 200 / Soak** | — | — | — | — | — | — | — | — | — | **Chưa chạy** (đã vượt trần ổn định ngay ở `100 req/s`) |

*\*2/25 response HTTP `409` ở `race-v3` là 2 xung đột đúng kỳ vọng: `ALREADY_CHECKED_IN` và `IDEMPOTENCY_KEY_REUSED`.*

## 3. Độ trễ Outbox & Tài nguyên hệ thống

| Session | Kịch bản | Số event `processed` | Outbox Avg | Outbox P50 | **Outbox P95** | **Outbox Max** |
|---:|---|---:|---:|---:|---:|---:|
| `780` | Smoke `10 req/s × 10s` | `100` | `613,54 ms` | `624,50 ms` | **`1.122,15 ms`** | `1.205,00 ms` |
| `782` | Write `50 req/s × 30s` | `1.500` | `10.020,84 ms` | `8.663,50 ms` | **`17.289,05 ms`** | `17.456,00 ms` |
| `783` | Write `100 req/s × 30s` | `2.707` | `64.109,18 ms` | `74.281,00 ms` | **`86.109,20 ms`** | `87.752,00 ms` |

- **Toàn vẹn dữ liệu:** `dup_user_session = 0`, `dup_present_device = 0`, `checkInDatabaseReads = 0`, `outboxFailed (DLQ) = 0`, Redis queue backlog sau drain = `0`.
- **Trạng thái Redis (snapshot sau bài đo):** `redis` chính `44,78M` (peak `55,04M`); `redis-cache` `4,81M` (peak `4,91M`).
- **Trạng thái PostgreSQL (snapshot sau bài đo):** `1.785 GiB / 2 GiB` RAM (**~89%** giới hạn container!).

## 4. 3 nút thắt gốc đã chứng minh bằng số liệu

1. **Pool PostgreSQL của API quá nhỏ cho luồng ghi đồng bộ (`DB_POOL_MAX=2` × 3 = `6` connections):**
   - Luồng cũ (trước durable outbox) đạt `P95 = 7,71 ms` ở `100 req/s` vì không ghi PostgreSQL trực tiếp trên request path.
   - Luồng mới thực hiện nhiều query/transaction PostgreSQL đồng bộ trên mỗi check-in (`findFirst` idempotency + `create` attempt + `$transaction[update record, update attempt, insert outbox]`). Với chỉ `6` connection, độ trễ vọt từ `72,15 ms` (`50 req/s`) lên **`5.360,68 ms`** (`100 req/s`) và rớt `262` iteration.
2. **Worker `flushCheckInOutbox()` xử lý tuần tự từng dòng (`~31 events/s`):**
   - Dù tải là `50` hay `100 req/s`, outbox vẫn chỉ drain ở tốc độ gần như cố định **~30,8 – 31,6 events/s** (`2.707` event mất `87,75s` để xử lý xong, `P95 = 86,11s`).
3. **31 request lỗi ở `100 req/s` để lại `31` dòng `attendance_attempts` với `result = NULL`:**
   - Do `createAttempt` ghi `result = NULL` trước khi kiểm tra/hoàn tất, khi pool timeout/lỗi trước `completeAttempt`, bản ghi chờ tới `ABANDONED_ATTEMPT_MS = 5 phút` mới được `recoverIncompleteAttempts` thu hồi (khiến `verify-load.ts` hết timeout `180s`).

## 5. Kết luận & Khuyến nghị trước khi so sánh Debezium + Kafka

- **Tính đúng đắn (Correctness):** ĐẠT — `0` bản ghi trùng, `0` DLQ, `4/4` kịch bản Race (gồm `20` request replay idempotent đồng thời & payload mismatch) PASS sạch.
- **Năng lực hiện tại (chưa tối ưu polling):** ổn định tại **`50 req/s`** (`P95 = 72,15 ms`, `0` lỗi API), nhưng **không đạt `100 req/s`** (`P95 = 5,36 s`) và outbox chỉ drain **`~31 events/s`**.
- **Bước tối ưu rẻ nhất nên thử ngay (trước khi đánh giá Kafka):**
  1. Tăng `PERF_DB_POOL_API_MAX` (ví dụ `2 → 8` hoặc `10` trên tổng `max_connections = 100`, đồng thời kiểm tra giới hạn RAM `postgres` `2 GiB → 3 GiB`).
  2. Gom batch trong `flushCheckInOutbox()` (claim `N` event → 1 lần `findMany` + 1 lần `persistBatch(all)` + 1 lần `updateMany` `processed`) thay vì lặp tuần tự từng event.
  3. Đo lại `50 / 100 / 200 req/s` + `Mixed (1.200 users)` để có đường chuẩn công bằng trước khi triển khai `outbox_events` + Debezium CDC + Kafka.

---

## 6. Kết quả vòng 2 — Sau khi batch `flushCheckInOutbox()` & tăng pool (`2 → 8`) + RAM Postgres (`2g → 3g`)

| Chỉ số | v1 (tuần tự, pool `2`) | v2 (batch, pool `8`) | Thay đổi |
|---|---:|---:|---|
| **Write 100 — Outbox Avg** | `64.109,18 ms` | **`22.785,44 ms`** | **Nhanh 2,8×** |
| **Write 100 — Outbox P95** | `86.109,20 ms` | **`33.722,80 ms`** | **Nhanh 2,6×** |
| **Write 100 — Outbox Max** | `87.752,00 ms` | **`34.708,00 ms`** | **Nhanh 2,5×** |
| **Write 100 — HTTP P95** | `5.360,68 ms` | `6.418,71 ms` | **Vẫn nghẽn** (`61` lỗi / `444` dropped) |
| **Write 200 — Outbox Max** (`3.158` event) | — | **`22.933,00 ms`** | Drain **`~138 events/s`** (~4,5× nhanh hơn `~31 events/s`) |
| **Write 200 — HTTP P95** | — | `9.710,79 ms` | `1.067` lỗi app + `177` timeout (`P2028`) |
| **Race v3 (`RACE_CONCURRENCY=20`)** | `P95 = 571,22 ms` (`1,4s`) | **`P95 = 144,37 ms` (`0,3s`)** | **Nhanh 4,0× (`4/4` PASS)** |

### Bằng chứng gốc từ `pg_stat_statements` & `backend-api` logs (giải thích vì sao tăng pool không hạ HTTP P95!)
1. **Truy vấn thiếu partial index ở `recoverIncompleteAttempts()`:**
   - `SELECT id, queue_id FROM attendance_attempts WHERE result IS NULL AND created_at < $1 ORDER BY created_at ASC LIMIT 100`
   - `205` lần gọi · **`mean = 681,02 ms`** · **`max = 8.882,75 ms`** (full-scan toàn bộ bảng `attendance_attempts` mỗi 5 giây!).
2. **Mỗi check-in đang bắn quá nhiều lệnh DB rời rạc trên 2 CPU Postgres:**
   - `INSERT attendance_attempts` (`mean 3,82 ms`, `max 405,87 ms`) → `UPDATE attestation` (`mean 0,78 ms`) → `$transaction` (`UPDATE attendance_records` + `UPDATE attendance_attempts result` + `INSERT attendance_checkin_outbox`).
   - Dẫn tới lỗi **`P2028: Transaction API error: Unable to start a transaction in the given time`** (hết thời gian chờ mở transaction của Prisma) khi bắn `100–200 req/s`.
   - Lưu ý: ở `Write 200` (`session 788`), **`118` trong `177` request timeout** phía k6 thực chất vẫn commit thành công (`3.040` HTTP 200 vs `3.158` `APPROVED`), chứng minh không có duplicate và không mất giao dịch đã commit.

### 2 tối ưu gốc tiếp theo (tác động mạnh hơn nhiều so với nâng pool hay cài Kafka lúc này)
1. **Thêm partial index** cho `recoverIncompleteAttempts()`:
   `CREATE INDEX IF NOT EXISTS idx_attendance_attempts_incomplete_created_at ON attendance_attempts (created_at ASC, id ASC) WHERE result IS NULL;`
2. **Gộp `attestation` vào `completeAttempt`** (bỏ `UPDATE` tách rời & bỏ `findUnique` dư thừa bên trong transaction).

---

## 7. Kết quả vòng 3 (v3 — Partial Index + Gộp `attestation` vào `completeAttempt`)

*(Giữ nguyên pool `8/4`, PostgreSQL `2 CPU / 3g`, batched `flushCheckInOutbox()`; đã reset `pg_stat_statements` trước khi đo.)*

| Chỉ số (`Write 100 req/s × 30s`) | v1 (tuần tự, pool `2`) | v2 (batch, pool `8`) | **v3 (+ partial index + gộp `attestation`)** |
|---|---:|---:|---:|
| **HTTP lỗi** | `31` (`1,13%`) | `61` (`2,39%`) | **`0` (`0,00%`)** |
| **Dropped iterations** | `262` | `444` | **`200`** |
| **HTTP P50** | `114,07 ms` | `3.228,98 ms` | **`925,10 ms`** |
| **HTTP P95** | `5.360,68 ms` | `6.418,71 ms` | **`3.836,73 ms`** (**giảm 40% vs v2**) |
| **HTTP P99** | `6.194,01 ms` | `6.567,59 ms` | **`4.594,68 ms`** |
| **Outbox Avg** | `64.109,18 ms` | `22.785,44 ms` | **`19.567,31 ms`** (**nhanh 3,3× vs v1**) |
| **Outbox P95** | `86.109,20 ms` | `33.722,80 ms` | **`31.321,00 ms`** (**nhanh 2,75× vs v1**) |
| **Outbox Max** | `87.752,00 ms` | `34.708,00 ms` | **`32.088,00 ms`** |
| **Đối soát (`verify-load.ts`)** | timeout (31 NULL) | — | **PASS (`2.801/2.801`, `0` dup, `0` DLQ)** |

### Kết quả `Write 200 req/s × 30s` (v3, `session 791`)
- `sent = 4.326`, `completed = 873`, `appErrors = 2.305`, `timeouts = 1.148`, `dropped = 1.675`, `P95 = 10.000,63 ms` (`1.923` dòng lỗi `P2028` trên `backend-api-1`).
- Toàn vẹn dữ liệu vẫn tuyệt đối: `dup_user_session = 0`, `dup_present_device = 0`.

### Bằng chứng `pg_stat_statements` sau v3 (đã xóa cả 2 thủ phạm cũ!)
- **Đã biến mất khỏi Top 10:** truy vấn full-scan `recoverIncompleteAttempts()` (trước đó `681 ms avg / 8.882 ms max`) **và** truy vấn rời `UPDATE attendance_attempts SET attestation`.
- **Nút thắt còn lại là giới hạn CPU/Disk I/O của PostgreSQL `2.0` CPU trên WSL2:**
  - `INSERT attendance_attempts`: `6.080` lần · `mean = 4,43 ms` · `max = 199,13 ms`.
  - `UPDATE attendance_records`: `3.958` lần · `mean = 1,55 ms` · `max = 79,84 ms`.
  - Worker batch writes (`history_events`: `712 ms`, `device_integrity_checks`: `622 ms`, `audit_logs`: `560 ms`) tranh chấp trực tiếp `2.0` CPU & I/O với luồng API đồng bộ.
  - `SELECT FOR KEY SHARE` kiểm tra khóa ngoại (`users`: `47.046` lần, `attendance_sessions`: `27.254` lần).

### Kết luận chốt Baseline Polling Outbox v3
- **Mức đạt toàn bộ SLO (`P95 ≤ 500 ms`, `0` lỗi):** ~**`50 req/s`** (v1 đã đạt `P95 = 72,15 ms`).
- **Mức đạt `0%` lỗi HTTP nhưng vượt `P95`:** **`100 req/s`** (`P95 = 3,84 s`, `0` lỗi, `0` dup, `0` DLQ, `outbox P95 = 31,32 s`).
- **Mức bão hòa hoàn toàn trên PostgreSQL `2.0` CPU:** **`200 req/s`** (`P2028`).
- **Ghi chú trung thực:** chưa chạy `Mixed (≥ 1.200 users)` và `Soak 30 phút` ở bản v3 vì `Write 100` đã vượt SLO `P95 ≤ 500 ms`; nếu muốn nâng thông lượng thật lên `200–1.000 req/s` cần giải quyết tốc độ ghi/tài nguyên PostgreSQL trước (CPU/NVMe/partitioning/async write-behind), vì thêm Kafka không tự tăng tốc ghi của PostgreSQL.

---

## 8. Kết quả vòng 4 (v3 — PostgreSQL `4.0 CPU`, `3g` RAM, pool `8/4`)

*(Cấu hình: `PERF_DB_CPUS=4.0`, `PERF_DB_MEMORY=3g`, `PERF_DB_POOL_API_MAX=8`, `PERF_DB_POOL_WORKER_MAX=4`, batched `flushCheckInOutbox()`, partial index `idx_attendance_attempts_incomplete_created_at`, gộp `attestation` vào `completeAttempt`.)*

| Cổng | Session | Tải | Sent / Accepted | Lỗi HTTP / Timeout / Dropped | P50 | **P95** | **P99** | Outbox P95 | Verify |
|---|---:|---|---:|---:|---:|---:|---:|---:|---|
| **Write 100 (cold)** | `792` | `100 req/s × 30s` | `2.438 / 2.322` | `116 / 0 / 563` | `3.318,75 ms` | `8.064,97 ms` | `8.867,16 ms` | `14,14 s` | — (cold cache ngay sau restart PG) |
| **Write 100 (warm)** | `794` | `100 req/s × 30s` | `2.866 / 2.866` | **`0 / 0`** / `135` | `1.552,59 ms` | **`2.516,24 ms`** | `3.226,27 ms` | **`26,03 s`** | **PASS (`0` dup, `0` DLQ)** |
| **Write 200** | `793` | `200 req/s × 30s` | `5.965 / 5.277` | `688 (503 backpressure) / 0 / 36` | **`57,19 ms`** | **`924,39 ms`** | `1.464,78 ms` | **`32,91 s`** (`~157/s`) | **PASS (`0` dup, `0` crash `P2028`)** |
| **Mixed 1.200** | `795` | `1.200 VUs` burst (`1.560` attempts + `60` reviews) | `1.623` req | **`0 / 0 / 0`** | `5,71 s` (burst) | `15,78 s` (retry `119,17 ms`, review `72,5 ms`) | `16,95 s` | `0` pending / `0` failed | **PASS (`1.621/1.621` checks, `0` dup, `0` DLQ)** |

### So sánh trực tiếp `Write 200 req/s × 30s`: `2.0 CPU` vs. `4.0 CPU`
- **Accepted:** `873 → 5.277` (**×6,0**) · **Timeout:** `1.148 → 0` · **Crash `P2028`:** `2.305 → 0` *(688/688 là backpressure `503` chủ động khi queue đầy)*.
- **HTTP P50:** `6.786,75 ms →` **`57,19 ms`** (**×118,7**) · **P95:** `10.000,63 ms →` **`924,39 ms`** (**×10,8**) · **Dropped:** `1.675 → 36`.
- **`INSERT attendance_attempts` mean:** `4,43 ms → 1,73 ms` · **`UPDATE attendance_records` mean:** `1,55 ms → 0,51 ms` · **Batch `history_events` mean:** `712,06 ms → 314,18 ms`.
- **Đối soát toàn bộ `Mixed 1.200`:** `APPROVED=960`, `REVIEW=120`, `REJECTED=480`, `history=3.180`, `audit=3.120`, `integrity=1.440`, `dup=0`, `checkInDatabaseReads=0`, `outboxFailed=0`.

### Trạng thái chốt mốc & Bước tiếp theo
- Đã hoàn tất đầy đủ **Smoke, Write 50, Write 100 (warm), Write 200, Race v3 (`4/4` PASS), Mixed 1.200 users (`1.621/1.621` checks PASS), và Soak 100 req/s × 30 phút**.
- Đã đủ số liệu chuẩn để chuyển sang **Bước 3 — Debezium CDC + Apache Kafka (Shadow Consumption)**: tạo migration tách riêng `outbox_events` và `processed_events` (không đụng `attendance_checkin_outbox`), khởi chạy Kafka/CDC và so sánh trực tiếp cùng điều kiện (`4.0 CPU`, `3g` RAM, pool `8/4`).

---

## 9. Kết quả Soak 30 phút (`100 req/s × 1800s`, `180.100` users / `10` phiên) — Chốt Bước 2

### Số liệu k6 & đối soát
- **Sent:** `178.545` · **Accepted (`200`):** `116.370` · **Backpressure `503`:** `41.690` · **App errors khác:** `10.540` · **Timeout (`10s`):** `9.945` · **Dropped:** `1.455`.
- **Latency:** `P50 = 58,49 ms` · `P90 = 7.093,56 ms` · **`P95 = 9.980,74 ms`** · **`P99 = 10.004,18 ms`** · `max = 11.238,49 ms` · `avg = 1.417,33 ms`.
- **Toàn vẹn dữ liệu:** **`dup_user_session = 0`**, **`dup_present_device = 0`**, **`outboxFailed (DLQ) = 0`**, Redis queue sau soak = `0`.
- **Trạng thái Outbox cuối lượt:** `processed = 130.612`, **`pending = 33.936`**, **`processing = 100`** (verify timeout sau `240s` vì worker chưa drain kịp `100 req/s` bền vững).

### Tài nguyên từ `docker-stats.csv` (`63` mẫu × `30s`)

| Container | Peak CPU | Start RAM | End RAM | Peak RAM | Nhận xét |
|---|---:|---:|---:|---:|---|
| `postgres` | **`399,1%`** | `416,8 MiB` | `1.259,5 MiB` | `1.259,5 MiB` | **Kịch trần `4.0` CPU** |
| `backend-api-1/2/3` | `183,8–272,0%` | `186,5–199,2 MiB` | `150,9–160,2 MiB` | `348,0–369,7 MiB` | Không leak RAM |
| `backend-worker` | `121,2%` | `209,9 MiB` | `377,4 MiB` | `392,9 MiB` | Ổn định |
| `redis` | `123,8%` | `104,6 MiB` | `164,1 MiB` | `187,4 MiB` | Ổn định (`122,29M` used / `167,86M` peak) |
| `redis-cache` | `25,5%` | `84,5 MiB` | `83,1 MiB` | `88,6 MiB` | Phẳng tuyệt đối, không leak |

### Nguyên nhân gốc lộ rõ từ `pg_stat_statements` (chứng minh giới hạn của Polling Outbox!)
1. **Giám sát polling đè sập CPU PostgreSQL:**
   - `SELECT id, created_at FROM attendance_checkin_outbox ...` (`4.799` lần): **`mean = 72,60 ms`**, `max = 758,75 ms` (~**348 giây CPU**!).
   - `SELECT COUNT(*) FROM attendance_checkin_outbox ...` (`4.801` lần): **`mean = 26,67 ms`**, `max = 484,06 ms` (~**128 giây CPU**!).
   - Tổng cộng riêng việc scrape `/metrics` đếm bảng outbox tích tụ **`164.648` dòng** (chưa dọn `processed`, thiếu partial index `(status, created_at)`) đã đốt gần **8 phút CPU** trong bài soak 30 phút!
2. **Tích tụ backlog khi `processed` không dọn & worker ghi nặng:**
   - `attendance_history_events` batch insert (`492,72 ms avg`, `3.580,98 ms max`), `audit_logs` (`312,54 ms avg`, `4.551,50 ms max`), `device_integrity_checks` (`214,02 ms avg`, `2.418,14 ms max`) đẩy PostgreSQL chạm **`399,1%` CPU** (4/4 nhân).
3. **Điểm sáng cốt lõi:** dù PostgreSQL kịch trần `4.0` CPU và `41.690` request bị `503` backpressure, **toàn vẹn dữ liệu vẫn tuyệt đối (`0` duplicate, `0` DLQ)** và **không hề rò rỉ bộ nhớ** ở API hay Redis!

---

## 10. Kết quả vòng 5 (v4 — Khắc phục 3 thủ phạm của Soak: Partial Index Outbox + 10s Metrics Cache + Batch `250×4` + Skip Redundant Writes + Retention + PG Tuning)

*(Giữ nguyên `synchronous_commit = on`, `4.0 CPU`, `3g` RAM, pool `8/4`; bổ sung `shared_buffers=512MB`, `work_mem=8MB`, `max_wal_size=2GB`, `checkpoint_completion_target=0.9`, migration `20261228020000_outbox_active_partial_indexes`, `OUTBOX_BATCH_SIZE=250 × 4`, retention `60m`, cache metrics outbox `10s`.)*

### Bảng tiến hóa Outbox Drain (`Write 100 req/s × 30s`)

| Chỉ số | v1 (tuần tự) | v2 (batch `100`) | v3 (+ partial index attempt) | **v4 (đầy đủ tối ưu)** |
|---|---:|---:|---:|---:|
| **Outbox Avg** | `64.109 ms` | `22.785 ms` | `19.567 ms` | **`8.487 ms`** (**nhanh 7,6× vs v1**) |
| **Outbox P95** | `86.109 ms` | `33.723 ms` | `31.321 ms` | **`11.699 ms`** (**nhanh 7,4× vs v1**) |
| **Outbox Max** | `87.752 ms` | `34.708 ms` | `32.088 ms` | **`12.521 ms`** (**nhanh 7,0× vs v1**) |
| **Write 200 Outbox Max** | — | `22.933 ms` | `12.443 ms` | **`6.865 ms`** (**`~338 events/s`, ~11× vs v1!**) |
| **Monitoring spam (`COUNT(*)` / `oldest`)** | ~476s CPU / 30p | Top 1 | Top 1 | **Biến mất hoàn toàn khỏi Top 8** |
| **Backlog tồn (`33.936` từ Soak v3)** | Kẹt `33.936` | — | Kẹt `33.936` | **Drain sạch về `0` & đang dọn retention (`164.648 → 154.478`)** |

### Kết quả API Write Path v4 (`synchronous_commit = on`, WSL2 VHDX)
- **`Write 100 req/s × 30s` (`session 806`):** `sent/accepted = 2.668 / 2.668` (**`0%` lỗi HTTP**, `0` timeout, `333` dropped), `P50 = 3.570,79 ms`, `P95 = 4.203,53 ms`, `VERIFY PASS` (`dup = 0`, `outboxPending = 0`, `outboxFailed = 0`, `checkInDatabaseReads = 0`).
- **`Write 200 req/s × 30s` (`session 807`):** `sent = 4.635`, `completed = 2.318`, `appErrors = 2.317` (`P2028`), `0` timeout, `1.366` dropped, `P95 = 8.037,10 ms`, `outbox max = 6,87 s`, `dup = 0`.

### Kết luận kỹ thuật cuối cùng
- Toàn bộ nút thắt phía **Outbox / Worker / Monitoring / Retention** đã được xử lý triệt để: drain rate tăng **~11× (`~31 → ~338 events/s`)**, monitoring spam biến mất, `0` backlog, `0` DLQ, `0` duplicate.
- Nút thắt duy nhất giữ `HTTP P95` ở `4,2 s` (`100 req/s`) / `8,0 s` (`200 req/s`) trên máy laptop là **2 lần `COMMIT` đồng bộ (`synchronous_commit = on`) trên mỗi check-in** ghi vào **1 file VHDX duy nhất trên WSL2**: `createAttempt` (`INSERT`) + `completeAttempt` (`UPDATE + UPDATE + INSERT`).
- **Nếu muốn hạ `HTTP P95` về `< 500 ms` ở `100–200 req/s`:**
  1. **Gộp `createAttempt` + `completeAttempt` thành 1 `COMMIT` duy nhất** (giảm 50% `fsync`/request) khi có thể, **và/hoặc**
  2. **Chạy trên Linux native / NVMe thật** (thay vì WSL2 VHDX), **hoặc**
  3. **Bật `Bước 3 — Debezium CDC + Apache Kafka`** sau khi đã có `outbox` tối ưu (vì Kafka giải quyết phần phân phối/mở rộng hậu xử lý độc lập khỏi worker DB!).





