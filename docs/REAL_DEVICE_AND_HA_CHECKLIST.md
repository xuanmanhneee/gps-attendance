# Checklist các điểm chưa chứng minh & Quy trình nghiệm thu trước Production

> Tài liệu này ghi nhận **trung thực** các hạng mục chưa được chứng minh trên môi trường dev/WSL2 và cung cấp công cụ tái lập để kiểm chứng khi lên Linux native / thiết bị thật.

## 1. Giải thích `dropped_iterations = 172` (`0,096%`) ở bài Soak 30 phút (CDC E2E v2)
- **Nguyên nhân:** 1 nhịp nghẽn ngắn (`max = 2,93s`) trên WSL2 dùng chung máy làm k6 tăng tạm VUs `100 → 113`, bỏ lỡ `172 / 180.000` iteration (`0,096%`) nên `k6` báo `exit=99` trên 2 ngưỡng tuyệt đối (`check_in_sent >= 180000` và `dropped_iterations == 0`).
- **Đã đạt:** `checks = 100,00%`, `http_req_failed = 0,00%`, `0` OOM, `0` `503`, `0` timeout, `P95 = 33,31 ms`, `P99 = 49,88 ms`, `LAG = 0 / 0 / 0`.
- **Cách khóa sạch `dropped_iterations = 0`:** chạy lại bài `rate.js` (`100 req/s × 1800s`) trên host Linux native/NVMe cô lập (không chạy song song tác vụ desktop/WSL2), hoặc đặt `PRE_ALLOCATED_VUS=150` kèm **`DISCARD_RESPONSE_BODIES=true`** (giảm RAM/CPU cho k6 khi chạy bài soak dài).

### Quy tắc cô lập & chuẩn bị tải (ĐÃ HOÀN TẤT)
- [x] **Cô lập DB/volume performance riêng:** toàn bộ script perf dùng project `gps-attendance-perf`, DB `gps_attendance_loadtest`, volume `gps-attendance-perf_perf_postgres` / `perf_redis` / `perf_data`, và `assertLoadTestModeAllowed()` chặn cứng chạy `LOAD_TEST_MODE=true` trên DB khác hoặc `NODE_ENV=production`.
- [x] **Cấu hình `discardResponseBodies` chọn lọc trong k6:** [rate.js](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/server/attendance/perf/rate.js) hỗ trợ biến môi trường `DISCARD_RESPONSE_BODIES=true` (mặc định `false` để vẫn verify JSON ở bài Smoke/Write/Race, bật `true` ở bài Soak dài để giảm RAM/CPU cho load generator).
- [x] **Playbook xử lý sự cố 1 trang:** [INCIDENT_PLAYBOOK_1PAGE.md](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/docs/INCIDENT_PLAYBOOK_1PAGE.md).

## 2. Diễn tập Production HA (3 Kafka Brokers, `RF=3`, Debezium Distributed)
- **Trạng thái hiện tại:** [docker-compose.kafka.prod.yml](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/infra/docker/compose/docker-compose.kafka.prod.yml) đã pass `docker compose config --quiet` (cú pháp hợp lệ), **chưa** triển khai & diễn tập failover trên 3 host Linux native/NVMe độc lập.
- **Công cụ đã chuẩn bị sẵn:**
  - `infra/scripts/performance/kafka-ha-failover-drill.sh`: tự động tắt `kafka-2`, ghi `50` message với `acks=all` (`min.insync.replicas=2`), xác nhận đọc đủ `50/50`, bật lại `kafka-2` và kiểm tra ISR hồi phục về `3/3`.
  - `infra/scripts/health-check/check-cdc-health.sh`: cron 2 phút kiểm tra connector Debezium, WAL slot PostgreSQL và Kafka consumer lag kèm `ALERT_WEBHOOK_URL`.
  - `infra/monitoring/alerts/cdc-alerts.yml`: bộ alert Prometheus.
- **Tiêu chí đạt trên Staging/Prod:**
  1. `KAFKA_HA_DRILL=PASS` (`50/50` message, `0` mất, ISR tự phục hồi `2 → 3`).
  2. Tắt 1/2 worker Debezium Connect → task tự rebalance sang worker còn lại, `check-cdc-health.sh` phục hồi `OK`.
  3. Diễn tập ngắt mạng/dừng Debezium Connect → `CdcReplicationSlotInactive` và `WAL_CHECK=CRITICAL` nổ cảnh báo đúng ngưỡng.

