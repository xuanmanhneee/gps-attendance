# Báo cáo So sánh: Polling Outbox v4 vs. Debezium CDC + Apache Kafka (`2026-12-27`)

## 1. Cấu hình & Mục tiêu đo
- **PostgreSQL 16:** cùng container `gps-attendance-perf-postgres-1` (`4.0 CPU / 3 GiB RAM`, `shared_buffers=512MB`, `max_wal_size=2GB`, `synchronous_commit=on`, `wal_level=logical`).
- **Debezium Connect:** `quay.io/debezium/connect:2.7.3.Final` (`768 MiB` limit), `pgoutput`, `EventRouter` SMT, **`value.converter.schemas.enable: "false"`** (JSON phẳng).
- **Apache Kafka:** `apache/kafka:3.9.0` KRaft single-broker (`768 MiB` limit), topic `attendance.events` (3 partitions, RF=1).
- **Tải đo CDC (`cdc-bench-20261227T142138Z`):** `3.000` event ghi vào `public.outbox_events` ở nhịp `100/s × 30s` (`INSERT_ELAPSED_MS = 37.003 ms`).

> **Lưu ý trung thực về phạm vi so sánh:**
> - Số liệu **Polling Outbox v4** đo trọn vòng `HTTP check-in → worker ghi history/audit/integrity → đánh dấu processed`.
> - Số liệu **Debezium CDC + Kafka** đo chặng **phát hiện & phân phối event** `PostgreSQL outbox_events COMMIT → WAL → Debezium → Kafka attendance.events` (chưa gồm Kafka Consumer ghi ngược `audit_logs` / `device_integrity_checks` / `history_events`).

## 2. Kết quả đối chiếu trực tiếp (`100/s × 30s`)

| Chỉ số | Polling Outbox v1 (tuần tự) | Polling Outbox v4 (tối ưu tối đa) | **Debezium CDC + Kafka (flat JSON)** | Mức cải thiện vs. v4 |
|---|---:|---:|---:|---|
| **Delivery** | Timeout (31 NULL) | `2.668 / 2.668` | **`3.000 / 3.000`** (`0` mất, `0` dup) | **100,00%** |
| **Avg Latency** | `64.109 ms` | `8.487 ms` | **`473,32 ms`** | **Nhanh 17,9×** *(135× vs. v1)* |
| **P50 Latency** | `74.281 ms` | `9.272 ms` | **`457,00 ms`** | **Nhanh 20,3×** |
| **P95 Latency** | `86.109 ms` | `11.699 ms` | **`860,00 ms`** | **Nhanh 13,6×** *(100× vs. v1)* |
| **P99 Latency** | — | — | **`967,00 ms`** | Dưới 1 giây |
| **Max Latency** | `87.752 ms` | `12.521 ms` | **`992,00 ms`** | **Nhanh 12,6×** |
| **Schema Wrapper** | — | — | **`False`** (`122 B` vs `360 B`) | **Giảm ~66%** payload Kafka |
| **WAL Slot (`debezium_attendance_outbox`)** | — | — | **`10,38 MB`** (`active = t`) | `WAL_CHECK=OK` |

### Tài nguyên sau lượt bắn `3.000` event (snapshot `docker stats --no-stream`)
| Container | CPU | RAM / Giới hạn |
|---|---:|---:|
| `gps_attendance_kafka_connect` | `1,20%` | `462,3 MiB / 768 MiB` |
| `gps_attendance_kafka` | `2,45%` | `434,9 MiB / 768 MiB` |
| `gps-attendance-perf-postgres-1` | `0,73%` | `191,0 MiB / 3 GiB` |

## 3. Các hạng mục đã hoàn thành & kiểm chứng
1. **Làm phẳng payload JSON:** thêm `"value.converter": "org.apache.kafka.connect.json.JsonConverter"` và `"value.converter.schemas.enable": "false"` vào `infra/docker/debezium/connectors/attendance-outbox.json`; xác nhận `HAS_SCHEMA_WRAPPER=False` và `KAFKA_RECEIVED` là JSON thuần (`122 bytes`).
2. **Cache/tối ưu `/metrics`:** đã hoàn tất ở v4 (`MonitoringService` cache `10s` single-flight + 3 partial index `20261228020000_outbox_active_partial_indexes`), xóa sạch 2 truy vấn đếm bảng outbox khỏi `pg_stat_statements` Top 8.
3. **Giám sát cảnh báo WAL:** thêm `infra/scripts/health-check/check-cdc-wal.ps1` (ngưỡng mặc định `Warn = 512 MB`, `Crit = 1024 MB`, kiểm tra `active = t`); kết quả live `WAL_CHECK=OK` (`10,38 MB`).
4. **Script benchmark tái lập:** `infra/scripts/performance/bench-cdc-outbox.ps1` (đo end-to-end không chạm dữ liệu nghiệp vụ `attendance_records`).

