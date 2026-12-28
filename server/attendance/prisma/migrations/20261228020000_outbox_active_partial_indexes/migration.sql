-- Partial indexes cho monitoring.service.ts và dọn dẹp retention trên attendance_checkin_outbox.
-- Giúp đếm backlog/DLQ và tìm event cũ nhất chỉ quét các dòng chưa xử lý thay vì toàn bộ bảng.
CREATE INDEX IF NOT EXISTS "idx_attendance_checkin_outbox_active_created_at"
  ON "attendance_checkin_outbox" ("created_at" ASC)
  WHERE "status" IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS "idx_attendance_checkin_outbox_failed"
  ON "attendance_checkin_outbox" ("id")
  WHERE "status" = 'failed';

CREATE INDEX IF NOT EXISTS "idx_attendance_checkin_outbox_processed_at"
  ON "attendance_checkin_outbox" ("processed_at" ASC)
  WHERE "status" = 'processed';
