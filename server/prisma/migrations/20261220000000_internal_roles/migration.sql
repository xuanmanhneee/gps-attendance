BEGIN;
DROP TABLE user_access;
DROP SCHEMA IF EXISTS access_adapter CASCADE;
-- Xóa quyền cũ trong DB này. Principal có thể đang dùng ở DB khác.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','units','attendance_sessions','session_assignments','attendance_sources']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS access_adapter ON public.%I',t);
  END LOOP;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='gps_access_adapter') THEN
    REVOKE ALL ON users,units,attendance_sessions,session_assignments,attendance_sources,accounts FROM gps_access_adapter;
    REVOKE ALL ON SEQUENCE users_id_seq,accounts_id_seq FROM gps_access_adapter;
    REVOKE USAGE ON SCHEMA public FROM gps_access_adapter;
  END IF;
END $$;
ALTER TABLE users ADD COLUMN check_in_locked BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE roles (
 id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE,
 permissions TEXT[] NOT NULL, grants JSONB NOT NULL CHECK(jsonb_typeof(grants)='array')
);
CREATE TABLE account_roles (
 account_id INT NOT NULL REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE CASCADE,
 role_id TEXT NOT NULL REFERENCES roles(id) ON UPDATE CASCADE ON DELETE RESTRICT,
 PRIMARY KEY(account_id,role_id)
);
CREATE INDEX account_roles_role_id_idx ON account_roles(role_id);
CREATE TABLE role_audit (
 id SERIAL PRIMARY KEY, actor_id INT NOT NULL, action TEXT NOT NULL,
 entity TEXT NOT NULL, changes JSONB NOT NULL, created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
GRANT SELECT,INSERT,UPDATE,DELETE ON roles,account_roles TO gps_attendance_local;
GRANT INSERT,SELECT ON role_audit TO gps_attendance_local;
GRANT USAGE ON SEQUENCE role_audit_id_seq TO gps_attendance_local;
COMMIT;
