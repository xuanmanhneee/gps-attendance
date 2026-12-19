BEGIN;
-- Một bộ dữ liệu duy nhất. Không tự ghép người trùng mã hoặc mở rộng quyền khóa cũ.
LOCK TABLE integration_keys, attendance_sources IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF (SELECT count(*) FROM attendance_sources WHERE id <> 1 AND active) > 1 THEN
    RAISE EXCEPTION 'Resolve multiple integrations before migration';
  END IF;
END $$;
ALTER TABLE integration_keys
  ADD COLUMN machine_permissions text[] NOT NULL DEFAULT '{}',
  ADD COLUMN delegation_limits jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(delegation_limits)='array');
UPDATE integration_keys k SET machine_permissions=s.machine_permissions,
  delegation_limits=s.delegation_limits,
  revoked_at=CASE WHEN s.active THEN k.revoked_at ELSE COALESCE(k.revoked_at,now()) END
FROM attendance_sources s WHERE k.source_id=s.id;

DROP TRIGGER roster_source ON attendance_sessions;
DROP FUNCTION check_roster_source();
CREATE OR REPLACE FUNCTION local_target() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.external_id IS NULL THEN NEW.external_id := 'local:' || NEW.id; END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION check_roster_users() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT FROM jsonb_array_elements_text(NEW.roster_user_ids) AS member(id)
    WHERE NOT EXISTS (SELECT FROM users WHERE id=member.id::int)
  ) THEN RAISE EXCEPTION 'Invalid roster user'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER roster_users BEFORE INSERT OR UPDATE OF roster_user_ids
  ON attendance_sessions FOR EACH ROW EXECUTE FUNCTION check_roster_users();

-- Bỏ các quan hệ ghép trước khi thay bằng khóa ngoại theo ID.
DO $$
DECLARE
  r record;
  tables constant text[] := ARRAY[
    'user_permissions', 'session_assignments', 'accounts', 'tags',
    'user_tags', 'units', 'users', 'attendance_places',
    'attendance_sessions', 'attendance_records', 'device_requests', 'registered_devices',
    'audit_logs', 'risk_flags', 'attendance_notices', 'integration_keys'
  ];
BEGIN
  FOR r IN SELECT c.conrelid::regclass AS tbl,c.conname
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
    WHERE c.contype='f' AND c.connamespace='public'::regnamespace AND a.attname='source_id'
      AND c.conrelid::regclass::text = ANY (tables)
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',r.tbl,r.conname);
  END LOOP;
  FOR r IN SELECT tablename,policyname FROM pg_policies WHERE schemaname='public'
    AND policyname IN ('integration','local_source','local_access','external_access','source')
    AND tablename = ANY (tables)
  LOOP
    EXECUTE format('DROP POLICY %I ON %I', r.policyname,r.tablename);
    EXECUTE format('REVOKE ALL ON %I FROM gps_attendance_core,gps_attendance_standalone',r.tablename);
    EXECUTE format('ALTER TABLE %I DISABLE ROW LEVEL SECURITY',r.tablename);
  END LOOP;
END $$;
GRANT SELECT ON integration_keys TO gps_attendance_local;
ALTER TABLE "user_permissions" DROP COLUMN "source_id";
ALTER TABLE "session_assignments" DROP COLUMN "source_id";
ALTER TABLE "accounts" DROP COLUMN "source_id";
ALTER TABLE "tags" DROP COLUMN "source_id";
ALTER TABLE "user_tags" DROP COLUMN "source_id";
ALTER TABLE "units" DROP COLUMN "source_id";
ALTER TABLE "users" DROP COLUMN "source_id";
ALTER TABLE "attendance_places" DROP COLUMN "source_id";
ALTER TABLE "attendance_sessions" DROP COLUMN "source_id";
ALTER TABLE "attendance_records" DROP COLUMN "source_id";
ALTER TABLE "device_requests" DROP COLUMN "source_id";
ALTER TABLE "registered_devices" DROP COLUMN "source_id";
ALTER TABLE "audit_logs" DROP COLUMN "source_id";
ALTER TABLE "risk_flags" DROP COLUMN "source_id";
ALTER TABLE "attendance_notices" DROP COLUMN "source_id";
ALTER TABLE "integration_keys" DROP COLUMN "source_id";
DROP TABLE attendance_sources;
CREATE UNIQUE INDEX device_active_fingerprint ON registered_devices(fingerprint)
  WHERE reset_at IS NULL AND NOT candidate;
CREATE INDEX "session_assignments_user_id_idx" ON "session_assignments"("user_id");
CREATE UNIQUE INDEX "tags_external_id_key" ON "tags"("external_id");
CREATE UNIQUE INDEX "units_external_id_key" ON "units"("external_id");
CREATE UNIQUE INDEX "users_code_key" ON "users"("code");
CREATE UNIQUE INDEX "attendance_sessions_external_id_key" ON "attendance_sessions"("external_id");
CREATE UNIQUE INDEX "audit_logs_review_key_key" ON "audit_logs"("review_key");
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "session_assignments" ADD CONSTRAINT "session_assignments_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "attendance_sessions"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "session_assignments" ADD CONSTRAINT "session_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tags" ADD CONSTRAINT "tags_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "user_tags" ADD CONSTRAINT "user_tags_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tags"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_tags" ADD CONSTRAINT "user_tags_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "units" ADD CONSTRAINT "units_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "users" ADD CONSTRAINT "users_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_places" ADD CONSTRAINT "attendance_places_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "attendance_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "device_requests" ADD CONSTRAINT "device_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "device_requests" ADD CONSTRAINT "device_requests_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "device_requests" ADD CONSTRAINT "device_requests_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "registered_devices"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "device_requests" ADD CONSTRAINT "device_requests_previous_id_fkey" FOREIGN KEY ("previous_id") REFERENCES "registered_devices"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "registered_devices" ADD CONSTRAINT "registered_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "risk_flags" ADD CONSTRAINT "risk_flags_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "risk_flags" ADD CONSTRAINT "risk_flags_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "attendance_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "risk_flags" ADD CONSTRAINT "risk_flags_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "audit_logs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_notices" ADD CONSTRAINT "attendance_notices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "attendance_notices" ADD CONSTRAINT "attendance_notices_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "attendance_sessions"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
COMMIT;
