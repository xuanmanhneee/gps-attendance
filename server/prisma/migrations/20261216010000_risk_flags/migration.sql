CREATE TABLE "risk_flags" (
  "id" SERIAL PRIMARY KEY,
  "user_id" INTEGER NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "session_id" INTEGER NOT NULL REFERENCES "attendance_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "audit_id" BIGINT NOT NULL REFERENCES "audit_logs"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "device" VARCHAR(16),
  "kind" VARCHAR(48) NOT NULL,
  "points" INTEGER NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  "explanation" VARCHAR(500),
  "referral" VARCHAR(500),
  "decision" VARCHAR(500),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "risk_flags_user_id_session_id_kind_key" ON "risk_flags"("user_id","session_id","kind");
CREATE INDEX "risk_flags_user_id_created_at_idx" ON "risk_flags"("user_id","created_at");
CREATE INDEX "risk_flags_device_created_at_idx" ON "risk_flags"("device","created_at");
CREATE INDEX "risk_flags_session_id_idx" ON "risk_flags"("session_id");
