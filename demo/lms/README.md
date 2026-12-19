# LMS demo

Xem [kịch bản demo tích hợp 3–5 phút và checklist D1–D3](../../plans/lms-03-completion-and-attendance.md) để chuẩn bị điện thoại, buổi đã chốt và chạy thử trước báo cáo.

Đặc tả kiến trúc, dữ liệu, API và giới hạn hiện tại:
[`spec/README.md`](spec/README.md).

LMS nhỏ nhưng có dữ liệu SQLite thật: đơn vị, người dùng, lớp, enrollment và
phiên do LMS tạo. Deno service là chủ dữ liệu LMS; Attendance chỉ nhận dữ liệu
qua REST API. Code được chia theo `database`, `courses`, `students`,
`integration` và `http` thay vì dồn vào một script.

```text
src/
  auth/          # xác thực web và mobile bằng tài khoản LMS
  attendance-summary/ # Báo cáo theo buổi từ Attendance
  courses/       # lớp, roster, tòa nhà và phiên LMS
  database/      # repository contract và SQLite implementation
  http/          # router cùng contract test
  integration/   # Attendance gateway, client và orchestration
  students/      # unit và user directory
  main.ts        # composition root
```

## Chạy LMS với Attendance dùng chung

Một server Attendance phục vụ dashboard và API tích hợp. PostgreSQL của Attendance lưu User và quyền. SQLite của LMS giữ tài khoản, mã và ID Attendance đã xác nhận. Mỗi mã phải đại diện cho cùng một người ở cả hai bên.

Từ gốc repo, chạy Attendance với migration mới và đặt DATABASE_URL của tài khoản vận hành trong terminal cấp khóa. Dùng Node 24 và PowerShell 7. Ví dụ sau chỉ dành cho demo, cấp các quyền trong adapter cho một khóa mới. Lưu khóa trong kho bí mật của backend LMS và dùng lại khi khởi động lại.

```powershell
$env:INTEGRATION_API_KEY = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
node demo/lms/demo-key.mjs
$env:ATTENDANCE_INTEGRATION_URL = 'https://gps-api.imxuanmanh.io.vn/v2/integration'
docker compose -f docker-compose.lms-demo.yml up -d --build --wait lms
pnpm -C demo/lms/lms-web build
pnpm -C demo/lms/lms-web exec vite preview --host 127.0.0.1 --port 38082 --strictPort
```

LMS Web tại https://lms.imxuanmanh.io.vn gọi https://lms-api.imxuanmanh.io.vn. Cổng LMS Web là 38082, API là 38100. Chạy Expo riêng ở 8081. Giới hạn truy cập vì tài khoản mẫu dùng mật khẩu công khai.

Khi chuyển từ database thử nghiệm, đối chiếu mã và quyền trước. Trong LMS chọn Tích hợp Attendance và đồng bộ lại để cập nhật ID. Không sao chép ID cũ sang database mới. Không dùng thao tác này để di chuyển lịch sử phiên.

## Cài đặt và chạy

Chạy `pnpm -C demo/lms install --frozen-lockfile` từ gốc repository để cài web và mobile.
Lệnh này dùng lockfile riêng của LMS. Backend Deno có thể chạy độc lập.
Expo đọc trực tiếp mã TypeScript trong `packages/shared/src` và `packages/attendance-client/src`
qua alias trong `mobile-client/tsconfig.json`. Giữ hai thư mục đó trong checkout, không cần build SDK trước.

Chạy từng lệnh dưới đây ở terminal riêng từ gốc repository.

```bash
pnpm dev:lms
pnpm dev:lms-web
pnpm dev:mobile
```

Yêu cầu Deno >= 2.2 vì SQLite dùng `node:sqlite`. Copy `.env.example` thành
biến môi trường tương ứng. Cấp khóa và giới hạn theo [hướng dẫn v2](../../docs/integration/permissions-v2.md).
Để ký điểm danh, cài bản native bằng `pnpm -C demo/lms/mobile-client exec expo run:android`
hoặc `expo run:ios` trên macOS. Expo Go thiếu module AttendanceKey.
Mỗi lần điểm danh dùng userId và nonce từ challenge do Attendance cấp.
Mobile xác thực hoàn toàn tại LMS. Module `integration` chỉ chuyển tiếp bốn thao
tác nghiệp vụ sang `ATTENDANCE_INTEGRATION_URL` bằng `INTEGRATION_API_KEY` và
mã sinh viên đã xác thực; token LMS không được gửi sang Attendance.

Với tệp .env mẫu, web chạy tại `http://localhost:38082`, API tại `http://localhost:38100`.
Đặt `EXPO_PUBLIC_API_URL` trong `mobile-client/.env` theo địa chỉ máy chạy API mà điện thoại truy cập được.
Trên web có thể tạo phiên trực tiếp từ lớp học; LMS tự đồng bộ Unit, User và
roster trước khi gọi Attendance. Mã phiên ngoài là duy nhất trong Attendance.

Tài khoản demo:

- Admin: `admin` / `demo123`
- Giảng viên: `gv001` / `demo123`
- Sinh viên: `sv001` / `demo123`

Seed hiện có 8 Unit, 3 giảng viên (`gv001`–`gv003`), 20 sinh viên
(`sv001`–`sv020`) và 12 lớp, mỗi lớp đều có roster. Mọi account seed dùng mật
khẩu `demo123`.

