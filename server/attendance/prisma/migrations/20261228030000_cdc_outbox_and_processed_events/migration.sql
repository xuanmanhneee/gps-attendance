-- Tách riêng bảng outbox_events và processed_events phục vụ Debezium CDC + Apache Kafka.
-- Không đụng vào attendance_checkin_outbox (đang được polling worker sử dụng) để tránh double-dispatch.

CREATE TABLE IF NOT EXISTS "outbox_events" (
  "id" UUID NOT NULL,
  "aggregate_type" VARCHAR(64) NOT NULL,
  "aggregate_id" VARCHAR(128) NOT NULL,
  "event_type" VARCHAR(64) NOT NULL,
  "event_version" INTEGER NOT NULL DEFAULT 1,
  "topic" VARCHAR(128) NOT NULL,
  "payload" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "outbox_events_aggregate_type_aggregate_id_idx"
  ON "outbox_events"("aggregate_type", "aggregate_id");
CREATE INDEX IF NOT EXISTS "outbox_events_created_at_idx"
  ON "outbox_events"("created_at");

CREATE TABLE IF NOT EXISTS "processed_events" (
  "event_id" UUID NOT NULL,
  "consumer_group" VARCHAR(128) NOT NULL,
  "topic" VARCHAR(128) NOT NULL,
  "event_type" VARCHAR(64) NOT NULL,
  "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "processed_events_pkey" PRIMARY KEY ("event_id", "consumer_group")
);

CREATE INDEX IF NOT EXISTS "processed_events_consumer_group_processed_at_idx"
  ON "processed_events"("consumer_group", "processed_at");
