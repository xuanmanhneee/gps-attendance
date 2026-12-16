ALTER TABLE attendance_sessions ADD COLUMN series_id TEXT, ADD COLUMN occurrence TIMESTAMP(3);
CREATE UNIQUE INDEX attendance_sessions_created_by_series_id_occurrence_key ON attendance_sessions(created_by,series_id,occurrence);
CREATE INDEX attendance_sessions_pending_flush_idx ON attendance_sessions(close_at) WHERE flushed_at IS NULL AND status <> 'cancelled';
CREATE TABLE attendance_places (
 id SERIAL PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name TEXT NOT NULL, address TEXT NOT NULL, notes TEXT NOT NULL, active BOOLEAN NOT NULL,
 latitude DOUBLE PRECISION NOT NULL, longitude DOUBLE PRECISION NOT NULL, radius DOUBLE PRECISION NOT NULL
);
CREATE INDEX attendance_places_owner_id_idx ON attendance_places(owner_id);
