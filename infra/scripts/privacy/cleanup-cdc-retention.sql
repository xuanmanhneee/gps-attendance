-- Dọn dẹp định kỳ bảng CDC (outbox_events, processed_events) quá hạn lưu trữ.
-- An toàn chạy theo cron hàng tuần/cuối tháng sau khi đã xác nhận Kafka consumer lag = 0
-- và Debezium Connect đang ở trạng thái RUNNING.
--
-- Cách chạy (mặc định giữ 30 ngày):
--   psql "$DATABASE_URL" -v retention_days=30 -f infra/scripts/privacy/cleanup-cdc-retention.sql
--
-- Khuyến nghị mở rộng khi dữ liệu lớn:
--   Partition theo tháng (RANGE on created_at) cho public.audit_logs và
--   public.attendance_history_events để giữ index nhỏ và truy vấn /students/:id/history ổn định.

\if :{?retention_days}
\else
  \set retention_days 30
\endif

\echo '=== [1/3] Xem trước số dòng CDC quá hạn (retention_days = ' :retention_days ') ==='
SELECT
  (SELECT COUNT(*)
     FROM public.outbox_events
    WHERE created_at < NOW() - make_interval(days => :retention_days)
  ) AS outbox_events_to_delete,
  (SELECT COUNT(*)
     FROM public.processed_events
    WHERE processed_at < NOW() - make_interval(days => :retention_days)
  ) AS processed_events_to_delete;

BEGIN;

\echo '=== [2/3] Xóa outbox_events cũ đã phát qua WAL ==='
DELETE FROM public.outbox_events
 WHERE created_at < NOW() - make_interval(days => :retention_days);

\echo '=== [3/3] Xóa processed_events cũ ngoài cửa sổ replay ==='
DELETE FROM public.processed_events
 WHERE processed_at < NOW() - make_interval(days => :retention_days);

COMMIT;