## 4. Kết quả Full End-to-End Comparative Soak 30 phút (`100 req/s × 1800s`, `180.100` users / `10` phiên)

*(Cùng cấu hình PostgreSQL `4.0 CPU / 3 GiB RAM`, `pool 8/4`, `shared_buffers=512MB`, `max_wal_size=2GB`, `synchronous_commit=on`, `wal_level=logical`; Debezium CDC + Apache Kafka chạy kèm Kafka Consumer thật `attendance-evidence-consumer` ghi `processed_events → audit_logs → device_integrity_checks → attendance_history_events` trong cùng 1 transaction PostgreSQL, `autoCommit=false` commit offset sau DB commit.)*

### 4.1. So sánh trực tiếp 30-min Soak: Polling Outbox v3 vs. Debezium CDC + Kafka (Full E2E)

| Chỉ số | Polling Outbox v3 (`100 req/s × 30p`) | **Debezium CDC + Kafka E2E (`100 req/s × 30p`)** | Mức thay đổi |
|---|---:|---:|---|
| **Sent** | `178.545` | **`180.001`** (`100,01 req/s`) | Đủ nhịp 100% |
| **Accepted (`200`)** | `116.370` | **`169.373`** (`94,10%`)* | **+45,5% throughput** |
| **Backpressure `503`** | `41.690` | **`0`** | **Xóa sạch** |
| **App Errors khác** | `10.540` | **`10.628`*** *(Redis OOM ở phút ~28)* | Xem mục 4.3 |
| **Timeout (`10s`)** | `9.945` | **`0`** | **Xóa sạch** |
| **Dropped iterations** | `1.455` | **`0`** | **Xóa sạch** |
| **HTTP Avg** | `1.417,33 ms` | **`25,06 ms`** | **Nhanh 56,6×** |
| **HTTP P50** | `58,49 ms` | **`22,44 ms`** | **Nhanh 2,6×** |
| **HTTP P90** | `7.093,56 ms` | **`31,76 ms`** | **Nhanh 223,3×** |
| **HTTP P95** | `9.980,74 ms` | **`37,40 ms`** | **Nhanh 266,9×** |
| **HTTP P99** | `10.004,18 ms` | **`71,89 ms`** | **Nhanh 139,2×** |
| **HTTP Max** | `11.238,49 ms` | **`2.397,02 ms`** | **Nhanh 4,7×** |
| **Outbox / Consumer Lag cuối lượt** | `pending = 33.936`, `processing = 100` | **`LAG = 0 / 0 / 0`** (`172.481 / 172.481`) | **Drain tức thì** |
| **`dup_user_session` / `dup_present_device`** | `0 / 0` | **`0 / 0`** | Toàn vẹn tuyệt đối |
| **`polling_outbox` (`attendance_checkin_outbox`)** | tăng liên tục | **`2.317` (không đổi)** | **0 double-dispatch** |
| **WAL Slot (`debezium_attendance_outbox`)** | — | **`80,14 MB`** (`active = t`) | `WAL_CHECK=OK` |

*\*Đối soát PostgreSQL cho `10` phiên `809..818`: `attempts = 180.001`, `present = 169.373`, `audit_logs = 338.746` (`2×`), `device_integrity_checks = 169.373` (`1×`), `attendance_history_events = 338.746` (`2×`), `processed_events (attendance-evidence-consumer) = 169.473` (`= 100` phiên smoke `808` + `169.373` phiên `809..818`).*

### 4.2. Tài nguyên 30-min Soak (`docker-stats.csv`, `56` mẫu × `30s`)

