CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('pending', 'delivered', 'failed');

ALTER TABLE "units"
ADD COLUMN "external_code" VARCHAR(100);

CREATE UNIQUE INDEX "units_external_code_key"
ON "units"("external_code");

CREATE TABLE "integration_clients" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "api_key_hash" VARCHAR(64) NOT NULL,
    "webhook_url" VARCHAR(2048) NOT NULL,
    "webhook_secret" VARCHAR(255) NOT NULL,
    "rate_limit_per_min" INTEGER NOT NULL DEFAULT 60,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_clients_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "integration_clients_api_key_hash_key"
ON "integration_clients"("api_key_hash");

ALTER TABLE "attendance_sessions"
ADD COLUMN "integration_client_id" INTEGER,
ADD COLUMN "external_id" VARCHAR(100),
ADD COLUMN "finalized_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "attendance_sessions_integration_client_id_external_id_key"
ON "attendance_sessions"("integration_client_id", "external_id");

CREATE TABLE "webhook_deliveries" (
    "id" SERIAL NOT NULL,
    "event_id" UUID NOT NULL,
    "event_type" VARCHAR(100) NOT NULL DEFAULT 'session.finalized',
    "integration_client_id" INTEGER NOT NULL,
    "session_id" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "WebhookDeliveryStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_status_code" INTEGER,
    "last_error" VARCHAR(1000),
    "delivered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "webhook_deliveries_event_id_key"
ON "webhook_deliveries"("event_id");

CREATE UNIQUE INDEX "webhook_deliveries_integration_client_id_session_id_event_type_key"
ON "webhook_deliveries"("integration_client_id", "session_id", "event_type");

CREATE INDEX "webhook_deliveries_status_next_attempt_at_idx"
ON "webhook_deliveries"("status", "next_attempt_at");

ALTER TABLE "attendance_sessions"
ADD CONSTRAINT "attendance_sessions_integration_client_id_fkey"
FOREIGN KEY ("integration_client_id") REFERENCES "integration_clients"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "webhook_deliveries"
ADD CONSTRAINT "webhook_deliveries_integration_client_id_fkey"
FOREIGN KEY ("integration_client_id") REFERENCES "integration_clients"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "webhook_deliveries"
ADD CONSTRAINT "webhook_deliveries_session_id_fkey"
FOREIGN KEY ("session_id") REFERENCES "attendance_sessions"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
