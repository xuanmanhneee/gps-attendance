ALTER TABLE "registered_devices"
ADD COLUMN "trusted_exception_session_id" INTEGER,
ADD COLUMN "trusted_exception_expires_at" TIMESTAMP(3),
ADD COLUMN "trusted_exception_reason" VARCHAR(500),
ADD COLUMN "trusted_exception_used_at" TIMESTAMP(3);

UPDATE "registered_devices"
SET "trust_status" = 'UNVERIFIED'
WHERE "trust_status" = 'TRUSTED';

ALTER TABLE "registered_devices"
ADD CONSTRAINT "registered_devices_trusted_exception_session_id_fkey"
FOREIGN KEY ("trusted_exception_session_id") REFERENCES "attendance_sessions"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "registered_devices_trusted_exception_session_id_trusted_exception_expires_at_idx"
ON "registered_devices"("trusted_exception_session_id", "trusted_exception_expires_at");
