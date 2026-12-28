# Checklist các điểm chưa chứng minh & Quy trình nghiệm thu trước Production

> Tài liệu này ghi nhận **trung thực** các hạng mục chưa được chứng minh trên môi trường dev/WSL2 và cung cấp công cụ tái lập để kiểm chứng khi lên Linux native / thiết bị thật.

## 1. Giải thích `dropped_iterations = 172` (`0,096%`) ở bài Soak 30 phút (CDC E2E v2)
- **Nguyên nhân:** 1 nhịp nghẽn ngắn (`max = 2,93s`) trên WSL2 dùng chung máy làm k6 tăng tạm VUs `100 → 113`, bỏ lỡ `172 / 180.000` iteration (`0,096%`) nên `k6` báo `exit=99` trên 2 ngưỡng tuyệt đối (`check_in_sent >= 180000` và `dropped_iterations == 0`).
- **Đã đạt:** `checks = 100,00%`, `http_req_failed = 0,00%`, `0` OOM, `0` `503`, `0` timeout, `P95 = 33,31 ms`, `P99 = 49,88 ms`, `LAG = 0 / 0 / 0`.
- **Cách khóa sạch `dropped_iterations = 0`:** chạy lại bài `rate.js` (`100 req/s × 1800s`) trên host Linux native/NVMe cô lập (không chạy song song tác vụ desktop/WSL2), hoặc đặt `PRE_ALLOCATED_VUS=150` để tránh độ trễ cấp phát VU khi có spike ngắn.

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

## 3. Các luồng tải ngoài Check-in / CDC
| Luồng | Trạng thái hiện tại | Script sẵn có | Lưu ý trung thực |
|---|---|---|---|
| **Auth Storm** (`login` / `refresh` / `logout`) | **Chưa đo live** *(Docker Desktop đang tắt sau restart)* | `server/attendance/perf/auth-storm.js` | Fixture dùng `bcrypt` cost `4`; cần đo bổ sung với cost production (`10–12`) để đánh giá CPU thật |
| **Read API & Admin** (`/users/me`, `/attendance-sessions`, `/records/*`, `/history`) | Có kịch bản `read-api.js`, đã chạy gộp ở `Mixed 1.200` (`1.621/1.621` PASS), **chưa tách benchmark dài** | `server/attendance/perf/read-api.js` | Chạy riêng với `LOAD_DURATION=10m` trước các đợt cao điểm xem lịch sử/báo cáo |
| **Module quản trị/tích hợp ít dùng** (import Excel, báo cáo, CRUD phòng/tòa nhà, reset mật khẩu) | Chưa load test | — | Không thuộc đường nóng check-in; kiểm thử chức năng + timeout/pagination cơ bản là đủ |

Lệnh chạy sau khi mở Docker Desktop (chạy tách riêng):
```powershell
# Auth Storm (30 req/s x 30s)
$env:K6_SCRIPT='auth-storm.js'; $env:AUTH_RATE_PER_SEC='30'; $env:AUTH_DURATION_SECONDS='30'; $env:PERF_RESULTS_DIR='./.perf-results/auth-storm'
docker compose -f docker-compose.perf.yml -f docker-compose.perf.cdc.yml run --rm --no-deps load

# Read API tách riêng (20 participant VUs + 5 admin VUs x 60s)
$env:K6_SCRIPT='read-api.js'; $env:LOAD_DURATION='60s'; $env:PERF_RESULTS_DIR='./.perf-results/read-api'
docker compose -f docker-compose.perf.yml -f docker-compose.perf.cdc.yml run --rm --no-deps load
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
