-- Tinh chỉnh autovacuum theo từng bảng tăng trưởng nhanh cho PostgreSQL 16+.
-- Lý do: mặc định autovacuum_vacuum_scale_factor = 0.2 buộc bảng ~8,66 triệu dòng
-- (audit_logs, attendance_history_events) phải chờ ~1,73 triệu dead tuples mới chạy.
--
-- Cách áp dụng (chỉ chạy trong giờ thấp điểm hoặc khi khởi tạo cụm mới):
--   psql "$DATABASE_URL" -f infra/docker/postgres/tune-autovacuum-and-partition-plan.sql
--
-- Lưu ý vận hành: theo dõi replication slot WAL (check-cdc-wal.ps1 / check-cdc-health.sh)
-- khi vacuum bảng lớn lần đầu vì VACUUM có thể sinh lượng WAL đáng kể.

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

ALTER TABLE public.processed_events
  SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02);

-- =============================================================================
-- MẪU THAM KHẢO PARTITION THEO THÁNG (KHÔNG TỰ CHẠY TRÊN BẢNG ĐANG CÓ DỮ LIỆU)
-- Áp dụng khi triển khai mới hoặc trong cửa sổ bảo trì dual-write + cutover:
--
-- CREATE TABLE public.attendance_history_events_partitioned (
--   LIKE public.attendance_history_events INCLUDING DEFAULTS INCLUDING CONSTRAINTS
-- ) PARTITION BY RANGE (created_at);
--
-- CREATE TABLE public.attendance_history_events_2027_01
--   PARTITION OF public.attendance_history_events_partitioned
--   FOR VALUES FROM ('2027-01-01') TO ('2027-02-01');
--
-- CREATE TABLE public.audit_logs_partitioned (
--   LIKE public.audit_logs INCLUDING DEFAULTS INCLUDING CONSTRAINTS
-- ) PARTITION BY RANGE (created_at);
--
-- CREATE TABLE public.audit_logs_2027_01
--   PARTITION OF public.audit_logs_partitioned
--   FOR VALUES FROM ('2027-01-01') TO ('2027-02-01');
-- =============================================================================