| Container | Polling v3 Peak CPU | **CDC E2E Avg CPU** | **CDC E2E Peak CPU** | **CDC E2E RAM (Start → End / Peak)** |
|---|---:|---:|---:|---:|
| `postgres` | `399,1%` *(kịch trần 4 nhân)* | **`63,66%`** | **`130,03%`** (**−3,1×**) | `493,6 → 1.161,2 / 1.170,4 MiB` |
| `backend-api-1/2/3` | `183,8–272,0%` | `32,59–35,19%` | **`68,41–77,16%`** (**−3×**) | `148,6–199,7 → 161,6–296,4 / 327,6 MiB` |
| `backend-worker` | `121,2%` | **`23,84%`** | **`56,64%`** (**−2,1×**) | `251,8 → 147,5 / 389,0 MiB` |
| `redis` | `123,8%` | `12,23%` | `100,13%` | `179,1 → 229,6 / 309,4 MiB` |
| `redis-cache` | `25,5%` | `2,53%` | **`7,28%`** | `84,3 → 79,3 / 84,4 MiB` |
| `kafka` *(single-broker KRaft)* | — | `40,42%` | `206,05%` | `380,9 → 542,9 / 542,9 MiB` |
| `kafka_connect` *(Debezium)* | — | **`4,40%`** | `60,60%` | `280,1 → 314,1 / 416,2 MiB` |
| `load-balancer` *(Nginx)* | — | `4,56%` | `12,14%` | `8,4 → 7,7 / 9,0 MiB` |

### 4.3. 3 lỗi thực tế được phát hiện & xử lý trong quá trình E2E CDC
1. **Debezium `EventRouter` lược bỏ mảng rỗng `[]` và trường `null`** khi `expand.json.payload=true` + `value.converter.schemas.enable=false` → đã chuẩn hóa `reasons`, `attestation.reasons`, `record.*` trong `KafkaAttendanceConsumerService.parseKafkaMessages()` và thêm test hồi quy (`5/5` PASS).
2. **`kafkajs` `commitOffsetsIfNecessary()` là no-op** khi `autoCommit: false` không cấu hình `autoCommitInterval`/`autoCommitThreshold` → đã truyền tường minh `topics/partitions/offset+1` sau khi DB transaction commit; xác nhận `LAG = 0 / 0 / 0` trên cả 3 partition và idempotent replay sau restart (`0` duplicate).
3. **Nguyên nhân gốc của `10.628` lỗi app ở phút ~28 của bài Soak:** `createAttempt()` vẫn gọi `CREATE_ATTEMPT_SCRIPT` ghi vào Redis hash/zset `attendance:attempts:pending` + `attendance:attempts:pending-index` dù chế độ CDC không chạy `COMPLETE_ATTEMPT_SCRIPT` để xóa → tích tụ đúng `169.473` entry (`= 100 + 169.373`), chạm trần `maxmemory 384.00M` (`noeviction`) và trả `OOM command not allowed`. Đã sửa bằng `INCREMENT_ATTEMPT_COUNT_SCRIPT` (chỉ tăng counter `attendance:attempts:count:*` có TTL `120s`) khi `CDC_OUTBOX_ENABLED=true`, kèm test hồi quy.

### 4.4. Lượt xác nhận sau bản vá `INCREMENT_ATTEMPT_COUNT_SCRIPT` (CDC E2E v2 — `sessions 819..828`)

*(Đã rebuild `backend-api` ×3 + `backend-worker`, `FLUSHDB` Redis perf về `1,97 MiB`, giữ nguyên `4.0 CPU / 3 GiB RAM`, `pool 8/4`, `synchronous_commit=on`, `100 req/s × 1800s`.)*

