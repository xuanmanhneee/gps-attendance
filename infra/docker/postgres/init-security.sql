-- Mẫu phân quyền least-privilege & bảo vệ Audit Trail append-only cho PostgreSQL Production.
-- Chạy một lần bằng tài khoản quản trị DBA sau khi đã deploy toàn bộ Prisma migration.
-- Thay thế placeholder <APP_DB_PASSWORD> và <CDC_DB_PASSWORD> bằng secret sinh ngẫu nhiên >= 32 ký tự.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gps_app_user') THEN
    CREATE ROLE gps_app_user WITH LOGIN PASSWORD '<APP_DB_PASSWORD>';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'debezium') THEN
    CREATE ROLE debezium WITH LOGIN REPLICATION PASSWORD '<CDC_DB_PASSWORD>';
  END IF;
END
$$;

-- 1. Quyền tối thiểu cho Backend API / Worker (KHÔNG dùng superuser)
GRANT CONNECT ON DATABASE gps_attendance TO gps_app_user;
GRANT USAGE ON SCHEMA public TO gps_app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO gps_app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO gps_app_user;

-- Bảo vệ tính không thể chối bỏ (append-only) cho Audit Log & History Events
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM gps_app_user;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.attendance_history_events FROM gps_app_user;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.device_integrity_checks FROM gps_app_user;

-- Mặc định cho bảng tạo mới trong tương lai
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO gps_app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO gps_app_user;

-- 2. Quyền tối thiểu cho Debezium CDC (chỉ đọc logical replication của public.outbox_events)
GRANT CONNECT ON DATABASE gps_attendance TO debezium;
GRANT USAGE ON SCHEMA public TO debezium;
GRANT SELECT ON TABLE public.outbox_events TO debezium;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.outbox_events FROM debezium;

-- Tạo publication giới hạn đúng 1 bảng outbox CDC (tránh đọc toàn bộ database)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'dbz_attendance_outbox') THEN
    CREATE PUBLICATION dbz_attendance_outbox FOR TABLE public.outbox_events;
  END IF;
END
$$;
