BEGIN;

-- Chỉ triển khai theo kế hoạch trên DB mới. Không loại bỏ dữ liệu phân quyền cũ.
DO $$ BEGIN
  IF EXISTS (SELECT FROM users) THEN
    RAISE EXCEPTION 'PERM-02 requires a fresh database';
  END IF;
END $$;

ALTER TABLE "accounts" DROP CONSTRAINT "accounts_user_id_fkey";
ALTER TABLE "user_tags" DROP CONSTRAINT "user_tags_tag_id_fkey";
ALTER TABLE "user_tags" DROP CONSTRAINT "user_tags_user_id_fkey";
ALTER TABLE "units" DROP CONSTRAINT "units_parent_id_fkey";
ALTER TABLE "users" DROP CONSTRAINT "users_unit_id_fkey";
ALTER TABLE "attendance_places" DROP CONSTRAINT "attendance_places_owner_id_fkey";
ALTER TABLE "attendance_sessions" DROP CONSTRAINT "attendance_sessions_created_by_fkey";
ALTER TABLE "attendance_records" DROP CONSTRAINT "attendance_records_session_id_fkey";
ALTER TABLE "attendance_records" DROP CONSTRAINT "attendance_records_user_id_fkey";
ALTER TABLE "attendance_records" DROP CONSTRAINT "attendance_records_updated_by_fkey";
ALTER TABLE "device_requests" DROP CONSTRAINT "device_requests_target_id_fkey";
ALTER TABLE "device_requests" DROP CONSTRAINT "device_requests_previous_id_fkey";
ALTER TABLE "registered_devices" DROP CONSTRAINT "registered_devices_user_id_fkey";
ALTER TABLE "risk_flags" DROP CONSTRAINT "risk_flags_user_id_fkey";
ALTER TABLE "risk_flags" DROP CONSTRAINT "risk_flags_session_id_fkey";
ALTER TABLE "risk_flags" DROP CONSTRAINT "risk_flags_audit_id_fkey";
ALTER TABLE "attendance_notices" DROP CONSTRAINT "attendance_notices_user_id_fkey";
ALTER TABLE "attendance_notices" DROP CONSTRAINT "attendance_notices_session_id_fkey";
DROP INDEX "users_code_key";
DROP INDEX "users_role_idx";
DROP INDEX "audit_logs_review_key_key";
ALTER TABLE "accounts" ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "refresh_sessions" ADD COLUMN     "audience" TEXT NOT NULL;
ALTER TABLE "tags" ADD COLUMN     "external_id" VARCHAR(100),
ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "user_tags" ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "units" ADD COLUMN     "external_id" VARCHAR(100),
ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "users" DROP COLUMN "role",
ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "attendance_places" ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "attendance_sessions" ADD COLUMN     "external_id" VARCHAR(100),
ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "unit_id" INTEGER;
ALTER TABLE "attendance_records" ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "device_requests" ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "registered_devices" ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "audit_logs" ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "risk_flags" ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "attendance_notices" ADD COLUMN     "source_id" INTEGER NOT NULL DEFAULT 1;
DROP TYPE "UserRole";
CREATE TABLE "attendance_sources" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "machine_permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "delegation_limits" JSONB NOT NULL DEFAULT '[]',
    CONSTRAINT "attendance_sources_pkey" PRIMARY KEY ("id")
);
INSERT INTO attendance_sources(code) VALUES ('standalone');