| Chỉ số | Polling Outbox v3 | CDC E2E v1 *(trước vá)* | **CDC E2E v2 *(đã vá Redis leak)*** |
|---|---:|---:|---:|
| **Sent / Accepted** | `178.545 / 116.370` | `180.001 / 169.373` | **`179.829 / 179.829`** (`99,91 req/s`) |
| **Checks pass rate** | FAIL | `94,10%` | **`100,00%` (`179.829 / 179.829`, `0` fail)** |
| **HTTP Failure / OOM / `503` / Timeout** | `~34,8%` | `5,90%` (`10.628` OOM) | **`0,00%` (`0` / `0` / `0` / `0`)** |
| **Dropped iterations** | `1.455` | `0` | `172` (`0,096%`, 1 nhịp nghẽn `~2,93s`)* |
| **HTTP Avg / P50** | `1.417,33 / 58,49 ms` | `25,06 / 22,44 ms` | **`24,27 / 21,57 ms`** |
| **HTTP P90 / P95** | `7.093,56 / 9.980,74 ms` | `31,76 / 37,40 ms` | **`29,18 / 33,31 ms`** (**−299,7× vs. v3**) |
| **HTTP P99 / Max** | `10.004,18 / 11.238,49 ms` | `71,89 / 2.397,02 ms` | **`49,88 / 2.931,93 ms`** (**−200,6× P99**) |
| **`HLEN` / `ZCARD` `attendance:attempts:pending`** | — | `169.473 / 169.473` | **`0 / 0`** *(triệt tiêu hoàn toàn leak)* |
| **Redis Container RAM (Start → End / Peak)** | `104,6 → 164,1 / 187,4 MiB` | `179,1 → 229,6 / 309,4 MiB` *(OOM)* | **`61,8 → 72,2 / 84,1 MiB`** (`Peak CPU = 17,95%`) |
| **Redis `used_memory` cuối lượt** | `122,29 MiB` | `383,70 / 384,00 MiB` | **`80,79 / 384,00 MiB`** *(peak `384,09M` là mốc cũ trước `FLUSHDB`)* |
| **PostgreSQL CPU (Avg / Peak)** | `— / 399,1%` | `63,66% / 130,03%` | **`62,57% / 158,84%`** (**−2,5× vs. v3**) |
| **API / Worker Peak CPU** | `183,8–272,0% / 121,2%` | `68,41–77,16% / 56,64%` | `67,88–120,76% / 75,35%` |
| **Kafka / Debezium Avg CPU** | — | `40,42% / 4,40%` | **`39,57% / 5,17%`** *(RAM peak `630,3 / 350,4 MiB`)* |
| **Kafka Consumer Lag (`p0/p1/p2`)** | `pending = 33.936` | `0 / 0 / 0` | **`0 / 0 / 0`** (`352.310 / 352.310`) |
| **WAL Slot (`debezium_attendance_outbox`)** | — | `80,14 MB` (`active=t`) | **`218,35 MB`** (`active=t`, `WAL_CHECK=OK`) |
| **Đối soát PG (`819..828`)** | `0` dup | `0` dup | **`attempts=179.829`, `present=179.829`, `audit=359.658 (2×)`, `integrity=179.829 (1×)`, `history=359.658 (2×)`, `processed=349.302` (`+179.829`), `polling_outbox=2.317`, `dup=0/0`** |

*\*Ghi chú trung thực: k6 trả `exit=99` chỉ do 2 ngưỡng `check_in_sent >= 180000` (`179.829`) và `dropped_iterations == 0` (`172` = `0,096%` trong 1 nhịp `max=2,93s` khi VUs tăng tạm `100 → 113`); toàn bộ **`checks = 100,00%`, `http_req_failed = 0,00%`, `P95 = 33,31 ms`, `P99 = 49,88 ms`, `0` OOM, `0` `503`, `0` timeout**.*

### 4.5. Kiểm thử Fault Injection & Gói triển khai Production HA
- **CDC Fault Injection (đã kiểm chứng live):** dừng `gps_attendance_kafka_connect` → `check-cdc-wal.ps1` báo **`WAL_CHECK=CRITICAL reason=slot_inactive` (`exit=2`)** → ghi 5 event mới vào `public.outbox_events` → bật lại Connect → **`FAULT_RECOVERY_DELIVERED=5/5` (`0` mất)** → `WAL_CHECK=OK` (`11,09 MB`).
- **Tài sản Production HA đã sẵn sàng (chưa triển khai lên cloud/Linux thật):**
  - `infra/docker/compose/docker-compose.kafka.prod.yml` (cụm 3-broker KRaft HA, `RF=3`, `min.insync.replicas=2`, Debezium Connect distributed `2` worker, `kafka-exporter`) — đã validate `docker compose config --quiet` exit `0`.
  - `infra/monitoring/alerts/cdc-alerts.yml` (Prometheus alerts cho broker down, Kafka consumer lag, WAL slot inactive / > 512MB / > 1GB, outbox backlog/DLQ, Redis memory > 80%).
  - `infra/scripts/health-check/check-cdc-health.sh` (cron Linux native kiểm tra đồng thời connector Debezium + WAL slot + consumer lag kèm webhook cảnh báo).
  - `infra/docker/kafka/topics/create-topics.sh` (đã hỗ trợ biến `MIN_INSYNC_REPLICAS`) và runbook đầy đủ tại `docs/CDC_DEPLOYMENT.md` mục 7.
  - Checklist trung thực các điểm chưa chứng minh & kết quả live **Read API / Auth Storm (`bcrypt` cost `10`) + Redis login rate-limit** (`2026-12-28`): `docs/REAL_DEVICE_AND_HA_CHECKLIST.md`.

