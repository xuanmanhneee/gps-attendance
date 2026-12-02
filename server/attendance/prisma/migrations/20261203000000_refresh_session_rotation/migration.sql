ALTER TABLE "refresh_sessions"
ADD COLUMN "jti" UUID,
ADD COLUMN "family_id" UUID,
ADD COLUMN "replaced_by_session_id" UUID;

UPDATE "refresh_sessions"
SET
    "jti" = "id",
    "family_id" = "id"
WHERE "jti" IS NULL OR "family_id" IS NULL;

ALTER TABLE "refresh_sessions"
ALTER COLUMN "jti" SET NOT NULL,
ALTER COLUMN "family_id" SET NOT NULL;

CREATE UNIQUE INDEX "refresh_sessions_jti_key" ON "refresh_sessions"("jti");
CREATE UNIQUE INDEX "refresh_sessions_replaced_by_session_id_key"
ON "refresh_sessions"("replaced_by_session_id");
CREATE INDEX "refresh_sessions_family_id_idx" ON "refresh_sessions"("family_id");

ALTER TABLE "refresh_sessions"
ADD CONSTRAINT "refresh_sessions_replaced_by_session_id_fkey"
FOREIGN KEY ("replaced_by_session_id") REFERENCES "refresh_sessions"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
