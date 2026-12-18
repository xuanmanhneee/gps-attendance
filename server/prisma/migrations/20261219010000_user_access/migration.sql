BEGIN;
LOCK TABLE standalone_memberships, standalone_roles IN ACCESS EXCLUSIVE MODE;
CREATE TABLE user_access (
  user_id integer PRIMARY KEY,
  source_id integer NOT NULL DEFAULT 1 CHECK (source_id = 1),
  permissions text[] NOT NULL DEFAULT '{}'
    CHECK (permissions <@ ARRAY['dashboard.login','mobile.login','account.create','account.read']),
  grants jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(grants) = 'array'),
  risk_lockable boolean NOT NULL DEFAULT false,
  UNIQUE (source_id,user_id),
  FOREIGN KEY (source_id,user_id) REFERENCES users(source_id,id) ON DELETE CASCADE ON UPDATE CASCADE
);

WITH rights AS (
  SELECT m.user_id,m.role_id,r.permissions,r.grants
  FROM standalone_memberships m JOIN standalone_roles r ON r.id=m.role_id
)
INSERT INTO user_access(user_id,permissions,grants,risk_lockable)
SELECT u.user_id,
  ARRAY(SELECT DISTINCT p FROM rights r, unnest(r.permissions) p
    WHERE r.user_id=u.user_id AND p IN ('dashboard.login','mobile.login','account.create','account.read')),
  COALESCE((SELECT jsonb_agg(DISTINCT g) FROM rights r, jsonb_array_elements(r.grants) g
    WHERE r.user_id=u.user_id),'[]'),
  bool_or(u.role_id='participant')
FROM rights u GROUP BY u.user_id;

-- Giữ nguyên nhóm tùy chỉnh khi nâng cấp. DB mới chỉ có bảng quyền trực tiếp.
REVOKE ALL ON standalone_roles,standalone_memberships FROM gps_attendance_standalone;
DO $$
BEGIN
  IF EXISTS (SELECT FROM standalone_roles) THEN
    CREATE SCHEMA access_adapter;
    ALTER TABLE standalone_roles SET SCHEMA access_adapter;
    ALTER TABLE standalone_memberships SET SCHEMA access_adapter;
    ALTER TABLE access_adapter.standalone_roles RENAME TO roles;
    ALTER TABLE access_adapter.standalone_memberships RENAME TO memberships;
  ELSE
    DROP TABLE standalone_memberships,standalone_roles;
  END IF;
END $$;

-- PostgreSQL dùng chung principal giữa các DB, không đổi tên principal của DB khác.
DO $$
DECLARE t text;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='gps_attendance_local') THEN
    CREATE ROLE gps_attendance_local NOLOGIN NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='gps_attendance_local' AND (rolsuper OR rolbypassrls OR rolcanlogin))
    OR EXISTS (SELECT FROM pg_auth_members WHERE member='gps_attendance_local'::regrole) THEN
    RAISE EXCEPTION 'Unsafe database principal';
  END IF;
  EXECUTE format('GRANT gps_attendance_local TO %I',current_user);
  FOR t IN SELECT tablename FROM pg_policies WHERE schemaname='public' AND policyname='standalone'
  LOOP
    EXECUTE format('ALTER POLICY standalone ON %I TO gps_attendance_local',t);
    EXECUTE format('ALTER POLICY standalone ON %I RENAME TO local_source',t);
    IF t <> 'attendance_sources' THEN
      EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON %I TO gps_attendance_local',t);
      IF t NOT IN ('session_assignments','attendance_notices','user_tags') THEN
        EXECUTE format('GRANT USAGE ON SEQUENCE %s TO gps_attendance_local',pg_get_serial_sequence(t,'id'));
      END IF;
    END IF;
  END LOOP;
END $$;
GRANT USAGE ON SCHEMA public TO gps_attendance_local;
GRANT SELECT ON attendance_sources,user_access TO gps_attendance_local;
GRANT SELECT,INSERT,UPDATE,DELETE ON accounts,refresh_sessions TO gps_attendance_local;
GRANT USAGE ON SEQUENCE accounts_id_seq TO gps_attendance_local;
COMMIT;