## 5. Kiểm thử bùng nổ bậc thang 5 phút (`step-burst-5m.js`: `5 → 10 → 20 → 40 → 50 → 100 → 150 → 200 req/s`)

### 5.1. Đối chiếu v1 *(pre-rebuild)* vs. v2 *(single-pool `PrismaService` + `traceId`)*

| Hạng mục | `step-burst-5m` v1 *(tham chiếu — lỗi cũ)* | **`step-burst-5m` v2 *(đã rebuild & sửa script)*** |
|---|---|---|
| **Nguồn image / provenance** | Chưa rebuild *(image CDC E2E v2, 2 pool/process)* | `gitSha=58db4b9a30c23d7c5a4c58c7f0ac4c5d679b0e8e`, `imageId=sha256:bfe6762164b5...`, **1 pool PG duy nhất** (`.perf-results/step-burst-5m-v2/provenance.json`) |
| **Gắn nhãn stage** | Lệch *(1.820 req cuối gán nhầm `5rps` do `testStartMs` ở module scope)* | Chính xác 100% (`testStartMs` trong `setup()`, `sessions 840..849`, `25.000` users) |
| **Trần VU (`MAX_VUS`)** | `600` *(chạm trần)* | `1.000` *(peak thực tế chỉ **`243 / 1.000`**)* |
| **Sent / Accepted (`200`)** | `18.775 / 18.659` (`99,38%`) | **`19.594 / 19.594` (`100,00%`)** |
| **HTTP Errors / `503`** | `116` (`P2028`, `result=NULL`) / `0` | **`0` / `0`** (`backend-api-1/2/3`: `error_hits = 0 / 0 / 0`) |
| **Dropped iterations** | `974` | **`154`** (**−6,3×**) |
| **Overall P95 / P99 / Max** | `~4.005–5.383` / `~5.264–5.674 ms` *(ước lượng do lệch nhãn)* | **`1.183,14 ms` / `1.614,26 ms` / `2.447,47 ms`** |
| **Kết quả gate k6 (`p95<500`, `p99<1000`)** | `exit=99` *(FAIL)* | `exit=99` *(vượt ngưỡng độ trễ ở dải ≥ 100 req/s trên WSL2)* |
| **WAL Slot (`debezium_attendance_outbox`)** | `505,19 MB` *(hạ về `135,66 MB` sau nghỉ)* | **`510,41 MB`** (`flush_lag = 144,68 MB`, `active=t`, `WAL_CHECK=OK`) |
| **Kafka Consumer Lag (`p0/p1/p2`)** | `0 / 0 / 0` | **`0 / 0 / 0`** (`390.563` offset tổng) |
| **Redis (`used_memory` / `PENDING`)** | `13,01 MiB` / `0` | **`13,26 MiB` / `0` (`HLEN=0, ZCARD=0`)** |
| **`polling_outbox` (`attendance_checkin_outbox`)** | `2.317` *(không đổi)* | **`2.317` *(không đổi)*** |
| **`dup_user_session` / `dup_present_device`** | `0 / 0` | **`0 / 0`** |
| **`traceId` end-to-end** | Chưa triển khai | **`19.594/19.594` `outbox_events` & `39.188/39.188` `audit_logs` khớp 100%** |

*Đối soát PostgreSQL v2 (`sessions 840..849`): `attempts = 19.594` (`attempts_null = 0`), `present = 19.594`, `outbox_events = 19.594`, `processed_since_v2 = 19.594` (`processed_total = 387.557`), `device_integrity_checks = 19.594` (`1×`), `audit_logs = 39.188` (`2×`), `attendance_history_events = 39.188` (`2×`).*

### 5.2. Bảng chi tiết từng bậc tải — `step-burst-5m` v2

