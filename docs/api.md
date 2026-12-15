# API hiện tại

Tài liệu này phản ánh controller và contract đang có trong repo. Swagger chạy tại
`GET /api-docs` khi phát triển. Ở production, chỉ bật khi đặt `ENABLE_SWAGGER=true`.

## Quy ước chung

- Các route có tiền tố `/v0` giữ nguyên như bảng bên dưới. `tags` và `units`
  hiện chưa dùng tiền tố này.
- Route yêu cầu JWT nhận header `Authorization: Bearer <accessToken>`.
- `userId` trong JWT là `User.id`, không phải `Account.id`.
- Role hệ thống: `admin`, `organizer`, `participant`.
- Response thành công được global interceptor bọc thành:

```json
{
  "success": true,
  "data": {}
}
```

- Response lỗi nghiệp vụ có dạng:

```json
{
  "success": false,
  "code": "ATTENDANCE_SESSION_NOT_FOUND",
  "message": "Không tìm thấy session"
}
```

Các endpoint trả `void` hiện chỉ có field `success` sau khi serialize.

## Authentication

| Method | Path                     | Quyền                                             | Body                     | Data trả về                     |
| ------ | ------------------------ | ------------------------------------------------- | ------------------------ | ------------------------------- |
| `POST` | `/v0/user/auth/login`    | Public; chỉ tài khoản `participant`               | `{ username, password }` | `{ accessToken, refreshToken }` |
| `POST` | `/v0/user/auth/refresh`  | Public                                            | `{ refreshToken }`       | `{ accessToken, refreshToken }` |
| `POST` | `/v0/admin/auth/login`   | Public; chỉ `admin` hoặc `organizer`              | `{ username, password }` | `{ accessToken, refreshToken }` |
| `POST` | `/v0/admin/auth/refresh` | Public; token phải thuộc `admin` hoặc `organizer` | `{ refreshToken }`       | `{ accessToken, refreshToken }` |
| `POST` | `/v0/user/auth/logout`   | Public; refresh token là credential               | `{ refreshToken }`       | `null`                          |
| `POST` | `/v0/admin/auth/logout`  | Public; refresh token là credential               | `{ refreshToken }`       | `null`                          |

`logout` thu hồi refresh token được gửi lên (idempotent, token không tồn tại
vẫn trả thành công). Access token đã cấp vẫn dùng được đến khi hết hạn (15
phút) vì JWT không được kiểm tra lại với DB ở mỗi request.

### Giới hạn tốc độ

Login, refresh và logout trả `429` với code `TOO_MANY_REQUESTS` khi vượt:

- **Theo username**: tối đa `LOGIN_MAX_FAILURES` (mặc định 10) lần đăng nhập
  trong `LOGIN_FAILURE_WINDOW_SEC` (mặc định 300 giây). Mỗi lần thử được tính
  trước khi xác thực và bộ đếm được xoá khi đăng nhập đúng. Kẻ xấu có thể cố ý
  khoá tạm một username; đổi lại không thể dò mật khẩu.
- **Theo IP**: `AUTH_IP_LIMIT_PER_MIN` (mặc định 1000) yêu cầu/phút. Mức này đủ
  cho cả một giảng đường dùng chung NAT đăng nhập cùng lúc. Khi chạy sau proxy
  phải đặt `TRUST_PROXY`, nếu không mọi client dùng chung bộ đếm của proxy.

Bộ đếm nằm trong Redis nên dùng chung giữa các instance. Nếu Redis lỗi, giới
hạn bị bỏ qua (fail-open) để không chặn đăng nhập.

## Attendance sessions

| Method  | Path                                            | Quyền                         | Body/query                       | Data trả về                                |
| ------- | ----------------------------------------------- | ----------------------------- | -------------------------------- | ------------------------------------------ |
| `POST`  | `/v0/attendance-sessions`                       | JWT, `organizer`              | `CreateAttendanceSessionRequest` | `AttendanceSessionResponse`                |
| `PATCH` | `/v0/attendance-sessions/:id`                   | JWT, organizer tạo phiên      | `UpdateAttendanceSessionRequest` | `AttendanceSessionResponse`                |
| `PATCH` | `/v0/attendance-sessions/:id/cancel`            | JWT, organizer tạo phiên      | Không có                         | `AttendanceSessionResponse`                |
| `GET`   | `/v0/attendance-sessions`                       | JWT, `admin` hoặc `organizer` | Không có                         | `AttendanceSessionResponse[]`              |
| `GET`   | `/v0/attendance-sessions/created-by-me`         | JWT, `organizer`              | Không có                         | `AttendanceSessionResponse[]`              |
| `GET`   | `/v0/attendance-sessions/created-by?userId=:id` | JWT, `admin`                  | Query `userId`                   | `AttendanceSessionResponse[]`              |
| `GET`   | `/v0/attendance-sessions/me`                    | JWT                           | Không có                         | `MyAttendanceSessionResponse[]`            |
| `GET`   | `/v0/attendance-sessions/:id`                   | JWT, `admin` hoặc `organizer` | Không có                         | `AttendanceSessionDetailResponse`          |
| `GET`   | `/v0/attendance-sessions/:id/criteria`          | JWT, organizer tạo phiên      | Không có                         | `{ criteria: UserFilterCriteria \| null }` |

