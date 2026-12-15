-- CreateEnum
CREATE TYPE "DeviceTrustStatus" AS ENUM ('UNVERIFIED', 'TRUSTED', 'BLOCKED');

-- CreateTable
CREATE TABLE "registered_devices" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "device_id" VARCHAR(255) NOT NULL,
    "platform" VARCHAR(20) NOT NULL,
    "model" VARCHAR(150),
    "trust_status" "DeviceTrustStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "blocked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registered_devices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "registered_devices_trust_status_idx" ON "registered_devices"("trust_status");

-- CreateIndex
CREATE UNIQUE INDEX "registered_devices_user_id_device_id_key" ON "registered_devices"("user_id", "device_id");

-- AddForeignKey
ALTER TABLE "registered_devices" ADD CONSTRAINT "registered_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
