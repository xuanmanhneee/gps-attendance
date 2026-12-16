ALTER TABLE "registered_devices"
ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT TRUE;

WITH ranked_devices AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "device_id"
      ORDER BY
        CASE "trust_status"
          WHEN 'TRUSTED' THEN 0
          WHEN 'UNVERIFIED' THEN 1
          ELSE 2
        END,
        "last_seen_at" DESC,
        "id" DESC
    ) AS position
  FROM "registered_devices"
)
UPDATE "registered_devices" AS device
SET
  "is_active" = FALSE,
  "trust_status" = 'BLOCKED',
  "blocked_at" = COALESCE(device."blocked_at", NOW())
FROM ranked_devices
WHERE device."id" = ranked_devices."id"
  AND ranked_devices.position > 1;

WITH ranked_user_devices AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "user_id"
      ORDER BY
        CASE "trust_status"
          WHEN 'TRUSTED' THEN 0
          WHEN 'UNVERIFIED' THEN 1
          ELSE 2
        END,
        "last_seen_at" DESC,
        "id" DESC
    ) AS position
  FROM "registered_devices"
  WHERE "is_active" = TRUE
)
UPDATE "registered_devices" AS device
SET
  "is_active" = FALSE,
  "trust_status" = 'BLOCKED',
  "blocked_at" = COALESCE(device."blocked_at", NOW())
FROM ranked_user_devices
WHERE device."id" = ranked_user_devices."id"
  AND ranked_user_devices.position > 1;

CREATE UNIQUE INDEX "registered_devices_one_active_per_user"
ON "registered_devices" ("user_id")
WHERE "is_active" = TRUE;

CREATE UNIQUE INDEX "registered_devices_one_active_per_device_id"
ON "registered_devices" ("device_id")
WHERE "is_active" = TRUE;
