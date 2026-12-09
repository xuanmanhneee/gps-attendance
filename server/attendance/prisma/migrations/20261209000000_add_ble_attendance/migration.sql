ALTER TABLE "attendance_sessions"
ADD COLUMN "ble_verification_mode" VARCHAR(16) NOT NULL DEFAULT 'OPTIONAL',
ADD COLUMN "ble_rssi_threshold" INTEGER NOT NULL DEFAULT -80;

ALTER TABLE "attendance_attempts"
ADD COLUMN "metadata" JSONB;
