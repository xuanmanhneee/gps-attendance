# Runbook Vận hành Dài hạn: Distributed Tracing (OpenTelemetry) & Diễn tập DR (RPO/RTO)

## 1. Hợp đồng lan truyền `traceId` → OpenTelemetry (`traceparent`)

Trạng thái hiện tại (đã kiểm chứng trên `step-burst-5m` v2):
- API gắn `X-Request-ID` (`registerRequestIdHook`) → đưa vào `metadata.traceId` của giao dịch check-in.
- `outbox_events.payload.metadata.traceId` khớp **`19.594 / 19.594` (`100%`)**.
- Debezium CDC → Kafka → `KafkaAttendanceConsumerService` → `audit_logs.metadata.metadata.traceId` khớp **`39.188 / 39.188` (`100%`)**, đồng thời log cảnh báo batch chậm (`CDC_CONSUMER_SLOW_BATCH_MS`, mặc định `500 ms`) in kèm `sampleTraceIds`.
- `KafkaAttendanceConsumerService.parseKafkaMessages()` đã hỗ trợ đọc dự phòng header Kafka `traceId`, `x-trace-id`, và chuẩn **W3C `traceparent`** (`00-<32hex traceId>-<16hex spanId>-<flags>`).

Lộ trình hoàn thiện OpenTelemetry spans (khi bật collector trên staging/prod):
1. Khởi tạo `@opentelemetry/sdk-node` + OTLP exporter (`OTEL_EXPORTER_OTLP_ENDPOINT`) trong entrypoint API và worker.
2. Ánh xạ `traceparent` vào span root của HTTP check-in, gắn `traceId` vào header của `outbox_events` / Debezium SMT (`transforms.outbox.table.fields.additional.placement=traceparent:header:traceparent`).
3. Trong `KafkaAttendanceConsumerService`, tạo consumer span con từ header `traceparent` để nối liền mạch `HTTP → PG COMMIT → Debezium WAL → Kafka → Worker PG Evidence`.
4. Theo dõi panel slow batch (`durationMs >= 500 ms`) và `attendance_history_events` cùng `CDC_EVIDENCE_INSERT_CHUNK_SIZE` (mặc định `200` events / `400` dòng mỗi câu `INSERT`).
5. Alert khuyến nghị gắn kèm trên Grafana/Alertmanager/Loki:
   - `CdcReplicationSlotFlushLagWarning` (`> 256 MiB`) / `CdcReplicationSlotFlushLagCritical` (`> 512 MiB`) / `CdcReplicationSlotWalLost` trong `infra/monitoring/alerts/cdc-alerts.yml`.
   - Log-based alert (Loki/ELK) khớp chuỗi `Slow CDC evidence batch:` từ `backend-worker` khi vượt `CDC_CONSUMER_SLOW_BATCH_MS` (`500 ms`), kèm lọc tuyệt đối không xuất PII/secret (`Authorization`, `password`, token, tọa độ thô trong span attributes).

## 2. Preflight bắt buộc trước mỗi lượt benchmark / deploy

| Hạng mục | Cấu hình chuẩn | Lý do |
|---|---|---|
| `max_slot_wal_keep_size` | **`4GB`** *(Compose perf & Linux prod)* | Ngăn replication slot vô hạn (`-1`) làm đầy ổ đĩa nếu Debezium ngừng kéo dài |
| `shm_size` (Docker PG) | **`256m`** *(đã cập nhật `docker-compose.perf.yml`)* | Mặc định `64m` làm lỗi `VACUUM ANALYZE` (`could not resize shared memory segment: No space left on device`) |
| `WAL_CHECK` | `retained < 512 MB`, `active = t`, `wal_status = reserved` | Chạy `check-cdc-wal.ps1` (Windows) hoặc `check-cdc-health.sh` (Linux) trước mỗi lượt đo |
| Chạy lặp SLA Linux | `infra/scripts/performance/run-step-burst-repeat.sh` | Tách k6 sang host riêng, lặp ≥ 3 lượt, giữ cứng gate `dropped_iterations == 0`, `P95 < 500 ms`, `P99 < 1000 ms` |

