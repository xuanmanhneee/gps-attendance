CREATE TYPE "AttendanceCheckInOutboxStatus" AS ENUM (
  'pending',
  'processing',
  'processed',
  'failed'
);

ALTER TABLE "attendance_attempts"
  ADD COLUMN "idempotency_key" VARCHAR(128),
  ADD COLUMN "request_hash" VARCHAR(64),
  ADD COLUMN "attestation" JSONB;

CREATE UNIQUE INDEX "attendance_attempts_session_id_user_id_idempotency_key_key"
  ON "attendance_attempts"("session_id", "user_id", "idempotency_key");

CREATE TABLE "attendance_checkin_outbox" (
  "id" SERIAL NOT NULL,
  "attempt_queue_id" UUID NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "AttendanceCheckInOutboxStatus" NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_error" VARCHAR(1000),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processed_at" TIMESTAMP(3),

  CONSTRAINT "attendance_checkin_outbox_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "attendance_checkin_outbox_attempt_queue_id_key"
  ON "attendance_checkin_outbox"("attempt_queue_id");
CREATE INDEX "attendance_checkin_outbox_status_next_attempt_at_idx"
  ON "attendance_checkin_outbox"("status", "next_attempt_at");

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "attendance_records"
    WHERE "status" = 'present' AND "device_id" IS NOT NULL
    GROUP BY "session_id", "device_id"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Cannot enforce unique present device per session: duplicate attendance records exist';
  END IF;
END $$;

CREATE UNIQUE INDEX "attendance_records_session_id_device_id_present_key"
  ON "attendance_records"("session_id", "device_id")
  WHERE "status" = 'present' AND "device_id" IS NOT NULL;
