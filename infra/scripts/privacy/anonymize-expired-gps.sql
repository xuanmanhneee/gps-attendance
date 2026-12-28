-- Ẩn danh hóa tọa độ GPS chi tiết sau khi kết thúc học kỳ / vượt quá thời hạn lưu trữ.
-- Bảo toàn nguyên vẹn kết quả điểm danh học vụ (status, checked_in_at, distance_meters)
-- và tôn trọng tính append-only của audit_logs / attendance_history_events.
--
-- Cách chạy (mặc định lưu trữ 180 ngày):
--   psql "$DATABASE_URL" -v retention_days=180 -f infra/scripts/privacy/anonymize-expired-gps.sql
--
-- Lưu ý schema:
--   - attendance_records.{latitude, longitude, accuracy}: nullable -> đặt NULL.
--   - attendance_attempts.{latitude, longitude, accuracy}: NOT NULL -> đặt 0.

\if :{?retention_days}
\else
  \set retention_days 180
\endif

\echo '=== [1/3] Xem trước số bản ghi GPS quá hạn (retention_days = ' :retention_days ') ==='
SELECT
  (SELECT COUNT(*)
     FROM public.attendance_records
    WHERE created_at < NOW() - make_interval(days => :retention_days)
      AND (latitude IS NOT NULL OR longitude IS NOT NULL OR accuracy IS NOT NULL)
  ) AS records_to_anonymize,
  (SELECT COUNT(*)
     FROM public.attendance_attempts
    WHERE created_at < NOW() - make_interval(days => :retention_days)
      AND (latitude <> 0 OR longitude <> 0 OR accuracy <> 0)
  ) AS attempts_to_anonymize;

BEGIN;

\echo '=== [2/3] Ẩn danh hóa tọa độ GPS chi tiết trong attendance_records ==='
UPDATE public.attendance_records
   SET latitude = NULL,
       longitude = NULL,
       accuracy = NULL
 WHERE created_at < NOW() - make_interval(days => :retention_days)
   AND (latitude IS NOT NULL OR longitude IS NOT NULL OR accuracy IS NOT NULL);

\echo '=== [3/3] Ẩn danh hóa tọa độ GPS chi tiết trong attendance_attempts ==='
UPDATE public.attendance_attempts
   SET latitude = 0,
       longitude = 0,
       accuracy = 0
 WHERE created_at < NOW() - make_interval(days => :retention_days)
   AND (latitude <> 0 OR longitude <> 0 OR accuracy <> 0);

COMMIT;