`MyAttendanceSessionResponse` cố ý **không có** `latitude`, `longitude`,
`radius`: server tự quyết định hợp lệ, nên participant không cần biết vị trí
phiên, và nếu biết thì có thể gửi check-in giả đúng tọa độ mà không cần giả GPS.
Organizer và admin vẫn thấy đầy đủ.

`participantCriteria` phải chứa ít nhất một điều kiện trong `unitFilter`,
`tagFilter` hoặc `codeFilter`. Include của các filter được hợp, sau đó áp dụng
exclude. Khi phiên đang mở chỉ được sửa `closeAt`; sau khi roster được khởi tạo
thì không được sửa criteria.

Roster gồm mọi user khớp criteria, không phân biệt role: criteria là nơi quyết
định ai thuộc phiên, server không lọc thêm. Lưu ý đăng nhập mobile chỉ dành cho
`participant`, nên user role khác có trong roster sẽ ở trạng thái `absent` trừ
khi được xử lý thủ công. Roster được khởi tạo lúc `openAt − 5 phút`: nếu
thời điểm đó đã qua khi tạo phiên, việc khởi tạo chạy ngay trong request
`POST`; nếu chưa, job `attendance:init-roster` chạy đúng thời điểm đó.

## Check-in

### `POST /v0/attendance/check-in`

Quyền: JWT. Cooldown theo user và session là 10 giây, được kiểm tra trước
validation.

Body:

```json
{
  "sessionId": 1,
  "location": {
    "latitude": 11.9404,
    "longitude": 108.4583,
    "accuracy": 10,
    "timestamp": 1793760000000,
    "isMockLocation": false
  },
  "device": {
    "deviceId": "installation-uuid",
    "platform": "android",
    "model": "Pixel 8"
  },
  "integrity": {
    "integrityToken": null,
    "nonce": null
  }
}
```

`integrity.nonce` lấy từ `POST /v0/attendance/challenge`; chỉ bắt buộc khi server
bật xác minh integrity (`INTEGRITY_MODE`, xem bên dưới).

Data trả về là discriminated union:

```json
{ "status": "VALID" }
```

```json
{
  "status": "REVIEW",
  "reasons": ["LOW_ACCURACY"]
}
```

```json
{
  "status": "REJECTED",
  "reasons": ["MOCK_LOCATION"]
}
```

`VALID` ghi `present` và giữ thiết bị. `REVIEW` vẫn là `absent`, chỉ lưu reasons
trong Redis và không giữ thiết bị. `REJECTED` không ghi record mới vào buffer.

Kết quả được quyết định bằng luật, không còn chấm điểm:

| Kết quả | Điều kiện (lý do) |
| --- | --- |
| `REJECTED` | `MOCK_LOCATION` (cờ vị trí giả), `INVALID_LOCATION_TIMESTAMP` (dữ liệu vị trí cũ quá 2 phút hoặc ở tương lai), `OUT_OF_RANGE` (`khoảng cách + accuracy` vượt bán kính), `INTEGRITY_FAILED` (bằng chứng sai hoặc sai nonce). Trả đủ mọi lý do. |
| `REVIEW` | `DEVICE_UNVERIFIED` (máy chưa duyệt), `LOW_ACCURACY` (accuracy lớn hơn `ATTENDANCE_MAX_ACCURACY_M`, mặc định 50 m, hoặc `<= 0`), `DEVICE_SHARED` (thiết bị từng dùng cho tài khoản khác trong 14 ngày), `INTEGRITY_UNAVAILABLE` (thiết bị không cung cấp được bằng chứng). |
| `VALID` | Không có tín hiệu nào ở trên. |

Reason còn lại ở mức check-in: `DEVICE_BLOCKED` (máy bị chặn), `TOO_MANY_ATTEMPTS`, `DUPLICATE_DEVICE` (thiết bị
đã được người khác dùng trong chính phiên này; từ chối cứng) và
`INVALID_CHALLENGE` (nonce thiếu, hết hạn, đã dùng hoặc không thuộc user/phiên
này). `LOW_CONFIDENCE_SCORE` không còn được sinh ra nhưng vẫn hợp lệ trong dữ
liệu review cũ.

