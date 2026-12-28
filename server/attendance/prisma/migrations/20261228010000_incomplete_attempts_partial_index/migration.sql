-- Partial index phục vụ recoverIncompleteAttempts() quét các attempt chưa hoàn tất (result IS NULL).
-- Loại bỏ full-table scan mỗi 5 giây khi bảng attendance_attempts phình lớn.
CREATE INDEX IF NOT EXISTS "idx_attendance_attempts_incomplete_created_at"
  ON "attendance_attempts" ("created_at" ASC, "id" ASC)
  WHERE "result" IS NULL;
