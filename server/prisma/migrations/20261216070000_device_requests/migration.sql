BEGIN;
DROP INDEX "device_one_trusted_per_user";
ALTER TABLE registered_devices ADD COLUMN approved BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN successful_sessions INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
CREATE TABLE device_requests (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL REFERENCES registered_devices(id) ON DELETE CASCADE,
  previous_id INTEGER REFERENCES registered_devices(id) ON DELETE CASCADE,
  reason VARCHAR(500) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  decision_note VARCHAR(500),
  resolved_by INTEGER,
  resolved_at TIMESTAMP(3),
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (target_id <> previous_id)
);
CREATE INDEX device_requests_user_id_status_idx ON device_requests(user_id,status);
CREATE INDEX device_requests_status_id_idx ON device_requests(status,id);
COMMIT;
