-- Xóa các bảng không còn sử dụng (0 dòng, 0 truy vấn backend) để siết gọn schema PostgreSQL:
-- 1) session_qr_challenges (bảng mồ côi không còn trong schema.prisma) + FK attendance_attempts.qr_challenge_id
-- 2) user_notification_states, notifications, push_tokens + enum NotificationType

-- DropForeignKey (an toàn nếu đã gỡ trước đó)
ALTER TABLE "attendance_attempts" DROP CONSTRAINT IF EXISTS "attendance_attempts_qr_challenge_id_fkey";

-- AlterTable
ALTER TABLE "attendance_attempts" DROP COLUMN IF EXISTS "qr_challenge_id";

-- DropTable (theo thứ tự phụ thuộc FK)
DROP TABLE IF EXISTS "session_qr_challenges";
DROP TABLE IF EXISTS "user_notification_states";
DROP TABLE IF EXISTS "notifications";
DROP TABLE IF EXISTS "push_tokens";

-- DropEnum
DROP TYPE IF EXISTS "NotificationType";
