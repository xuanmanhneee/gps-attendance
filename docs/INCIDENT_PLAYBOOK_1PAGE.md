# Playbook Xử lý Sự cố 1 Trang — GPS Smart Attendance DLU

> Dùng cho người trực vận hành trong giờ điểm danh. **Luôn kiểm tra trạng thái trước khi chạy lệnh khôi phục.**

## 1. Kafka Consumer Lag tăng cao (`> 500` warning / `> 5.000` critical)
- **Kiểm tra nhanh:**
  ```bash
  docker exec gps_attendance_kafka /opt/kafka/bin/kafka-consumer-groups.sh \
    --bootstrap-server 127.0.0.1:9092 --describe --group attendance-evidence-consumer
  docker logs --tail 50 gps-attendance-perf-backend-worker-1
  ```
- **Khôi phục:**
  1. Nếu worker crash/treo: `docker restart gps-attendance-perf-backend-worker-1` (idempotent qua `processed_events`, không tạo trùng).
  2. Nếu PostgreSQL chậm/chạm trần CPU: kiểm tra `pg_stat_activity`, tạm giảm polling/export nặng, hoặc tăng replica worker theo số partition (`3`–`12`).
  3. **Xác nhận:** lag giảm liên tục về `0` trên mọi partition.

## 2. WAL Slot Debezium phình lớn / `slot_inactive` (`> 512 MB` warn / `> 1 GB` crit)
- **Kiểm tra nhanh:**
  ```bash
  ./infra/scripts/health-check/check-cdc-health.sh
  # hoặc Windows: ./infra/scripts/health-check/check-cdc-wal.ps1
  curl -sf http://127.0.0.1:8083/connectors/gps-attendance-outbox-connector/status
  ```
- **Khôi phục:**
  1. Nếu `task 0` ở trạng thái `FAILED` (thường sau khi PostgreSQL restart):
     ```bash
     curl -X POST -H 'Content-Type: application/json' \
       http://127.0.0.1:8083/connectors/gps-attendance-outbox-connector/tasks/0/restart
     ```
  2. Nếu container Connect dừng: `docker start gps_attendance_kafka_connect` → đợi Debezium bắt kịp WAL (`0` mất event).
  3. **Tuyệt đối không** xóa replication slot khi chưa chấp nhận mất CDC events chưa đọc.

## 3. Redis đầy bộ nhớ / lỗi `OOM command not allowed` (`> 80% maxmemory`)
- **Kiểm tra nhanh:**
  ```bash
  docker exec gps-attendance-perf-redis-1 redis-cli INFO memory | grep -E "used_memory_human|maxmemory_human"
  docker exec gps-attendance-perf-redis-1 redis-cli HLEN attendance:attempts:pending
  ```
- **Khôi phục:**
  1. Xác nhận API đang chạy bản mới (`INCREMENT_ATTEMPT_COUNT_SCRIPT` — trong chế độ CDC `HLEN attendance:attempts:pending` phải bằng `0`).
  2. Kiểm tra key rác/không TTL bằng `redis-cli --bigkeys`.
  3. Tăng `maxmemory` tạm thời trên prod (hoặc xóa đúng key tạm của session đã đóng — **không chạy `FLUSHALL` ở production!**).

## 4. Lỗi HTTP `429` tăng đột biến trên Wi-Fi giảng đường
- **Kiểm tra nhanh:**
  - Xem alert `ApiRateLimitSpike429` trên Grafana/Prometheus hoặc đếm log Nginx `429`.
  - Xác nhận header `X-Forwarded-For` và `TRUSTED_PROXY_CIDRS` đúng subnet proxy (tránh gom toàn bộ sinh viên thành 1 IP).
- **Khôi phục:**
  1. Kiểm tra cấu hình `DeviceRateLimitGuard` (đảm bảo trần NAT `ip >= 600/60s` trên Redis).
  2. Nới `limit_req` biên (`firewall-edge.conf`) nếu burst đầu giờ vượt `200`.
  3. Nếu do 1 tài khoản/thiết bị spam thật → giữ nguyên chặn ở bucket `login:account_ip` / `device`.

## 5. Sinh viên không quét được QR / không qua được bước điểm danh
- **Kiểm tra nhanh:**
  - Đèn/độ sáng máy chiếu & khoảng cách camera; xác nhận giờ hệ thống trên điện thoại không lệch quá `30s`.
  - Kiểm tra `ATTENDANCE_QR_SECRET` giống nhau trên **tất cả** replica API (lệch secret giữa 2 replica sẽ khiến QR verify trượt 50%).
- **Khôi phục:**
  1. Nếu lệch secret → đồng bộ env secret và rolling restart API.
  2. Nếu mất mạng chập chờn → app tự retry (exponential backoff + giữ nguyên `Idempotency-Key`); sinh viên bấm lại không gây trùng.
  3. Phương án dự phòng lớp học: giảng viên mở chế độ điểm danh **GPS/BLE** hoặc duyệt thủ công các bản ghi `REVIEW`.

## Liên hệ & Quy tắc vàng
- Không xóa volume PostgreSQL / Redis khi đang có sự cố.
- Mọi thay đổi thủ công phải ghi lại thời gian, `traceId` / `sessionId` và lý do vào nhật ký vận hành.