`deviceId` do app tự sinh nên `DEVICE_SHARED` chỉ nâng chi phí gian lận (cần đổi
cài đặt hoặc dùng máy khác cho mỗi tài khoản), không phải bằng chứng danh tính.

### Quản lý thiết bị

`admin` và `organizer` quản lý thiết bị trên toàn hệ thống. Mỗi bản ghi gắn
với một cặp `userId` và `deviceId`. Thao tác thay đổi được ghi vào AuditLog.

| API | Dữ liệu |
| --- | --- |
| GET `/v0/admin/devices` | Query tùy chọn `search`, `trustStatus`, `page` (từ 1), `limit` (1–100). Trả về `items`, `total`, `page`, `limit`, `totalPages`. |
| PATCH `/v0/admin/devices/:id/trust` | Body gồm `trustStatus` và `note` tùy chọn. |
| POST `/v0/admin/devices/:id/replace` | Body có thể gồm `newDeviceId`, `newModel`, `newPlatform`, `trustStatus` (mặc định `TRUSTED`) và `note`. Gộp bản ghi nếu máy mới đã đăng ký cho cùng người dùng. |
| DELETE `/v0/admin/devices/:id` | Xóa liên kết. Query `note` tùy chọn. |

`:id` là ID số của bản ghi. Nếu không tìm thấy, API trả 404 với mã
`DEVICE_TRUST_NOT_FOUND`. Máy mới hoặc đăng ký lại sau khi xóa có trạng thái
`UNVERIFIED`, nên lượt điểm danh hợp lệ cần duyệt. `BLOCKED` từ chối điểm danh.
`TRUSTED` vẫn phải qua kiểm tra GPS, thiết bị dùng chung, challenge và integrity.
Duyệt máy chỉ áp dụng từ lần kiểm tra tiếp theo, không tự duyệt lượt đang chờ.

### Challenge và xác minh integrity

`POST /v0/attendance/challenge` — JWT, body `{ sessionId }`, trả
`{ nonce, expiresInSec }`. Nonce dùng một lần, hết hạn sau 120 giây và gắn với
(user, phiên); bằng chứng integrity phải mang nonce này nên một gói hợp lệ bị
sao chép sang người khác, phiên khác hoặc dùng lại đều bị từ chối.

`INTEGRITY_MODE`:

- `off` (mặc định): không xác minh; endpoint challenge trả nonce rỗng.
- `mock`: verifier giả để dev/test. Token có dạng `mock:valid:<nonce>` hoặc
  `mock:invalid:<nonce>`. Server **từ chối khởi động** với `mock` ở production.
- Play Integrity thật chưa được thêm; giá trị khác bị từ chối khi khởi động
  thay vì lặng lẽ tắt xác minh.

## Attendance review

Review chỉ tồn tại trong Redis đến hết cửa sổ chốt 10 phút sau `closeAt`.
Client không được gửi `reasons`.

### Danh sách review candidate

`GET /v0/attendance/sessions/:sessionId/reviews`

- Quyền: JWT, `organizer` tạo phiên.
- Candidate được tạo tự động từ lần check-in trả `REVIEW`.
- Client không cần gửi thêm request và không được gửi reasons.

```json
[
  {
    "sessionId": 1,
    "userId": 42,
    "student": {
      "code": "2312345",
      "role": "participant",
      "fullname": "Nguyễn Văn A"
    },
    "reasons": ["DEVICE_SHARED"]
  }
]
```

### Duyệt hoặc từ chối

`PATCH /v0/attendance/sessions/:sessionId/reviews/:userId`

- Quyền: JWT, `organizer` tạo phiên.
- Chỉ xử lý từ `openAt` đến `closeAt + 10 phút`.
- `approve` chuyển record thành `present`; `reject` giữ `absent`.
- Cả hai quyết định đều đặt `updateBy` và khóa các lần check-in/resolve tiếp theo.

```json
{
  "decision": "approve",
  "reason": "Đã xác nhận sinh viên có mặt"
}
```

`decision` là `approve | reject`; `reason` là tùy chọn, tối đa 500 ký tự.
Quyết định thành công được ghi `AuditLog` với action `REVIEW_RESOLVED`. Nếu ghi
audit thất bại, quyết định Redis không bị hoàn tác và lỗi được ghi vào server log.

## Accounts

| Method | Path               | Quyền hiện tại | Body                                                   | Data trả về                                  |
| ------ | ------------------ | -------------- | ------------------------------------------------------ | -------------------------------------------- |
| `POST` | `/v0/accounts`     | JWT, `admin`   | `{ code, fullname, role, unitId, username, password }` | `{ user, account }` không chứa password hash |
| `GET`  | `/v0/accounts/:id` | JWT, `admin`   | Không có                                               | Account không chứa password hash             |

`role` khi tạo account chỉ nhận `organizer` hoặc `participant`.

## Users

