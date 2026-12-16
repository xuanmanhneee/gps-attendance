ALTER TABLE attendance_sessions
  ADD COLUMN roster_user_ids JSONB,
  ADD COLUMN flushed_at TIMESTAMP(3),
  ADD COLUMN schedule_pending BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE audit_logs ADD COLUMN review_key TEXT;
CREATE UNIQUE INDEX audit_logs_review_key_key ON audit_logs(review_key);
