# Rà soát main và nhánh Phước

Phước `cc11272` đi trước main `ba50973` 7 commit. Cả hai cùng mang các vấn đề dưới đây, trừ chỗ ghi riêng. Đường dẫn backend tính từ `server/attendance/src/` tại từng commit. Đây là kiểm tra tĩnh. Số đo tải của Phước chỉ áp dụng cho bản đã thử.

## Ưu tiên trước khi nộp

1. **Cấu hình có thể gây hiểu nhầm.** `common/policy/policy-loader.service.ts` dòng 286–305 kiểm tra giới hạn số lần thử, cửa sổ thời gian và thời điểm chuẩn bị danh sách. Luồng chạy dùng 3 lần trong `attendance-check-in/checks/attempt.check.ts`, 120 giây trong `attendance-check-in/infra/redis/redis-attendance-check-in.store.ts` và 5 phút trong `attendance-sessions/attendance-sessions.service.ts`. Cần thử với giá trị khác mặc định và thống nhất một nguồn cấu hình.
2. **Riêng main có nguy cơ mất cấu hình khi chạy dev.** `package.json` gọi `scripts/start-ngrok.ps1`. Dòng 128–129 ghi đè hai file .env của admin và mobile bằng URL, có thể xóa cả biến Google Cloud của mobile. Phước đã chuyển sang cập nhật từng khóa.
3. **Nhiều sinh viên chung IP.** `attendance-check-in/attendance-check-in.controller.ts` dòng 57–59 giới hạn challenge 5 lần/phút. Phước chỉ qua 5/300 lượt khi thử chung IP với cấu hình gốc. Bài 10.000 đã nâng giới hạn này. Cần xử lý trường hợp mạng trường khi vẫn duy trì chống lạm dụng.

## Phần tồn đọng sau chuyển đổi

- **Lưu điểm danh.** `attendance-check-in/attendance-check-in.module.ts` dòng 35–42 gắn cả hai token vào RedisAttendanceCheckInStore. Test vẫn gọi PrismaAttendanceCheckInStore và RedisAttendanceCheckinAttemptRepository cũ. Đối chiếu các ca kiểm thử với store đang chạy trước khi bỏ hai bản cũ.
- **Nhật ký.** Không thấy đường import từ main.ts tới `audit-log/audit-log.module.ts`. Auth dùng `common/audit/audit-log.service.ts`, một số luồng khác ghi trực tiếp qua Prisma. Việc dọn module cũ cần giữ các đường ghi hiện tại.
- **Mobile.** Trong `client/mobile-client/src`, cả `api/attendance-check-in.api.ts` và `api/attendance.api.ts` gọi cùng endpoint. Màn hình `app/attendance/[id].tsx` gọi AttendanceAPI.checkIn. Chưa tìm thấy nơi gọi hàm checkIn cũ trong `services/attendance.ts`. File này còn chứa các hàm dựng dữ liệu đang dùng.
- **Kết nối PostgreSQL.** `app.module.ts` dòng 54–55 nạp cả DatabaseModule và PrismaModule. Hai lớp PrismaService trong `common/database` và `prisma` đều có nơi dùng. Phước đã ghi rõ ngân sách mỗi pool tại `docs/STAGING_ROLLOUT_AND_ROLLBACK.md`. Trước khi gộp cần kiểm tra giao dịch và nơi dùng từng client.

Lần theo import TypeScript từ main.ts ở từng bản cho cùng 32 đường dẫn ngoài luồng khởi động, đã loại file spec. Có cả seed, mock và mã dùng riêng cho test. Con số này chỉ dùng để khoanh vùng rà soát. Không có cơ sở xóa cả 32 file.
