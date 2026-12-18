# Tên nội bộ của module NestJS

Trong `sessions`, `records`, `reviews`, `check-in`, `check-in-validation` và
`analytics`, bỏ tiền tố `attendance-`, `Attendance` và `ATTENDANCE_` khi tên
module đã thể hiện rõ ngữ cảnh. Dùng tên ngắn tương ứng cho biến được inject,
import, mock, test và đường dẫn trong tài liệu.

| Thành phần | File | Tên trong code |
|---|---|---|
| Module, service, controller | `sessions.service.ts` | `SessionsService` |
| Model | `session.model.ts` | `AttendanceSession` |
| DTO | `create-session.dto.ts` | `CreateSessionDto` |
| Interface repository | `session.repository.ts` | `ISessionRepository` |
| DI token | `session.repository.token.ts` | `SESSION_REPOSITORY` |
| Implementation | `prisma-session.repository.ts` | `PrismaSessionRepository` |
| Buffer | `redis-record.buffer.ts` | `RedisRecordBuffer` |
| Test | `redis-record.buffer.spec.ts` | `describe('RedisRecordBuffer', ...)` |

Tên module, service chính và controller theo tên thư mục. Với tài nguyên,
dùng danh từ số ít như `session`, `record`, `review`. Viết thống nhất
`check-in` trong tên file, `CheckIn` trong class và `CHECK_IN` trong token.
File chứa nhiều token của cùng nhóm có thể dùng `record.token.ts` hoặc
`check-in.token.ts`. Chuỗi mô tả của `Symbol` trùng với tên hằng.

## Ranh giới khi đổi tên

- Giữ tên model `AttendanceSession` và `AttendanceRecord` để phân biệt với
  phiên đăng nhập và kiểu `Record` của TypeScript.
- Giữ nguyên Prisma schema, migration, Redis key, tên job, shared types,
  route, payload và mã lỗi công khai.
- Giữ tên schema OpenAPI đã phát hành bằng `@ApiSchema` khi đổi tên DTO.
  Khi đổi controller, kiểm tra cả `operationId` dùng để sinh client.
- Rà import, alias, đăng ký DI, fixture và mock. Build server, chạy test và
  so sánh OpenAPI trước và sau khi đổi tên.