## 3. Các luồng tải ngoài Check-in / CDC *(đã đo live ngày `2026-12-28`)*
| Luồng | Trạng thái hiện tại | Kết quả đo thực tế | Lưu ý trung thực |
|---|---|---|---|
| **Auth Storm** (`login` / `refresh` / `logout`) | **Đã đo live** (`auth-storm.js` + probe E2E sau khi bổ sung `REFRESH_TOKEN_SECRET` vào `docker-compose.perf.yml`) | Probe đơn: **`login 121,1 ms`**, **`refresh 83,6 ms`** (`rotated=true`), **`logout 55,7 ms`** · Burst `15 req/s × 10s`: **`14/14` luồng vượt throttle PASS** (`refreshFailRate=0%`), `135` req bị `@Throttle(5/60s)` chặn **`429`** ở `P50 = 6,24 ms` (`login P95 = 651,92 ms`, `refresh P95 = 968,75 ms` khi chạy song song `read-api.js`) | Fixture dùng `bcrypt` cost `4` (production cost `10`). Ngoài ra `@Throttle(5/60s)` ghi đè global limit của `LOAD_TEST_MODE=true` và **đếm theo IP + từng replica**, nên trên Wi-Fi NAT trường đại học có thể chặn nhầm sinh viên đăng nhập cùng lúc — cần đổi sang khóa theo account/device hoặc chia sẻ store Redis trước production |
| **Read API & Admin** (`/users/me`, `/attendance-sessions`, `/records/*`, `/history`) | **Đã đo live (`READ_API_EXIT=0`)** (`20` participant VUs + `5` admin VUs × `60s`) | **`4.991 / 4.991` checks PASS (`100,00%`)**, **`0,00%` lỗi**, `80,45 req/s`, **`489 MB` (`7,9 MB/s`)**, HTTP **`avg = 56,36 ms` · `P50 = 27,65 ms` · `P95 = 192,01 ms` · `P99 = 681,72 ms`** | Chi tiết P95 từng endpoint bên dưới; đạt tốt khi đứng riêng nhưng cần đo lại với dữ liệu nhiều năm |
| **Module quản trị/tích hợp ít dùng** (import Excel, báo cáo, CRUD phòng/tòa nhà, reset mật khẩu) | Chưa load test | — | Không thuộc đường nóng check-in; kiểm thử chức năng + timeout/pagination cơ bản là đủ |

### Chi tiết `read-api.js` (`20` participant + `5` admin VUs × `60s`, `sessionId=829`)
| Endpoint | Lượt gọi | Lỗi | Avg | P50 | **P95** | P99 | Max |
|---|---:|---:|---:|---:|---:|---:|---:|
| `GET /v0/users/me` | `943` | `0%` | `22,81 ms` | `7,97 ms` | **`69,11 ms`** | `216,86 ms` | `695,12 ms` |
| `GET /v0/attendance/records/events/mine` | `943` | `0%` | `36,99 ms` | `17,32 ms` | **`140,62 ms`** | `301,82 ms` | `922,74 ms` |
| `GET /v0/attendance-sessions/me` | `943` | `0%` | `66,99 ms` | `27,65 ms` | **`207,97 ms`** | `874,24 ms` | `1.356,48 ms` |
| `GET /v0/attendance/records/summary` | `943` | `0%` | `72,75 ms` | `35,71 ms` | **`235,88 ms`** | `829,84 ms` | `954,53 ms` |
| `GET /v0/attendance/records/mine` | `943` | `0%` | `70,14 ms` | `38,88 ms` | **`242,65 ms`** | `647,44 ms` | `1.044,36 ms` |
| `GET /v0/attendance-sessions` *(admin)* | `138` | `0%` | `70,06 ms` | `38,05 ms` | **`239,61 ms`** | `484,96 ms` | `681,61 ms` |
| `GET /v0/attendance/records/students/:id/history` *(admin)* | `138` | `0%` | `125,56 ms` | `48,61 ms` | **`372,73 ms`** | `1.367,76 ms` | `1.485,84 ms` |

### 2 rủi ro thực tế từ Auth Storm — **ĐÃ XỬ LÝ & ĐO LẠI NGÀY `2026-12-28`**
1. **Rate-limit login theo Redis dùng chung (chống khóa nhầm Wi-Fi NAT):**
   - Đã bổ sung `REFRESH_TOKEN_SECRET` vào `docker-compose.perf.yml`.
   - Đã gỡ `@Throttle({ default: { limit: 5, ttl: 60000 } })` khỏi `UserAuthController` (`login`, `google`) và `AdminAuthController` (`login`, `google`).
   - Đã nâng cấp `DeviceRateLimitGuard` (dùng `RateLimitService` trên **Redis chung toàn cụm**) khi nhận request login:
     - `login:account_ip:<username>:<ip>`: **`10 req / 60s`** (chống brute-force 1 tài khoản dù qua nhiều replica).
     - `device:<deviceId>`: **`30 req / 60s`**.
     - `ip:<ip>`: nâng trần NAT tối thiểu **`600 req / 60s`** cho mạng Wi-Fi trường đại học.
   - Đã thêm test hồi quy (`device-rate-limit.guard.spec.ts`: `6/6` PASS, `BE_BUILD_TSC=0`) và rebuild `backend-api` ×3.
