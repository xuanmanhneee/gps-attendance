# Rút gọn tên 5 module NestJS trong server

Đọc AGENTS.md và toàn bộ docs/conventions/ trước khi sửa. Kiểm tra `git status` và `git diff` để giữ nguyên các thay đổi đang làm dở, đặc biệt trong records và sessions. Chỉ đổi tên nội bộ, giữ nguyên hành vi.

| Thư mục hiện tại | Thư mục mới | Class module mới |
|---|---|---|
| attendance-check-in | check-in | CheckInModule |
| attendance-sessions | sessions | SessionsModule |
| attendance-record | records | RecordsModule |
| attendance-review | reviews | ReviewsModule |
| attendance-validation | check-in-validation | CheckInValidationModule |

## Việc cần làm

- [x] Đổi tên thư mục trong `src/` và `test/`, file và class module, service, controller tương ứng. Ví dụ `AttendanceRecordsService` thành `RecordsService`, `AttendanceSessionQueryService` thành `SessionQueryService`.
- [x] Cập nhật import, export, đăng ký NestJS, mock, fixture, spy và mọi nơi gọi. Đồng bộ alias trong `tsconfig.json`, Jest `moduleNameMapper` trong `package.json` và cấu hình e2e nếu có tham chiếu.
- [x] Cập nhật ví dụ tên file và đường dẫn trong tài liệu hiện hành. Giữ nguyên các ví dụ về URL API.

## Giới hạn

Giữ nguyên tên domain model, DTO, repository, DI token, Prisma schema, migration, Redis key, route, payload, error code và shared types. Không sửa client hay logic nghiệp vụ. Tránh thay thế hàng loạt chuỗi `attendance`, nhất là trong `AttendanceSession` và `AttendanceRecord`.

## Nghiệm thu

- [x] Không còn import, alias hay tham chiếu đến class và đường dẫn nội bộ cũ. Kiểm tra cả các module ngoài nhóm trên.
- [x] Chạy `pnpm -C server build` và `pnpm -C server test --runInBand`. Chạy `pnpm -C server test:e2e --runInBand` nếu có môi trường test phù hợp. Ghi rõ lỗi có sẵn hoặc phần chưa kiểm chứng.
- [x] Kiểm tra `git diff --check` và đối chiếu với thay đổi ban đầu để bảo đảm không mất code đang làm dở.

## Kết quả kiểm tra ngày 15/12/2026

- Build sạch và `git diff --check` đều đạt. Đã đối chiếu 77 file di chuyển với `HEAD`. Không còn tham chiếu nội bộ cũ trong mã nguồn, test và cấu hình server.
- Jest trước và sau khi đổi tên đều có 158 test đạt. Bốn test tích hợp Redis tự bỏ qua do thiếu `REDIS_SCHEDULER_TEST_URL`. Các cảnh báo `ts-jest` về `isolatedModules` và `allowJs` đã có từ trước.
- Khởi tạo `AppModule` với Prisma và Redis giả lập, kiểm tra ba request HTTP và so sánh tài liệu OpenAPI. Cả 32 đường dẫn và toàn bộ `operationId` giữ nguyên.
- Chưa chạy E2E với dịch vụ thật vì PostgreSQL và Redis cục bộ không hoạt động. Jest nhận diện được `test/app.e2e-spec.ts`. Test này đang mong đợi `Hello World!` nhưng `GET /` đã trả `GPS Attendance API is running` từ trước khi đổi tên.