LMS phân loại tài khoản đăng nhập thành `admin`, `lecturer`, `student`. Web cho phép
`admin`/`lecturer`; mobile chỉ cho phép `student`. Vai trò đăng nhập chỉ dùng cho các chức năng LMS. Tài khoản mới có danh sách quyền điểm danh rỗng trừ khi admin chọn cấp quyền. Các [tài khoản demo](src/database/demo-grants.ts) có quyền được gán sẵn khi tạo dữ liệu mẫu.

Trong Quản trị đào tạo → Nhân sự → Quyền điểm danh, chọn người dùng rồi đánh dấu các quyền cần cấp. Tên và mô tả nằm trong [adapter](src/integration/attendance-labels.ts). Mã và phạm vi hợp lệ được kiểm tra theo [shared](../../packages/shared/src/api/permissions/catalog.ts). Khi đồng bộ, Attendance chỉ nhận hồ sơ và quyền trực tiếp.

Giao diện gồm đăng nhập, bảng điều khiển, danh sách khóa học, tạo/hủy phiên điểm
danh theo tòa nhà và báo cáo từng lời gọi. LMS gọi Attendance API thật theo
`ATTENDANCE_INTEGRATION_URL`; lỗi kết nối hoặc API key được trả về giao diện,
không tự chuyển sang dữ liệu mock.

## Báo cáo và đồng bộ

`GET /api/classes/:classId/attendance-summary` dùng `POST /v2/integration/analytics/query`.
LMS tra mã phiên theo lớp và người tạo. Giảng viên phụ trách và admin xem báo cáo.
Chỉ giảng viên phụ trách cập nhật điểm và gửi cảnh báo. Sinh viên xem dữ liệu
của mình qua `GET /v0/lms/grades/me`.

Tỷ lệ tính theo số buổi có mặt hoặc muộn chia cho số buổi đã chốt thuộc danh
sách điểm danh của sinh viên sau khi trừ buổi có phép. Mẫu số 0 cho kết quả
`null`. Thiếu bản ghi hoặc chưa đồng bộ sẽ chặn tổng hợp. Điểm đã lưu trước
khi chuyển nguồn cần giảng viên xác minh. Cảnh báo cũ được cách ly trong SQLite.

LMS ghi thay đổi cùng việc đồng bộ trong một giao dịch SQLite. Worker chạy mỗi
5 giây, tự thử lại lỗi mạng, 429 và 5xx. Admin kiểm tra và thử lại ở trang
Tích hợp Attendance. Khi mất phản hồi tạo phiên, LMS tra externalId trước khi
gửi lại. Dùng một tiến trình LMS cho mỗi tệp SQLite. Token nằm trong bộ nhớ
nên khởi động lại cần đăng nhập lại. Khóa tài khoản thu hồi phiên LMS.

## API quản trị directory

Đăng nhập `POST /api/auth/login` bằng tài khoản admin, rồi gửi token LMS trong
`Authorization: Bearer <token>`.

```http
POST /api/admin/units
Content-Type: application/json

{"code":"KTPM","name":"Khoa Phần mềm","parentCode":"DLU"}
```

```http
POST /api/admin/users
Content-Type: application/json

{"code":"SV100","fullname":"Sinh viên mới","role":"student","unitCode":"KTPM","username":"sv100","password":"demo1234"}
```

Chỉ admin LMS có quyền dùng GET /api/admin/attendance-permissions để xem danh sách quyền đã lưu và PUT cùng đường dẫn để thay thế quyền cho từng mã. Ví dụ cấp quyền xem hồ sơ và lịch cá nhân.

```json
{"code":"SV100","grants":[{"permission":"user.read","scope":"own"},{"permission":"session.mine","scope":"own"}]}
```

Gửi grants rỗng để thu hồi toàn bộ quyền điểm danh. Để cấp quyền ngay khi tạo người dùng, thêm trường sau vào body đăng ký.

```json
{"grants":[{"permission":"user.read","scope":"own"},{"permission":"session.mine","scope":"own"},{"permission":"attendance.checkin","scope":"own"},{"permission":"session.read","scope":"own"}]}
```

LMS gọi PUT /v2/integration/users rồi PUT và GET /v2/integration/users/SV100/permissions. Chỉ coi là thành công khi data.sync là SYNCED và data.attendance có code, userId cùng grants đã đối chiếu. POST /api/integration/sync bằng token quản trị đồng bộ toàn bộ danh mục, bao gồm tài khoản ADMIN. Thao tác toàn bộ thay thế quyền bằng danh sách đã lưu tại LMS. Đồng bộ hồ sơ thông thường giữ quyền đã xác nhận. Nguồn phải cho phép mọi quyền được chọn. Chạy demo v2 với volume mới, giữ nguyên volume v1.

Tạo lớp bắt buộc gửi toàn bộ roster:

```http
POST /api/admin/classes
Content-Type: application/json

{"code":"NEW101","name":"Lớp học mới","lecturerCode":"GV001","studentCodes":["SV001","SV002","SV100"]}
```

Role được tạo chỉ có `lecturer` hoặc `student`; admin chỉ được cấp bằng
seed/ops. Lớp ánh xạ thành Tag và danh sách sinh viên thành Tag assignments.