CREATE TABLE "standalone_roles" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "grants" JSONB NOT NULL DEFAULT '[]',
    CONSTRAINT "standalone_roles_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "standalone_memberships" (
    "source_id" INTEGER NOT NULL DEFAULT 1,
    "user_id" INTEGER NOT NULL,
    "role_id" TEXT NOT NULL,
    CONSTRAINT "standalone_memberships_pkey" PRIMARY KEY ("user_id","role_id")
);
CREATE TABLE "session_assignments" (
    "source_id" INTEGER NOT NULL,
    "session_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "expires_at" TIMESTAMP(3),
    CONSTRAINT "session_assignments_pkey" PRIMARY KEY ("session_id","user_id")
);
CREATE UNIQUE INDEX "attendance_sources_code_key" ON "attendance_sources"("code");
CREATE UNIQUE INDEX "standalone_roles_name_key" ON "standalone_roles"("name");
CREATE INDEX "standalone_memberships_role_id_idx" ON "standalone_memberships"("role_id");
CREATE INDEX "session_assignments_source_id_user_id_idx" ON "session_assignments"("source_id", "user_id");
CREATE UNIQUE INDEX "accounts_source_id_user_id_key" ON "accounts"("source_id", "user_id");
CREATE UNIQUE INDEX "tags_source_id_id_key" ON "tags"("source_id", "id");
CREATE UNIQUE INDEX "tags_source_id_external_id_key" ON "tags"("source_id", "external_id");
CREATE UNIQUE INDEX "units_source_id_id_key" ON "units"("source_id", "id");
CREATE UNIQUE INDEX "units_source_id_external_id_key" ON "units"("source_id", "external_id");
CREATE UNIQUE INDEX "users_source_id_id_key" ON "users"("source_id", "id");
CREATE UNIQUE INDEX "users_source_id_code_key" ON "users"("source_id", "code");
CREATE UNIQUE INDEX "attendance_sessions_source_id_id_key" ON "attendance_sessions"("source_id", "id");
CREATE UNIQUE INDEX "attendance_sessions_source_id_external_id_key" ON "attendance_sessions"("source_id", "external_id");
CREATE UNIQUE INDEX "registered_devices_source_id_id_key" ON "registered_devices"("source_id", "id");
CREATE UNIQUE INDEX "audit_logs_source_id_id_key" ON "audit_logs"("source_id", "id");
CREATE UNIQUE INDEX "audit_logs_source_id_review_key_key" ON "audit_logs"("source_id", "review_key");
ALTER TABLE "standalone_memberships" ADD CONSTRAINT "standalone_memberships_source_id_user_id_fkey" FOREIGN KEY ("source_id", "user_id") REFERENCES "users"("source_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "standalone_memberships" ADD CONSTRAINT "standalone_memberships_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "standalone_roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_assignments" ADD CONSTRAINT "session_assignments_source_id_session_id_fkey" FOREIGN KEY ("source_id", "session_id") REFERENCES "attendance_sessions"("source_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "session_assignments" ADD CONSTRAINT "session_assignments_source_id_user_id_fkey" FOREIGN KEY ("source_id", "user_id") REFERENCES "users"("source_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_source_id_user_id_fkey" FOREIGN KEY ("source_id", "user_id") REFERENCES "users"("source_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tags" ADD CONSTRAINT "tags_source_id_owner_id_fkey" FOREIGN KEY ("source_id", "owner_id") REFERENCES "users"("source_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "user_tags" ADD CONSTRAINT "user_tags_source_id_tag_id_fkey" FOREIGN KEY ("source_id", "tag_id") REFERENCES "tags"("source_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_tags" ADD CONSTRAINT "user_tags_source_id_user_id_fkey" FOREIGN KEY ("source_id", "user_id") REFERENCES "users"("source_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "units" ADD CONSTRAINT "units_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "attendance_sources"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "units" ADD CONSTRAINT "units_source_id_parent_id_fkey" FOREIGN KEY ("source_id", "parent_id") REFERENCES "units"("source_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "users" ADD CONSTRAINT "users_source_id_unit_id_fkey" FOREIGN KEY ("source_id", "unit_id") REFERENCES "units"("source_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_places" ADD CONSTRAINT "attendance_places_source_id_owner_id_fkey" FOREIGN KEY ("source_id", "owner_id") REFERENCES "users"("source_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_source_id_unit_id_fkey" FOREIGN KEY ("source_id", "unit_id") REFERENCES "units"("source_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_source_id_created_by_fkey" FOREIGN KEY ("source_id", "created_by") REFERENCES "users"("source_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_source_id_session_id_fkey" FOREIGN KEY ("source_id", "session_id") REFERENCES "attendance_sessions"("source_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_source_id_user_id_fkey" FOREIGN KEY ("source_id", "user_id") REFERENCES "users"("source_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_source_id_updated_by_fkey" FOREIGN KEY ("source_id", "updated_by") REFERENCES "users"("source_id", "id") ON DELETE SET NULL ("updated_by") ON UPDATE NO ACTION;
ALTER TABLE "device_requests" ADD CONSTRAINT "device_requests_source_id_user_id_fkey" FOREIGN KEY ("source_id", "user_id") REFERENCES "users"("source_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "device_requests" ADD CONSTRAINT "device_requests_source_id_resolved_by_fkey" FOREIGN KEY ("source_id", "resolved_by") REFERENCES "users"("source_id", "id") ON DELETE SET NULL ("resolved_by") ON UPDATE NO ACTION;
ALTER TABLE "device_requests" ADD CONSTRAINT "device_requests_source_id_target_id_fkey" FOREIGN KEY ("source_id", "target_id") REFERENCES "registered_devices"("source_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "device_requests" ADD CONSTRAINT "device_requests_source_id_previous_id_fkey" FOREIGN KEY ("source_id", "previous_id") REFERENCES "registered_devices"("source_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "registered_devices" ADD CONSTRAINT "registered_devices_source_id_user_id_fkey" FOREIGN KEY ("source_id", "user_id") REFERENCES "users"("source_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "attendance_sources"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_source_id_actor_id_fkey" FOREIGN KEY ("source_id", "actor_id") REFERENCES "users"("source_id", "id") ON DELETE SET NULL ("actor_id") ON UPDATE NO ACTION;
ALTER TABLE "risk_flags" ADD CONSTRAINT "risk_flags_source_id_user_id_fkey" FOREIGN KEY ("source_id", "user_id") REFERENCES "users"("source_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "risk_flags" ADD CONSTRAINT "risk_flags_source_id_session_id_fkey" FOREIGN KEY ("source_id", "session_id") REFERENCES "attendance_sessions"("source_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "risk_flags" ADD CONSTRAINT "risk_flags_source_id_audit_id_fkey" FOREIGN KEY ("source_id", "audit_id") REFERENCES "audit_logs"("source_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_notices" ADD CONSTRAINT "attendance_notices_source_id_user_id_fkey" FOREIGN KEY ("source_id", "user_id") REFERENCES "users"("source_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "attendance_notices" ADD CONSTRAINT "attendance_notices_source_id_session_id_fkey" FOREIGN KEY ("source_id", "session_id") REFERENCES "attendance_sessions"("source_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

DROP INDEX device_active_fingerprint;
CREATE UNIQUE INDEX device_active_fingerprint ON registered_devices(source_id, fingerprint)
  WHERE reset_at IS NULL AND NOT candidate;

ALTER TABLE accounts ADD CHECK (source_id = 1);
ALTER TABLE standalone_memberships ADD CHECK (source_id = 1);
ALTER TABLE refresh_sessions ADD CHECK (audience IN ('mobile.login','dashboard.login'));

-- Các ID nhúng trong snapshot không được bảo vệ bởi khóa ngoại thông thường.
CREATE FUNCTION check_roster_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT FROM jsonb_array_elements_text(NEW.roster_user_ids) AS member(id)
    WHERE NOT EXISTS (SELECT FROM users WHERE source_id=NEW.source_id AND id=member.id::int)
  ) THEN RAISE EXCEPTION 'Invalid roster source'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER roster_source BEFORE INSERT OR UPDATE OF roster_user_ids, source_id
  ON attendance_sessions FOR EACH ROW WHEN (NEW.roster_user_ids IS NOT NULL)
  EXECUTE FUNCTION check_roster_source();

-- Pool giữ một nguồn cố định. Role Core không được đọc thông tin đăng nhập hay RBAC.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['gps_attendance_standalone','gps_attendance_core']
  LOOP
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = t) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOBYPASSRLS', t);
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = t AND (rolsuper OR rolbypassrls OR rolcanlogin))
      OR EXISTS (SELECT FROM pg_auth_members WHERE member = t::regrole) THEN
      RAISE EXCEPTION 'Unsafe runtime database role %', t;
    END IF;
    EXECUTE format('GRANT %I TO %I', t, current_user);
  END LOOP;

  FOREACH t IN ARRAY ARRAY['units','users','tags','user_tags','attendance_places',
    'attendance_sessions','attendance_records','attendance_notices','session_assignments',
    'device_requests','registered_devices','audit_logs','risk_flags']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY standalone ON %I TO gps_attendance_standalone
      USING (source_id = 1)', t);
    EXECUTE format('CREATE POLICY integration ON %I TO gps_attendance_core
      USING (source_id = current_setting(''gps.source_id'')::int AND source_id <> 1)', t);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON %I TO gps_attendance_standalone,gps_attendance_core', t);
    IF t NOT IN ('session_assignments','attendance_notices','user_tags') THEN
      EXECUTE format('GRANT USAGE ON SEQUENCE %s TO gps_attendance_standalone,gps_attendance_core',
        pg_get_serial_sequence(t,'id'));
    END IF;
  END LOOP;
END $$;
GRANT USAGE ON SCHEMA public TO gps_attendance_standalone,gps_attendance_core;
GRANT USAGE ON SEQUENCE accounts_id_seq TO gps_attendance_standalone;
GRANT SELECT,INSERT,UPDATE,DELETE ON accounts,refresh_sessions,standalone_memberships TO gps_attendance_standalone;
GRANT SELECT ON standalone_roles TO gps_attendance_standalone;
ALTER TABLE attendance_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY standalone ON attendance_sources TO gps_attendance_standalone USING (id = 1);
CREATE POLICY integration ON attendance_sources TO gps_attendance_core
  USING (id = current_setting('gps.source_id')::int AND id <> 1);
GRANT SELECT ON attendance_sources TO gps_attendance_standalone,gps_attendance_core;

COMMIT;