| Bậc tải | Thời lượng | Sent | Lỗi | `503` | Err % | Avg (ms) | P50 (ms) | P95 (ms) | P99 (ms) | Max (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `5rps` | `30s` | `149` | `0` | `0` | `0,00%` | `25,06` | `21,11` | **`40,93`** | `98,33` | `122,27` |
| `10rps` | `30s` | `226` | `0` | `0` | `0,00%` | `19,48` | `16,48` | **`33,14`** | `37,64` | `54,35` |
| `20rps` | `35s` | `525` | `0` | `0` | `0,00%` | `17,31` | `16,22` | **`25,40`** | `33,98` | `61,26` |
| `40rps` | `35s` | `1.050` | `0` | `0` | `0,00%` | `17,96` | `16,87` | **`24,69`** | `31,28` | `47,73` |
| `50rps` | `40s` | `1.800` | `0` | `0` | `0,00%` | `19,45` | `17,85` | **`28,49`** | `38,93` | `101,57` |
| `100rps` | `45s` | `3.376` | `0` | `0` | `0,00%` | `202,70` | `32,42` | **`1.130,76`*** | `1.449,52` | `1.715,87` |
| `150rps` | `45s` | `5.628` | `0` | `0` | `0,00%` | `178,84` | `56,87` | **`816,80`** | `1.156,79` | `1.520,48` |
| `200rps` | `40s` | `6.840` | `0` | `0` | `0,00%` | `432,93` | `202,00` | **`1.478,25`** | `1.943,18` | `2.447,47` |

*\*Phân tích nguyên nhân spike tại `100rps` (từ `docker-stats.csv`, 18 mẫu × 15s): ở mốc `10:10:56` (nằm trong dải `100rps`), toàn bộ dịch vụ trên cùng VM WSL2 đồng loạt tăng đột biến CPU (`postgres = 173,76%`, `kafka = 188,92%`, `connect = 27,63%`, `api1 = 191,89%`), kèm 1 lượt batch `INSERT INTO attendance_history_events` đạt `max_ms = 1.675,32 ms` trong `pg_stat_statements`. Sang `150rps` (khi contention dịu xuống), P95 hạ còn `816,80 ms`.*

### 5.3. Tài nguyên `step-burst-5m` v2 (`docker-stats.csv`, 18 mẫu × 15s)

| Container | Avg CPU (%) | Peak CPU (%) | Peak RAM (MiB) |
|---|---:|---:|---:|
| `postgres` *(4 CPU / 3 GiB)* | `79,14` | `219,67` | `917,1` |
| `kafka` *(single-broker KRaft)* | `33,62` | `227,89` | `297,5` |
| `kafka_connect` *(Debezium)* | `7,22` | `53,23` | `397,9` |
| `backend-api-1 / 2 / 3` | `56,52 / 42,81 / 52,92` | `191,89 / 104,54 / 167,69` | `332,0 / 342,2 / 324,9` |
| `backend-worker` | `27,11` | `80,86` | `405,3` |
| `load-balancer` *(Nginx)* | `4,82` | `20,91` | `31,3` |
| `redis` / `redis-cache` | `9,18 / 2,31` | `22,54 / 6,78` | `17,4 / 14,8` |

### 5.4. Khuyến nghị vận hành từ bài đo v2
- **Giới hạn an toàn WAL slot:** hiện `max_slot_wal_keep_size = -1` (không giới hạn), `max_wal_size = 2GB`, `checkpoint_timeout = 5min` — khi burst mạnh `restart_lag` có thể chạm `~510 MB` (sát ngưỡng cảnh báo `512 MB`). Trên môi trường Linux production nên đặt **`max_slot_wal_keep_size = '4GB'`** (hoặc phù hợp dung lượng ổ NVMe) để tránh đầy đĩa nếu Debezium ngừng kéo dài.
- **Đánh giá trung thực về SLA:** kiến trúc đơn pool + CDC xử lý sạch **100% `19.594 / 19.594` request (`0` lỗi, `0` P2028, `0` duplicate, `100%` `traceId`)** tới đỉnh `200 req/s`; tuy nhiên để khóa SLA `P95 < 500 ms` ở dải burst `100–200 req/s`, cần đo lặp **≥ 3 lượt** với **k6 tách host riêng trên Linux native/NVMe** (loại bỏ tranh chấp CPU giữa k6, PostgreSQL và Kafka trên WSL2).
