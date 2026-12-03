ALTER TABLE "registered_devices"
ADD COLUMN "app_attest_key_id" VARCHAR(256),
ADD COLUMN "app_attest_public_key" TEXT,
ADD COLUMN "app_attest_counter" BIGINT NOT NULL DEFAULT 0;
