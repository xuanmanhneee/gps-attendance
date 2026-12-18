CREATE TYPE "DeviceBindingRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "device_binding_requests" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "device_id" VARCHAR(255) NOT NULL,
    "platform" VARCHAR(20) NOT NULL,
    "model" VARCHAR(150),
    "reason" VARCHAR(500) NOT NULL,
    "status" "DeviceBindingRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMP(3),
    "reviewer_user_id" INTEGER,
    "reviewer_note" VARCHAR(500),
    "pending_user_id" INTEGER,
    "pending_device_id" VARCHAR(255),

    CONSTRAINT "device_binding_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "device_binding_requests_pending_user_id_key"
ON "device_binding_requests"("pending_user_id");

CREATE UNIQUE INDEX "device_binding_requests_pending_device_id_key"
ON "device_binding_requests"("pending_device_id");

CREATE INDEX "device_binding_requests_status_requested_at_idx"
ON "device_binding_requests"("status", "requested_at");

CREATE INDEX "device_binding_requests_user_id_requested_at_idx"
ON "device_binding_requests"("user_id", "requested_at");

ALTER TABLE "device_binding_requests"
ADD CONSTRAINT "device_binding_requests_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "device_binding_requests"
ADD CONSTRAINT "device_binding_requests_reviewer_user_id_fkey"
FOREIGN KEY ("reviewer_user_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