| Method | Path                    | Quyền hiện tại | Body                 | Data trả về           |
| ------ | ----------------------- | -------------- | -------------------- | --------------------- |
| `GET`  | `/v0/users`             | JWT, `admin` hoặc `organizer` | Không có     | `User[]`              |
| `GET`  | `/v0/users/me`          | JWT            | Không có             | `UserProfileResponse` |
| `GET`  | `/v0/users/:id`         | JWT, `admin` hoặc `organizer` | Không có     | `User \| undefined`   |
| `POST` | `/v0/users/test-filter` | JWT, `admin` hoặc `organizer` | `UserFilterCriteria` | `number[]` user ID    |

## Tags

Tất cả endpoint tag yêu cầu JWT và vai trò `organizer`. Base path hiện tại là `/tags`, chưa có `/v0`.

| Method   | Path                         | Mô tả                           |
| -------- | ---------------------------- | ------------------------------- |
| `POST`   | `/tags`                      | Tạo tag thuộc user hiện tại     |
| `GET`    | `/tags`                      | Lấy tag do user hiện tại sở hữu |
| `GET`    | `/tags/:id`                  | Lấy tag do user hiện tại sở hữu (403 nếu của người khác) |
| `DELETE` | `/tags/:id`                  | Xóa tag do user hiện tại sở hữu |
| `GET`    | `/tags/:tagId/users`         | Lấy user ID được gắn tag        |
| `GET`    | `/tags/users/:userId/tags`   | Lấy tag của một user, chỉ gồm tag do user hiện tại sở hữu |
| `POST`   | `/tags/:tagId/users/:userId` | Gắn tag vào user                |
| `DELETE` | `/tags/:tagId/users/:userId` | Gỡ tag khỏi user                |

## Units

Base path là `/units`. Đọc yêu cầu JWT `admin` hoặc `organizer`; tạo/sửa chỉ
`admin`. Body được kiểm tra bằng `CreateUnitDto`/`UpdateUnitDto`.

| Method  | Path          | Quyền                         | Body                   | Data trả về          |
| ------- | ------------- | ----------------------------- | ---------------------- | -------------------- |
| `GET`   | `/units`      | JWT, `admin` hoặc `organizer` | Không có               | `Unit[]`             |
| `GET`   | `/units/tree` | JWT, `admin` hoặc `organizer` | Không có               | `UnitTreeResponse[]` |
| `GET`   | `/units/:id`  | JWT, `admin` hoặc `organizer` | Không có               | `Unit \| null`       |
| `POST`  | `/units`      | JWT, `admin`                  | `{ name, parentId? }`  | `Unit`               |
| `PATCH` | `/units/:id`  | JWT, `admin`                  | `{ name?, parentId? }` | `Unit`               |

## Health

| Method | Path      | Quyền  | Data trả về                                                                 |
| ------ | --------- | ------ | --------------------------------------------------------------------------- |
| `GET`  | `/health` | Public | `{ status: 'ok', checks: { database: 'up', redis: 'up' } }` |

Kiểm tra PostgreSQL (`SELECT 1`) và Redis (`PING`), mỗi bên tối đa 2 giây.
Khi một bên không phản hồi, trả HTTP 503 với code `SERVICE_UNAVAILABLE` và
message nêu tên phụ thuộc bị lỗi. Dùng cho healthcheck Docker và `/healthz`
của nginx trong stack perf. Route không có tiền tố `/v0`.

## Error code liên quan attendance review

| Code                                         | Ý nghĩa                                          |
| -------------------------------------------- | ------------------------------------------------ |
| `ATTENDANCE_REVIEW_USER_NOT_IN_SESSION`      | Không có record của user trong phiên             |
| `ATTENDANCE_REVIEW_ALREADY_CHECKED_IN`       | Record đã `present`                              |
| `ATTENDANCE_REVIEW_RECORD_LOCKED`            | Organizer đã chốt record                         |
| `ATTENDANCE_REVIEW_CANDIDATE_NOT_FOUND`      | Không có review candidate đang chờ                |
| `ATTENDANCE_REVIEW_RESOLUTION_WINDOW_CLOSED` | Ngoài cửa sổ chốt hoặc buffer đang flush         |

Các nhóm code còn lại được định nghĩa tại
`packages/shared/src/api/response/codes/`.

Hai code trong `CommonErrorCode` chỉ do client (`FetchHttpClient`) tự sinh với
`status = 0`, server không bao giờ trả về: `REQUEST_TIMEOUT` (quá 30 giây) và
`NETWORK_ERROR` (không kết nối được). Response lỗi không theo dạng
`ApiResponse` (ví dụ trang 502 của nginx) thành `UNKNOWN_ERROR` với HTTP status
gốc. `isRetryableApiError()` trả `true` cho hai code trên và cho status 429,
502, 503, 504.
