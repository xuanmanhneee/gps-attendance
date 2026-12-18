CREATE SCHEMA IF NOT EXISTS access_adapter;
CREATE TABLE IF NOT EXISTS access_adapter.roles (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  permissions text[] NOT NULL DEFAULT '{}',
  grants jsonb NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS access_adapter.memberships (
  source_id integer NOT NULL DEFAULT 1 CHECK(source_id=1),
  user_id integer NOT NULL,
  role_id text NOT NULL REFERENCES access_adapter.roles(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  PRIMARY KEY(user_id,role_id),
  FOREIGN KEY(source_id,user_id) REFERENCES public.users(source_id,id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS memberships_by_role ON access_adapter.memberships(role_id);
CREATE TABLE IF NOT EXISTS access_adapter.audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id integer NOT NULL,
 entity_id text NOT NULL,
 action text NOT NULL,
 old_value jsonb,
 new_value jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
DO $$
DECLARE t text;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='gps_access_adapter') THEN
    CREATE ROLE gps_access_adapter NOLOGIN NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='gps_access_adapter' AND (rolsuper OR rolbypassrls OR rolcanlogin))
    OR EXISTS (SELECT FROM pg_auth_members WHERE member='gps_access_adapter'::regrole) THEN
    RAISE EXCEPTION 'Unsafe database principal';
  END IF;
  EXECUTE format('GRANT gps_access_adapter TO %I',current_user);
  FOREACH t IN ARRAY ARRAY['users','units','attendance_sessions','session_assignments','attendance_sources']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS access_adapter ON public.%I',t);
    EXECUTE format('CREATE POLICY access_adapter ON public.%I TO gps_access_adapter USING (%I=1)',t,
      CASE WHEN t='attendance_sources' THEN 'id' ELSE 'source_id' END);
  END LOOP;
END $$;
GRANT USAGE ON SCHEMA public,access_adapter TO gps_access_adapter;
GRANT SELECT,INSERT,UPDATE,DELETE ON access_adapter.roles,access_adapter.memberships,session_assignments TO gps_access_adapter;
GRANT SELECT,INSERT,UPDATE ON user_access TO gps_access_adapter;
GRANT SELECT(id,external_id,name) ON units TO gps_access_adapter;
GRANT SELECT(id,external_id,title) ON attendance_sessions TO gps_access_adapter;
GRANT SELECT(id,active) ON attendance_sources TO gps_access_adapter;
GRANT SELECT(id,code,fullname,unit_id,active),INSERT(code,fullname,unit_id,updated_at) ON users TO gps_access_adapter;
GRANT SELECT(id,user_id,status,username),INSERT(username,password_hash,user_id,updated_at) ON accounts TO gps_access_adapter;
GRANT INSERT ON access_adapter.audit TO gps_access_adapter;
GRANT USAGE ON SEQUENCE users_id_seq,accounts_id_seq TO gps_access_adapter;
