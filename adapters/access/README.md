# Adapter quản lý quyền

Tiến trình này phục vụ dashboard trên 127.0.0.1:38083. Attendance Server xác thực JWT, kiểm tra quyền và phạm vi trên từng request. Server chạy độc lập khi chỉ cần quyền trực tiếp. Adapter xác minh phiên qua GET /v2/admin/auth/access của server trước khi quản lý nhóm. Mobile và SDK không gọi adapter này.

## Chuẩn bị

Từ gốc repo, đặt DATABASE_URL trỏ tới đúng DB dùng cho migration. Đặt ACCESS_DATABASE_URL trỏ **cùng DB** bằng tài khoản kết nối của adapter. ATTENDANCE_URL mặc định là http://127.0.0.1:38000. Chỉ dùng HTTP trên loopback. Không dùng chung thông tin đăng nhập DB giữa các dịch vụ khi vận hành. Tài khoản chạy migration cần quyền tạo principal PostgreSQL. Tài khoản chạy API cần được cấp gps_attendance_local, tài khoản chạy adapter cần gps_access_adapter. Không cấp tài khoản API quyền của adapter.

```sh
pnpm build:shared
pnpm -C server exec prisma migrate deploy
pnpm -C server exec prisma generate
pnpm setup:access
```

Với DB demo mới, chạy thêm hai lệnh sau đúng một lần. Dữ liệu mẫu có mật khẩu dễ đoán, chỉ dùng trên localhost. Lệnh thứ hai từ chối nếu đã có quyền trực tiếp.

```sh
pnpm -C server exec prisma db seed
pnpm -C adapters/access run setup --demo
```

Chạy `pnpm dev:attendance`, `pnpm dev:access` và `pnpm dev:admin` ở các terminal riêng. Đặt VITE_API_BASE_URL của dashboard và ATTENDANCE_URL của adapter trỏ cùng API. Vite chuyển /access/v2/* đến adapter và bỏ tiền tố /access. Khi phục vụ file tĩnh, cấu hình reverse proxy tương tự. Nếu đổi ACCESS_PORT, sửa đích proxy tương ứng. Khi adapter không hoạt động, dashboard vẫn đăng nhập trực tiếp được, các chức năng quản lý nhóm và tạo tài khoản theo nhóm sẽ ẩn.

## Dữ liệu và nâng cấp

- Migration 20261219010000 chuyển dữ liệu nhóm cũ sang schema access_adapter nếu có, đồng thời hợp quyền theo người dùng. Không chỉnh migration đã áp dụng. Các mã ngoài cũ giữ nguyên để bảo toàn grant có đích. DB trống không có bảng nhóm trước khi cài adapter.
- Schema public chỉ chứa quyền thực thi trong user_access. API nội bộ đọc quyền này theo phiên. Tài khoản tạo trực tiếp qua POST /v2/accounts không tự được cấp quyền. Không truyền groupId, role hay grants tới Attendance Server.
- Schema access_adapter lưu roles, memberships và audit riêng. Adapter tạo tài khoản theo nhóm, quản lý phân công và tính lại quyền trong cùng giao dịch PostgreSQL. Nó là nguồn ghi duy nhất cho user_access của người dùng do adapter quản lý. Adapter từ chối gán nhóm đầu tiên nếu đã có quyền trực tiếp (409). Không trộn cấp quyền thủ công và cấp qua nhóm cho cùng người vì lần tính lại sẽ thay thế toàn bộ quyền của người đó.
- Trên DB không có dữ liệu mẫu, cấp quản trị gốc qua thao tác vận hành tin cậy bằng cách thêm membership admin và gọi project trong cùng transaction của adapter. API không cho phép tự cấp quyền quản trị.
- Chi tiết API trong [tài liệu quyền v2](../../docs/integration/permissions-v2.md). Chạy `pnpm test:access` với POSTGRES_RECOVERY_TEST_URL và DATABASE_URL cùng trỏ tới DB thử đã migrate. Test tạo schema và dữ liệu riêng, không dùng DB đang vận hành.
