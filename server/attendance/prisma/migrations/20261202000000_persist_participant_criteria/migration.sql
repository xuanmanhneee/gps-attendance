ALTER TABLE "attendance_sessions"
ADD COLUMN IF NOT EXISTS "participant_criteria" JSONB;
