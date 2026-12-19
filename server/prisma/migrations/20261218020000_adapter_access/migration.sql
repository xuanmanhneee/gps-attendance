BEGIN;
GRANT INSERT, UPDATE, DELETE ON standalone_roles TO gps_attendance_standalone;
ALTER TABLE attendance_sessions ADD COLUMN integration_digest text;
CREATE TABLE integration_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id integer NOT NULL REFERENCES attendance_sources(id) CHECK (source_id > 1),
  digest text UNIQUE NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  revoked_at timestamptz
);
ALTER TABLE integration_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY source ON integration_keys TO gps_attendance_core
 USING (source_id = current_setting('gps.source_id')::integer);
GRANT SELECT ON integration_keys TO gps_attendance_core;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['units','users','tags','user_tags','attendance_places',
    'attendance_sessions','attendance_records','attendance_notices',
    'device_requests','registered_devices','audit_logs','risk_flags']
  LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN source_id SET DEFAULT COALESCE(NULLIF(current_setting(''gps.source_id'', true), '''')::integer,1)', t);
  END LOOP;
END $$;
CREATE FUNCTION standalone_target() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.source_id = 1 AND NEW.external_id IS NULL THEN NEW.external_id := 'standalone:' || NEW.id; END IF;
 RETURN NEW;
END $$;
UPDATE units SET external_id='standalone:' || id WHERE source_id=1 AND external_id IS NULL;
UPDATE attendance_sessions SET external_id='standalone:' || id WHERE source_id=1 AND external_id IS NULL;
CREATE TRIGGER standalone_target BEFORE INSERT ON units FOR EACH ROW EXECUTE FUNCTION standalone_target();
CREATE TRIGGER standalone_target BEFORE INSERT ON attendance_sessions FOR EACH ROW EXECUTE FUNCTION standalone_target();
COMMIT;
