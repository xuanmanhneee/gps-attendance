-- DropIndex
DROP INDEX "registered_devices_user_id_device_id_key";

-- AlterTable
ALTER TABLE "registered_devices" ADD COLUMN     "fingerprint" CHAR(64),
ADD COLUMN     "public_key" VARCHAR(124),
ADD COLUMN     "reset_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "registered_devices_user_id_device_id_idx" ON "registered_devices"("user_id", "device_id");

-- CreateIndex
CREATE INDEX "registered_devices_device_id_idx" ON "registered_devices"("device_id");

-- CreateIndex
CREATE INDEX "registered_devices_fingerprint_idx" ON "registered_devices"("fingerprint");

-- Máy cũ chưa có khóa phải xác minh lại. Giữ nguyên lịch sử và các máy bị chặn.
UPDATE "registered_devices" SET "trust_status" = 'UNVERIFIED' WHERE "trust_status" = 'TRUSTED';
CREATE UNIQUE INDEX "device_active_user_key" ON "registered_devices" ("user_id","fingerprint") WHERE "reset_at" IS NULL;
CREATE UNIQUE INDEX "device_one_trusted_per_user" ON "registered_devices" ("user_id") WHERE "trust_status" = 'TRUSTED' AND "reset_at" IS NULL;
ALTER TABLE "registered_devices" ADD CONSTRAINT "trusted_device_has_key" CHECK ("trust_status" <> 'TRUSTED' OR ("fingerprint" IS NOT NULL AND "public_key" IS NOT NULL));
