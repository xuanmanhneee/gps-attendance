# Triển khai Debezium CDC & Kafka (Môi trường Dev / Staging)

## 1. Tệp cấu hình
- `infra/docker/compose/docker-compose.kafka.yml`: Kafka KRaft single-broker (Dev), script tạo topic (`profile: init`), `kafka-exporter` (`profile: monitoring`).
- `infra/docker/compose/docker-compose.cdc.yml`: Kafka Connect + Debezium (`quay.io/debezium/connect:2.7.3.Final`) gắn cổng `127.0.0.1:8083`.
- `infra/docker/kafka/topics/create-topics.sh`: tạo idempotent 5 topic chuẩn.
- `infra/docker/debezium/connectors/attendance-outbox.json`: cấu hình `PostgresConnector` (`pgoutput`) đọc **duy nhất** `public.outbox_events` bằng `EventRouter` SMT.

> **Cảnh báo:** Cấu hình single-broker trên Windows/Docker Desktop **không** phải bằng chứng High Availability. Production HA cần tối thiểu 3 Kafka brokers trên các failure domain độc lập, `replication.factor=3`, `min.insync.replicas=2`, và Kafka Connect distributed mode.

## 2. Yêu cầu phía PostgreSQL nguồn
Trước khi đăng ký connector, PostgreSQL cần bật logical replication:
- `wal_level = logical`
- `max_replication_slots >= 4`
- `max_wal_senders >= 4`
- User riêng cho Debezium có quyền `REPLICATION` và `SELECT` trên `public.outbox_events`.

## 3. Khởi động Dev (tùy chọn — không ảnh hưởng stack chính)

```powershell
# 1. Khởi động Kafka KRaft
docker compose -f infra/docker/compose/docker-compose.kafka.yml up -d kafka

# 2. Tạo 5 topic chuẩn
docker compose -f infra/docker/compose/docker-compose.kafka.yml --profile init run --rm kafka-init-topics

# 3. Khởi động Kafka Connect (Debezium)
docker compose -f infra/docker/compose/docker-compose.cdc.yml up -d kafka-connect

# 4. (Tùy chọn) Bật Kafka Exporter
docker compose -f infra/docker/compose/docker-compose.kafka.yml --profile monitoring up -d kafka-exporter
```

## 4. Đăng ký & kiểm tra connector (sau khi bảng `public.outbox_events` tồn tại)

Thay các biến môi trường `PG_HOST`, `PG_CDC_USER`, `PG_CDC_PASSWORD`, `PG_DB` trước khi gửi lên `POST http://127.0.0.1:8083/connectors`:

```powershell
curl.exe -sf http://127.0.0.1:8083/connectors/gps-attendance-outbox-connector/status
```

## 5. Theo dõi WAL để tránh đầy ổ đĩa
- Kiểm tra lag replication slot định kỳ (`pg_replication_slots`).
- Nếu connector ngừng quá lâu, WAL sẽ giữ lại cho tới khi slot tiêu thụ xong hoặc được thu hồi — bắt buộc gắn cảnh báo dung lượng đĩa và `pg_wal` trước khi chạy trên Staging/Production.

## 6. Kết quả kiểm chứng Shadow Consumption thực tế (`2026-12-27`)
- Migration `20261228030000_cdc_outbox_and_processed_events`: đã áp dụng lên `gps_attendance_loadtest` (`48/48` migrations, không đụng `attendance_checkin_outbox`).
- PostgreSQL perf: `wal_level = logical`, `max_replication_slots = 10`, `max_wal_senders = 10`.
- Kafka KRaft (`apache/kafka:3.9.0`): **`Healthy`**, đã tạo đủ 6 topic (`attendance.events`, `attendance.audit`, `attendance.notifications`, `attendance.analytics`, `attendance.dlq`, `__debezium-heartbeat.gps_attendance`).
- Debezium Connect (`quay.io/debezium/connect:2.7.3.Final`): **`Healthy`**, connector `gps-attendance-outbox-connector` đạt `connector=RUNNING`, `task0=RUNNING`.
- Chạy `infra/scripts/performance/verify-cdc-shadow.ps1` → **`CDC_SHADOW_VERIFY=PASS` (`SHADOW_EXIT=0`)**:
  - Chèn event `8d55ac32-cad3-4343-9e0d-c4af8012220b` vào `public.outbox_events` → nhận lại nguyên vẹn trên topic `attendance.events` qua `EventRouter` SMT.
  - Replay vào `public.processed_events` 2 lần (`ON CONFLICT DO NOTHING`) → `PROCESSED_COUNT = 1`.
  - Replication slot `debezium_attendance_outbox`: `active = t`, `retained_wal = 9246 kB`.
- **Lưu ý nhỏ:** khi tắt `auto.create.topics`, phải tạo sẵn `__debezium-heartbeat.gps_attendance` (đã thêm vào `create-topics.sh`). Nếu consumer muốn payload JSON phẳng không có envelope `{ schema, payload }`, đặt `"value.converter.schemas.enable": "false"` trực tiếp trên connector config.
- **Phạm vi:** kiểm chứng này chạy trên **single-broker KRaft Dev/WSL2** — chưa chạy Comparative Benchmark tốc độ CDC vs. Polling và không đại diện cho HA Production.

## 7. Triển khai Production HA (Linux native / NVMe, 3 Brokers)
- **Tệp compose HA:** `infra/docker/compose/docker-compose.kafka.prod.yml` (`kafka-1`, `kafka-2`, `kafka-3` KRaft quorum, `RF=3`, `min.insync.replicas=2`, `unclean.leader.election.enable=false`, Debezium Connect distributed `replicas=2`, `kafka-exporter`).
- **Tệp alert Prometheus:** `infra/monitoring/alerts/cdc-alerts.yml` (cảnh báo broker down, Kafka consumer lag, replication slot inactive/WAL > 512MB/1GB, outbox backlog/DLQ, Redis memory > 80%).
- **Script kiểm tra Linux native (cron/systemd/k8s CronJob):** `infra/scripts/health-check/check-cdc-health.sh` (kiểm tra đồng thời connector Debezium, replication slot WAL và consumer group lag; hỗ trợ `ALERT_WEBHOOK_URL`).

```bash
# 1. Tạo Cluster ID duy nhất (chạy 1 lần)
export KAFKA_CLUSTER_ID="$(docker run --rm apache/kafka:3.9.0 /opt/kafka/bin/kafka-storage.sh random-uuid)"

# 2. Khởi chạy 3-broker HA + Debezium distributed + Kafka Exporter
docker compose -f infra/docker/compose/docker-compose.kafka.prod.yml up -d kafka-1 kafka-2 kafka-3 kafka-connect kafka-exporter

# 3. Tạo 6 topic với 12 partitions, RF=3, min.insync.replicas=2
docker compose -f infra/docker/compose/docker-compose.kafka.prod.yml --profile init run --rm kafka-init-topics

# 4. Gắn cron kiểm tra mỗi 2 phút trên Linux host
# */2 * * * * ALERT_WEBHOOK_URL="https://..." /opt/gps-attendance/infra/scripts/health-check/check-cdc-health.sh
```

Thêm vào cấu hình Prometheus production:
```yaml
rule_files:
  - /etc/prometheus/alerts/cdc-alerts.yml

scrape_configs:
  - job_name: kafka-exporter
    static_configs:
      - targets: ['kafka-exporter:9308']
```
