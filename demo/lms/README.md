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

Attendance lưu hồ sơ và quyền điểm danh trong PostgreSQL. LMS lưu tài khoản học vụ, lớp và mẫu quyền trong SQLite. Hai hệ thống nhận diện cùng một người qua mã. Chỉ đồng bộ khi đã đối chiếu mã với dữ liệu sẵn có.

Trên máy báo cáo đã cấu hình, dùng [start-demo.cmd](../../start-demo.cmd) để chạy cả hệ thống. Các bước dưới đây dành cho phát triển với Attendance và hai giao diện chạy ngoài Docker.

### 1. Chuẩn bị Attendance

Chạy từ gốc nhánh `integration/lms`. Dùng Node 24, pnpm 11.12, Docker Compose và PowerShell 7. Hoàn thành [cài đặt và migration Attendance](../../README.md#cài-đặt), khởi động `pnpm dev:attendance` ở terminal riêng và kiểm tra `http://127.0.0.1:38000/health`. Cả database và Redis phải báo `up`.

LMS trong Docker cần truy cập được `https://<máy-chủ-Attendance>/v2/integration` với chứng chỉ hợp lệ. Dùng địa chỉ HTTPS của máy chủ demo hoặc tunnel trỏ về cổng 38000. Đặt `TRUST_PROXY` của Attendance đúng với proxy đang dùng. Trong container, `127.0.0.1` trỏ về chính container.

### 2. Cấu hình khóa cho backend LMS

Nếu đã có khóa và URL trong `.env` ở gốc repo, chuyển tới bước 3. Với database demo mới, đặt `DATABASE_URL` giống `server/.env`. Ví dụ dưới đây dùng cổng mặc định của Compose. Chỉ cấp khóa trên database demo của bạn.

```powershell
$env:DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5430/gps_attendance'
$env:INTEGRATION_API_KEY = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
node demo/lms/demo-key.mjs
if ($LASTEXITCODE -ne 0) { throw 'Không tạo được khóa LMS' }
$env:ATTENDANCE_INTEGRATION_URL = Read-Host 'URL HTTPS kết thúc bằng /v2/integration'
Add-Content .env -Value @("", "INTEGRATION_API_KEY=$env:INTEGRATION_API_KEY", "ATTENDANCE_INTEGRATION_URL=$env:ATTENDANCE_INTEGRATION_URL")
```

Giữ khóa ở backend, không commit `.env` hoặc đưa vào Expo/Vite. Đọc thêm [hướng dẫn API v2](../../docs/integration/permissions-v2.md).

### 3. Khởi động LMS và cấp quyền demo

```powershell
docker compose up -d --no-deps --build --wait lms
docker compose ps
```

**Trên database demo mới, chạy lệnh sau trước lần đồng bộ danh mục đầu tiên.**

```powershell
docker compose exec -T lms deno task seed:permissions
```

Lệnh lấy ba mẫu từ SQLite, tạo hồ sơ còn thiếu qua Attendance API và chỉ cấp quyền cho mã vừa tạo. Trên database sạch có 24 mã mới. Lần chạy lại sẽ báo 0 nếu đủ mã. Lệnh bỏ qua cả người dùng đã bị thu hồi hết quyền. Nếu đã đồng bộ trước hoặc quá trình bị gián đoạn sau khi tạo hồ sơ, vào **Nhân sự → Quyền điểm danh** để kiểm tra và cấp thủ công cho mã bị thiếu.

| Mã demo | Mẫu | Số quyền mặc định |
| --- | --- | ---: |
| ADMIN | Xem báo cáo | 4 |
| GV001 đến GV003 | Giảng viên | 6 |
| SV001 đến SV020 | Sinh viên | 3 |

### 4. Chạy LMS Web

```powershell
pnpm -C demo/lms/lms-web build
pnpm dev:lms-web
```

Mở http://localhost:38082. Đăng nhập admin, chọn **Tích hợp Attendance** để đồng bộ danh mục và lớp. Kiểm tra quyền GV001, SV001 trước khi tạo phiên. Web cục bộ chuyển tiếp `/api` tới cổng 38100. Khi dùng tên miền `lms.imxuanmanh.io.vn`, web gọi `https://lms-api.imxuanmanh.io.vn`.

Backend LMS đã chạy trong Compose. Chỉ dùng `pnpm dev:lms` khi phát triển bằng Deno trực tiếp sau khi dừng container LMS. Cách chạy trực tiếp dùng `demo/lms/.env` và SQLite cục bộ riêng. Không chạy cả hai cùng cổng.

### 5. Kiểm thử Android qua USB

Khi Attendance dùng `INTEGRITY_MODE=play`, lấy `EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER` từ `client/mobile-client/.env` của standalone cho `demo/lms/mobile-client/.env`. Đặt `EXPO_PUBLIC_MOCK_INTEGRITY=false` và giữ URL API của LMS. Build lại APK sau khi thay đổi.

Trong `server/.env`, giữ `GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME=com.nhom09.gpsattendance` cho standalone và đặt `GOOGLE_PLAY_INTEGRITY_INTEGRATION_PACKAGE_NAME=com.nhom09.dlulms` cho API tích hợp. Hai bản demo dùng chung dự án Google Cloud và chứng chỉ ký khi chạy chế độ sideload. Nếu để trống biến thứ hai, server dùng tên gói standalone cho cả hai.

Cần Android SDK, ADB và bản native có module `AttendanceKey`. Expo Go không ký được yêu cầu điểm danh. Kết nối điện thoại và kiểm tra `adb devices` hiển thị trạng thái `device`.

```powershell
$env:EXPO_PUBLIC_API_URL = 'http://127.0.0.1:38100'
adb reverse tcp:38100 tcp:38100
adb reverse tcp:8081 tcp:8081
# Lần đầu nếu chưa cài ứng dụng debug
pnpm -C demo/lms/mobile-client exec expo run:android --device --no-bundler
pnpm -C demo/lms/mobile-client exec expo start --localhost --port 8081
```

Nếu 8081 trên máy đang phục vụ ứng dụng khác, đổi cổng Metro thành 8083 và dùng `adb reverse tcp:8081 tcp:8083`. Mở **DLU LMS** trên điện thoại. Đăng nhập giảng viên trên web, tạo phiên cho lớp có SV001 và chọn địa điểm thực tế. Đăng nhập SV001 trên điện thoại, tải lại danh sách, điểm danh và đối chiếu kết quả trên web. Khi ngắt USB, dùng địa chỉ HTTPS mà điện thoại truy cập được cho `EXPO_PUBLIC_API_URL` và khởi động lại Metro.

Tài khoản demo:

- Admin: `admin` / `demo123`
- Giảng viên: `gv001` / `demo123`
- Sinh viên: `sv001` / `demo123`

Seed hiện có 8 Unit, 3 giảng viên (`gv001`–`gv003`), 20 sinh viên
(`sv001`–`sv020`) và 12 lớp, mỗi lớp đều có roster. Mọi account seed dùng mật
khẩu `demo123`.

LMS phân loại tài khoản đăng nhập thành `admin`, `lecturer`, `student`. Web cho phép
`admin`/`lecturer`; mobile chỉ cho phép `student`. Vai trò đăng nhập chỉ dùng cho các chức năng LMS. Tài khoản mới có danh sách quyền điểm danh rỗng trừ khi admin chọn cấp quyền. SQLite lưu ba mẫu quyền dùng lại (Sinh viên, Giảng viên, Xem báo cáo). Khi tạo tài khoản hoặc sửa quyền, chọn mẫu rồi điều chỉnh từng mục trước khi lưu. Mẫu chỉ sao chép lựa chọn một lần. Thay đổi mẫu không đổi quyền của người đã tạo.

Trong Quản trị đào tạo → Nhân sự → Quyền điểm danh, chọn người dùng rồi đánh dấu các quyền cần cấp. Tên và mô tả nằm trong [adapter](src/integration/attendance-labels.ts). Mã và phạm vi hợp lệ được kiểm tra theo [shared](../../packages/shared/src/api/permissions/catalog.ts). Khi lưu, LMS so sánh quyền lúc mở form với quyền hiện tại. Nếu có thay đổi, form tải lại và yêu cầu kiểm tra. Dashboard cũng kiểm tra trước khi lưu. Hai lần ghi đồng thời vẫn có thể xung đột nếu diễn ra giữa bước kiểm tra và bước ghi.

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

Chỉ admin LMS được dùng GET /api/admin/attendance-templates để đọc mẫu, GET /api/admin/attendance-permissions để đọc quyền hiện tại từ Attendance và PUT cùng đường dẫn để chỉnh quyền thuộc danh mục LMS. Gửi kèm trường expected chứa toàn bộ grants từ lần đọc trước để nhận HTTP 409 nếu quyền đã thay đổi. Client cũ bỏ qua trường này sẽ không được kiểm tra xung đột. Ví dụ cấp quyền xem hồ sơ và lịch cá nhân.

```json
{"code":"SV100","grants":[{"permission":"user.read","scope":"own"},{"permission":"session.mine","scope":"own"}]}
```

Gửi grants rỗng để thu hồi các quyền nằm trong danh mục LMS. Để cấp quyền ngay khi tạo người dùng, thêm trường sau vào body đăng ký.

```json
{"grants":[{"permission":"user.read","scope":"own"},{"permission":"session.mine","scope":"own"},{"permission":"attendance.checkin","scope":"own"},{"permission":"session.read","scope":"own"}]}
```

Khi tạo tài khoản, LMS đồng bộ hồ sơ và cấp thêm các quyền đã chọn qua Attendance. Gửi lại yêu cầu tạo tài khoản đã tồn tại chỉ đọc lại quyền. Nếu data.attendance là null, hãy kiểm tra kết nối và cấp lại quyền trong mục Quyền điểm danh sau khi đồng bộ hồ sơ thành công.

Attendance là nơi duy nhất lưu quyền của từng người. LMS đọc GET /v2/integration/users/{code}/permissions, gửi chênh lệch qua PUT với grant hoặc revoke và đọc lại để xác nhận. Nếu gián đoạn giữa hai thao tác, mở lại mục Quyền điểm danh để kiểm tra trước khi lưu tiếp. POST /api/integration/sync chỉ đồng bộ danh mục, không cấp hoặc thu hồi quyền. Dữ liệu quyền cũ trong SQLite không còn được đọc hay cập nhật.

Tạo lớp bắt buộc gửi toàn bộ roster:

```http
POST /api/admin/classes
Content-Type: application/json

{"code":"NEW101","name":"Lớp học mới","lecturerCode":"GV001","studentCodes":["SV001","SV002","SV100"]}
```

Role được tạo chỉ có `lecturer` hoặc `student`; admin chỉ được cấp bằng
seed/ops. Lớp ánh xạ thành Tag và danh sách sinh viên thành Tag assignments.