2. **Đo lại Auth Storm cô lập với `bcrypt` cost `10` thật (`600` tài khoản `$2a$10$`, `3` replica API):**

| Tải (`auth-storm.js`, `bcrypt` cost `10`) | Completed | Lỗi | Dropped | **`login P95`** | **`refresh P95`** | Kết quả |
|---|---:|---:|---:|---:|---:|---|
| **`10 req/s × 30s`** | **`300 / 300`** | `0,00%` | `0` | **`100,32 ms`** | **`21,39 ms`** | **PASS (`EXIT=0`)** |
| **`20 req/s × 20s`** | **`401 / 401`** | `0,00%` | `0` | **`221,93 ms`** | **`73,68 ms`** | **PASS (`EXIT=0`)** |
| **`40 req/s × 15s`** | `518 / 518` | `0,00%` | `83` | `2.134,81 ms` | `1.828,29 ms` | Bão hòa (~`32/s` thực tế) |

- **Công thức sizing Production:** `bcryptjs` chạy thuần JS trên event loop → mỗi replica đạt trần **`~10–11 login/s`** ở cost `10` (`3` replica bão hòa ở `~32 login/s`). An toàn ở 70% tải → **`ceil(peak_login_rps / 7)`** API replicas (ví dụ `1.200` login/phút = `20/s` chỉ cần `3` replica; nếu cần `100 login/s` nên nâng lên `15` replica hoặc chuyển sang native `bcrypt`/`argon2id` chạy trên worker thread).

Lệnh tái lập khi cần:
```powershell
# Chuẩn bị fixture bcrypt cost 10
$env:LOAD_BCRYPT_ROUNDS='10'; $env:LOAD_USERS='600'; $env:LOAD_SESSIONS='1'
docker compose -f docker-compose.perf.yml -f docker-compose.perf.cdc.yml run --rm --no-deps prepare

# Auth Storm cô lập (20 req/s x 20s)
$env:K6_SCRIPT='auth-storm.js'; $env:PERF_RESULTS_DIR='./.perf-results/auth-storm-b10-r20'
docker compose -f docker-compose.perf.yml -f docker-compose.perf.cdc.yml run --rm --no-deps -e AUTH_RATE_PER_SEC=20 -e AUTH_DURATION_SECONDS=20 -e AUTH_LOGIN_P95_MS=1000 -e AUTH_REFRESH_P95_MS=500 load

# Read API tách riêng (20 participant VUs + 5 admin VUs x 60s)
$env:K6_SCRIPT='read-api.js'; $env:PERF_RESULTS_DIR='./.perf-results/read-api'
docker compose -f docker-compose.perf.yml -f docker-compose.perf.cdc.yml run --rm --no-deps -e LOAD_DURATION=60s -e MIXED_READ_API_VUS=20 -e MIXED_ADMIN_READ_VUS=5 load
```

## 4. Checklist kiểm thử thiết bị thật (cần điện thoại & beacon vật lý)
> Phần này **không thể** tự động hóa hoàn toàn trên server/WSL2; cần ít nhất `1` Android và `1` iOS ngoài hiện trường.

- **GPS & Geofence:**
  - Trong phòng học (mái bê tông), hành lang, sân trường và ngoài bán kính (`> radius + sai số`).
  - Bật ứng dụng giả lập vị trí (Fake GPS trên Android) → xác nhận hệ thống gắn cờ `isMockLocation` / `REJECTED` hoặc `REVIEW`.
- **BLE Beacon (đa tầng):**
  - Đo RSSI thực tế trên tầng mục tiêu và tầng liền kề (trên/dưới 1 tầng) ở khoảng cách `1m / 5m / 10m` để hiệu chỉnh ngưỡng `-75 dBm`.
  - Trường hợp tắt Bluetooth hoặc cấp quyền bị từ chối ở chế độ `OPTIONAL` vs `REQUIRED`.
- **QR / Camera:**
  - Quét QR xoay vòng (tốc độ lấy nét, thiếu sáng, màn hình độ sáng thấp, QR hết hạn vừa đổi mã).
- **Mạng & Idempotency:**
  - Chuyển đổi Wi-Fi ↔ 4G ngay khi bấm điểm danh.
  - Bấm nhanh liên tiếp hoặc mất mạng rồi retry → xác nhận dùng lại `Idempotency-Key`, chỉ tạo `1` bản ghi `present` duy nhất.
- **Bảo mật thiết bị:**
  - Kiểm chứng Play Integrity (Android) và App Attest (iOS) trên bản build release (không phải Expo Go/dev client).
  - Đổi máy cùng tài khoản và đăng nhập 2 tài khoản cùng 1 máy → xác nhận bị chặn đúng mã lỗi.