## 3. Diễn tập Backup / Restore (DR Drill) đo RPO/RTO

Script: [`infra/scripts/health-check/dr-restore-drill.sh`](../infra/scripts/health-check/dr-restore-drill.sh) (mặc định `--dry-run`, từ chối nếu `SOURCE_PG_URL == TARGET_PG_URL`).

Quy trình diễn tập trên cụm tách biệt:
1. Chuẩn bị 1 database tạm rỗng (`TARGET_PG_URL`) trên máy/cluster DR.
2. Chạy thử kiểm tra lệnh:
   ```bash
   SOURCE_PG_URL="postgresql://..." TARGET_PG_URL="postgresql://.../dr_drill_tmp" \
     bash infra/scripts/health-check/dr-restore-drill.sh
   ```
3. Chạy thật với `--execute`:
   ```bash
   SOURCE_PG_URL="postgresql://..." TARGET_PG_URL="postgresql://.../dr_drill_tmp" \
     bash infra/scripts/health-check/dr-restore-drill.sh --execute
   ```
4. Ghi nhận `backup_size`, `dump_duration_sec`, **`rto_restore_duration_sec`** và xác nhận `DR_DRILL_RESULT=PASS` (khớp số dòng trên 5 bảng: `attendance_records`, `attendance_attempts`, `outbox_events`, `processed_events`, `audit_logs`).
5. **RPO mục tiêu:** phụ thuộc lịch `pg_dump` / WAL archiving (PITR). Với `pg_dump` hàng ngày, RPO tối đa là `24 giờ`; để đạt RPO `< 5 phút` trên Production cần bật `archive_mode = on` + `pgBackRest` / `WAL-G` lưu off-host mã hóa.

## 4. Kế hoạch Retention, Partitioning & Tinh chỉnh `autovacuum` (từ số đo thực tế)

Số đo trên DB perf (`14 GB`, sau `VACUUM (PARALLEL 0, ANALYZE)`):
- **`attendance_history_events`** (`8,66 triệu` dòng, heap `1.169 MB`, index `1.553 MB`):
  - `attendance_history_events_source_key_key` (**UNIQUE**, tiền tố UUID ngẫu nhiên): **`736 MB`** (`47,4%` tổng index — nguồn gây phân mảnh B-tree chính).
  - `user_id_created_at_idx`: `256 MB` · `session_id_user_id_created_at_idx`: `207 MB` · `pkey`: `186 MB` · `attempt_id_idx`: `169 MB`.
  - **Không tự ý drop index** khi chưa đối chiếu query thực tế trên production (ví dụ `/students/:id/history` dùng `user_id_created_at_idx`).
- **`outbox_events`** (`392.565` dòng, `557 MB`, `dead_tup = 0`, `vacuum_count = 1`): dọn định kỳ bằng [`infra/scripts/privacy/cleanup-cdc-retention.sql`](../infra/scripts/privacy/cleanup-cdc-retention.sql) (mặc định `retention_days=30`, chỉ chạy sau khi xác nhận `LAG = 0` và Debezium `RUNNING`).
- **Partitioning khuyến nghị cho Production:** tách partition theo tháng (`RANGE (created_at)`) cho `public.audit_logs` (`4.813 MB`) và `public.attendance_history_events` (`2.722 MB`) để thu nhỏ index nóng và drop/archive theo tháng thay vì `DELETE` hàng loạt sinh WAL.
- **Tinh chỉnh `autovacuum` theo bảng (mẫu áp dụng trên Production sau khi kiểm tra tài nguyên đĩa/CPU):**
  ```sql
  ALTER TABLE public.attendance_records
    SET (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.01);
  ALTER TABLE public.attendance_attempts
    SET (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.01);
  ALTER TABLE public.attendance_history_events
    SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02);
  ALTER TABLE public.audit_logs
    SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02);
  ALTER TABLE public.outbox_events
    SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02);
  ```
  *(Mặc định `0.2` khiến bảng `8,66M` dòng phải chờ `~1,73M` dead tuples mới kích hoạt autovacuum. Trên container Docker perf luôn giữ `shm_size: 256m`.)*
