# API hiện tại

Tài liệu này phản ánh controller và contract đang có trong repo. Swagger chạy tại
`GET /api-docs` khi backend được khởi động.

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

| Method | Path                               | Quyền                                | Body                                                                                                               | Data trả về                                                               |
| ------ | ---------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `POST` | `/v0/user/auth/login`              | Public; chỉ tài khoản `participant`  | `{ username, password }`; `username` nhận account username, user code hoặc email đã xác minh duy nhất              | `{ accessToken, refreshToken }`                                           |
| `POST` | `/v0/user/auth/refresh`            | Public                               | `{ refreshToken }`                                                                                                 | `{ accessToken, refreshToken }`                                           |
| `POST` | `/v0/admin/auth/login`             | Public; chỉ `admin` hoặc `organizer` | `{ username, password, rememberMe? }`; `username` nhận account username, user code hoặc email đã xác minh duy nhất | `{ accessToken, csrfToken }`; refresh token đặt trong cookie HttpOnly     |
| `POST` | `/v0/admin/auth/google`            | Public; chỉ `admin` hoặc `organizer` | `{ idToken }`                                                                                                      | `{ accessToken, csrfToken }`; refresh token đặt trong cookie HttpOnly     |
| `GET`  | `/v0/admin/auth/csrf`              | Public                               | Không có                                                                                                           | `{ csrfToken }`; đặt cookie CSRF                                          |
| `POST` | `/v0/admin/auth/refresh`           | Refresh cookie + CSRF header         | Header `X-CSRF-Token`                                                                                              | `{ accessToken, csrfToken }`; refresh cookie được xoay                    |
| `POST` | `/v0/admin/auth/logout`            | CSRF header nếu có refresh cookie    | Header `X-CSRF-Token`                                                                                              | `null`; thu hồi phiên và xóa cookie                                       |
| `POST` | `/v0/auth/forgot-password/request` | Public; giới hạn gửi lại 60 giây     | `{ email }`                                                                                                        | `{ message }`; phản hồi chung, không tiết lộ email có tài khoản hay không |
| `POST` | `/v0/auth/forgot-password/confirm` | Public                               | `{ email, code, newPassword }`                                                                                     | `{ message }`; OTP 6 số có hiệu lực 5 phút                                |

Đặt lại mật khẩu chỉ gửi OTP tới email đã xác minh. Mã sai quá 5 lần bị xóa; đổi mật khẩu sẽ thu hồi toàn bộ refresh session của tài khoản và ghi audit event `PASSWORD_RESET` sau khi transaction cập nhật thành công. Nếu gửi OTP qua SMTP thất bại, API trả lỗi dịch vụ thay vì trả response thành công giả.

Tài khoản mới được tạo từ roster nhận mật khẩu tạm ngẫu nhiên và phải đổi mật
khẩu ở lần đăng nhập đầu (`Account.mustChangePassword`). Import lại roster
không thay đổi mật khẩu của tài khoản đã tồn tại. Trước khi chạy phiên bản
backend có các thay đổi này, áp dụng các migration đang chờ trên đúng database:
`pnpm --filter @gps-attendance/attendance exec prisma migrate deploy`.

Ngoại lệ TRUSTED chỉ miễn lỗi thiếu token/proof hoặc cấu hình provider; không
miễn nonce/challenge, GPS, root/emulator, verdict integrity xấu hay counter replay.

Admin Dashboard chỉ giữ access token trong bộ nhớ; trình duyệt lưu marker phiên,
không lưu access/refresh token. Refresh cookie dùng `SameSite=Lax` (và `Secure`
ở production), nên Dashboard và API cần cùng site; `rememberMe=true` duy trì
cookie tối đa 14 ngày, nếu không cookie hết hạn khi phiên trình duyệt kết thúc.
Refresh/logout gửi header `X-CSRF-Token` khớp với cookie CSRF. Hợp đồng Mobile
`/v0/user/auth/*` vẫn dùng Bearer token như trước.

## Account management

| Method  | Path                                      | Quyền        | Body                                                               | Data trả về |
| ------- | ----------------------------------------- | ------------ | ------------------------------------------------------------------ | ----------- |
| `GET`   | `/v0/accounts`                            | JWT, `admin` | Không có                                                           | Danh sách tài khoản kèm đơn vị/lớp; không trả password hash hoặc Google ID |
| `POST`  | `/v0/accounts`                            | JWT, `admin` | `{ code, fullname, role, unitId, username, password }`             | User và account vừa tạo; chỉ nhận role `organizer` hoặc `participant` |
| `GET`   | `/v0/accounts/:id`                        | JWT, `admin` | Không có                                                           | Tài khoản an toàn, không có thông tin xác thực |
| `GET`   | `/v0/accounts/:id/details`                | JWT, `admin` | Không có                                                           | Phiên, audit log và thiết bị đã đăng ký |
| `PATCH` | `/v0/accounts/:id`                        | JWT, `admin` | Các trường hồ sơ tùy chọn: `fullname`, `email`, `unitId`, lớp, `username` | Hồ sơ và tài khoản đã cập nhật |
| `POST`  | `/v0/accounts/:id/reset-password`         | JWT, `admin` | Không có                                                           | Mật khẩu tạm hiển thị một lần; buộc đổi mật khẩu và thu hồi phiên |
| `POST`  | `/v0/accounts/:id/sessions/:sessionId/revoke` | JWT, `admin` | Không có                                                        | Trạng thái thu hồi phiên |
| `PATCH` | `/v0/accounts/:id/status`                 | JWT, `admin` | `{ status, note? }`; `note` bắt buộc với `locked`/`disabled`       | Tài khoản đã cập nhật |

Khi chuyển tài khoản sang `locked` hoặc `disabled`, backend thu hồi refresh
session trong transaction và blacklist các JTI đã thu hồi. JWT tiếp theo cũng
bị từ chối khi kiểm tra trạng thái account.

## Device trust

| Method   | Path                                                                                     | Quyền                                                   | Ý nghĩa                                                                         |
| -------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `GET`    | `/v0/admin/devices`                                                                      | JWT, `admin`                                            | Liệt kê thiết bị toàn hệ thống                                                  |
| `PATCH`  | `/v0/admin/devices/:id/trust`                                                            | JWT, `admin`                                            | Cập nhật trạng thái trust                                                       |
| `POST`   | `/v0/admin/devices/:id/approve`                                                          | JWT, `admin`                                            | Duyệt thiết bị đang `UNVERIFIED` thành `TRUSTED` lâu dài                        |
| `POST`   | `/v0/admin/devices/:id/replace`                                                          | JWT, `admin`                                            | Thay thông tin hoặc định danh thiết bị                                          |
| `DELETE` | `/v0/admin/devices/:id`                                                                  | JWT, `admin`                                            | Reset liên kết thiết bị                                                         |
| `GET`    | `/v0/attendance-sessions/sections/:sectionId/devices`                                    | JWT, `admin` hoặc organizer phụ trách lớp               | Danh sách thiết bị active và yêu cầu gắn mới nhất của sinh viên ghi danh        |
| `POST`   | `/v0/attendance-sessions/sections/:sectionId/device-binding-requests/:requestId/approve` | JWT, `admin` hoặc organizer phụ trách lớp được ủy quyền | Duyệt yêu cầu thuộc sinh viên ghi danh; thiết bị mới thành `TRUSTED`            |
| `POST`   | `/v0/attendance-sessions/sections/:sectionId/device-binding-requests/:requestId/reject`  | JWT, `admin` hoặc organizer phụ trách lớp được ủy quyền | Từ chối yêu cầu thuộc sinh viên ghi danh                                        |
| `PATCH`  | `/v0/attendance-sessions/sections/:sectionId/devices/:deviceId/trust`                    | JWT, `admin` hoặc organizer phụ trách lớp được ủy quyền | Cập nhật trust; organizer phải nhập lý do khi khóa                              |
| `POST`   | `/v0/attendance-sessions/sections/:sectionId/devices/:deviceId/replace`                  | JWT, `admin` hoặc organizer phụ trách lớp được ủy quyền | Thay thiết bị; organizer phải có lý do và chịu giới hạn 2 lần/học kỳ/sinh viên  |
| `DELETE` | `/v0/attendance-sessions/sections/:sectionId/devices/:deviceId`                          | JWT, `admin` hoặc organizer phụ trách lớp được ủy quyền | Reset liên kết; organizer phải có lý do và chịu giới hạn 2 lần/học kỳ/sinh viên |
| `PATCH`  | `/v0/attendance-sessions/sections/:sectionId/device-trust-delegation`                    | JWT, `admin`                                            | Bật/tắt quyền quản lý thiết bị của organizer cho một lớp                        |
| `GET`    | `/v0/attendance-sessions/device-binding-requests/pending-count`                          | JWT, `organizer`                                        | Số yêu cầu gắn thiết bị đang chờ trong các lớp organizer được ủy quyền          |

Các route `/v0/admin/devices*` và `/v0/admin/device-binding-requests*` chỉ
dành cho `admin`. Organizer chỉ được xem thiết bị của lớp do mình phụ trách;
thao tác thay đổi yêu cầu `CourseSection.allowOrganizerDeviceTrust = true`.
Mọi thao tác theo lớp xác minh tiếp trong service rằng thiết bị/yêu cầu thuộc
sinh viên có enrollment `active`; audit metadata ghi `actorRole`, `sectionId`,
`targetUserId`, trạng thái trước/sau và lý do. Các migration mới phải được áp
dụng lên database trước khi chạy phiên bản backend mới.

Import roster tại `/v0/attendance-sessions/sections/:sectionId/roster/import`
nhận tối đa 2.000 dòng hồ sơ. Mã bắt đầu bằng chữ số được suy luận là
`participant`, bắt đầu bằng chữ cái là `organizer`; cột `role` nếu có phải
khớp. Sinh viên được ghi danh qua `ClassEnrollment`; giảng viên được liên kết
qua `CourseSectionLecturer` và có thể có `User.homeroomClass`. Quan hệ
nhiều-nhiều cho phép phân công nhiều giảng viên; `CourseSection.lecturerId`
vẫn giữ giảng viên chính để tương thích dữ liệu cũ. Tài khoản mới nhận mật
khẩu tạm ngẫu nhiên và `mustChangePassword = true`; mật khẩu tài khoản
đã tồn tại không bị thay đổi. Kết quả trả số dòng, số sinh viên ghi danh, số
giảng viên phân công, số tài khoản tạo/cập nhật và lỗi theo số dòng.

Sức chứa lớp có thể được cập nhật từ 1 đến 10.000 và không được hạ thấp hơn
số enrollment đang `active`. Sửa hồ sơ chỉ áp dụng cho sinh viên đang ghi danh
trong lớp đã chọn; cập nhật `User` nên thay đổi hồ sơ toàn hệ thống và được ghi
AuditLog. Gỡ sinh viên chuyển enrollment sang `withdrawn` thay vì xóa bản ghi,
nhờ đó giữ nguyên lịch sử điểm danh và audit.

## Attendance sessions

| Method  | Path                                                        | Quyền                                     | Body/query                                                                 | Data trả về                                                                                         |
| ------- | ----------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `POST`  | `/v0/attendance-sessions`                                   | JWT, `organizer`                          | `CreateAttendanceSessionRequest`                                           | `AttendanceSessionResponse`                                                                         |
| `PATCH` | `/v0/attendance-sessions/:id`                               | JWT, organizer tạo phiên                  | `UpdateAttendanceSessionRequest`                                           | `AttendanceSessionResponse`                                                                         |
| `PATCH` | `/v0/attendance-sessions/:id/cancel`                        | JWT, organizer tạo phiên                  | Không có                                                                   | `AttendanceSessionResponse`                                                                         |
| `GET`   | `/v0/attendance-sessions`                                   | JWT                                       | Không có                                                                   | `AttendanceSessionResponse[]`                                                                       |
| `GET`   | `/v0/attendance-sessions/created-by-me`                     | JWT, `organizer`                          | Không có                                                                   | `AttendanceSessionResponse[]`                                                                       |
| `GET`   | `/v0/attendance-sessions/created-by?userId=:id`             | JWT, `admin`                              | Query `userId`                                                             | `AttendanceSessionResponse[]`                                                                       |
| `GET`   | `/v0/attendance-sessions/me`                                | JWT                                       | Không có                                                                   | `MyAttendanceSessionResponse[]`                                                                     |
| `GET`   | `/v0/attendance-sessions/student-cohorts`                   | JWT, `organizer` hoặc `admin`             | Không có                                                                   | Danh sách cohort/lớp hành chính                                                                     |
| `POST`  | `/v0/attendance-sessions/sections/:sectionId/timetable`     | JWT, `admin` hoặc organizer được phân công lớp | `dayOfWeek?` hoặc `scheduledDate?`, `startMinute`, `endMinute`, `roomId?`  | Ca học đã tạo; organizer chỉ được thêm lịch cho lớp mình phụ trách                                  |
| `POST`  | `/v0/attendance-sessions/sections/:sectionId/roster/import` | JWT, `admin`                              | `{ students: [{ studentCode, role?, fullname?, email?, cohort?, row? }] }` | Tổng hợp số dòng, sinh viên ghi danh, giảng viên phân công, tài khoản tạo/cập nhật và lỗi từng dòng |
| `PATCH` | `/v0/attendance-sessions/sections/:sectionId/lecturers`     | JWT, `admin`                              | `{ lecturerIds: number[] }`; mảng rỗng gỡ toàn bộ phân công                 | Danh sách giảng viên mới; `lecturerIds[0]` được lưu làm giảng viên chính |
| `PATCH` | `/v0/attendance-sessions/sections/:sectionId/capacity`      | JWT, `admin`                              | `{ capacity: number }` hoặc không có body                              | Sức chứa đã cập nhật (1–10.000); không thể thấp hơn số sinh viên đang ghi danh                     |
| `PATCH` | `/v0/attendance-sessions/sections/:sectionId/roster/:userId`| JWT, `admin`                              | Hồ sơ User: `fullname` bắt buộc; `dateOfBirth`, `gender`, `cohort`, `email` tùy chọn | Hồ sơ sinh viên đã cập nhật; thay đổi áp dụng toàn hệ thống                                         |
| `DELETE`| `/v0/attendance-sessions/sections/:sectionId/roster/:userId`| JWT, `admin`                              | Không có                                                                  | Enrollment chuyển sang `withdrawn`; lịch sử điểm danh được giữ lại                                 |
| `GET`   | `/v0/attendance-sessions/sections/:sectionId/overview`      | JWT, `admin` hoặc organizer phụ trách lớp | Không có                                                                   | Tổng hợp sinh viên ghi danh, trạng thái điểm danh và các phiên không bị hủy                         |
| `GET`   | `/v0/attendance-sessions/:id`                               | JWT, `admin` hoặc `organizer`             | Không có                                                                   | `AttendanceSessionDetailResponse`                                                                   |
| `GET`   | `/v0/attendance-sessions/:sessionId/ble-beacon-token`       | JWT, organizer tạo phiên hoặc admin       | Không có; phiên phải đang mở và bật BLE                                    | Token BLE xoay vòng 30 giây                                                                         |
| `GET`   | `/v0/attendance-sessions/:id/criteria`                      | JWT, organizer tạo phiên                  | Không có                                                                   | `{ criteria: UserFilterCriteria \| null }`                                                          |

`AttendanceSessionResponse` có thể trả về `createdAt` và thông tin `courseSection`
khi phiên được gắn với lớp học phần. Trong chi tiết phiên, `serverTimestamp` là
mốc chuẩn của lượt thử; history event có `attemptId` được đối chiếu theo mốc này
khi hiển thị timeline. Khi tạo phiên có roster, mỗi bản ghi phân lớp mang loại
sự kiện `SESSION_ASSIGNED`; sự kiện tạo phiên được hiển thị một lần từ `createdAt`.

`GET /v0/attendance-sessions/me` cũng trả `location` và `courseSection` (nếu có)
để client hiển thị môn học, phòng và tòa trên từng phiên.

`participantCriteria` có thể lọc theo `unitFilter`, `tagFilter`, `codeFilter`
hoặc `cohortFilter`. Khi `cohortFilter.include` có lớp được chọn, tập sinh viên
của các lớp hành chính đó thay thế roster lớp học phần; các điều kiện include
khác được cộng thêm và exclude được áp dụng sau cùng. Nếu không chọn cohort,
roster active của lớp học phần vẫn là nguồn mặc định. Cohort lấy từ trường
`User.cohort` (cột “Lớp” khi nhập roster). Khi phiên đang mở chỉ được sửa
`closeAt`; sau khi roster được khởi tạo thì không được sửa criteria.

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
    "integrityToken": null
  },
  "bleEvidence": {
    "bluetoothEnabled": true,
    "detected": true,
    "sessionShortId": "00000001",
    "floor": 3,
    "rssi": -68,
    "rollingToken": "0123456789",
    "scanDurationMs": 2400,
    "advertisementType": "ANDROID_SERVICE_DATA"
  }
}
```

`bleEvidence` là tùy chọn. Endpoint cấp beacon trả các trường
`serviceUuid`, `sessionShortId`, `floor`, `rollingToken`, `iosServiceUuid` và
`expiresInSeconds`; app giảng viên cần làm mới token khoảng mỗi 25 giây.
Token HMAC chỉ hợp lệ trong cửa sổ 30 giây hiện tại hoặc cửa sổ ngay trước đó.
Phòng phải có `floor` dạng số để phát beacon. `bleVerificationMode` nhận
`DISABLED`, `OPTIONAL` (mặc định) hoặc `REQUIRED`; `bleRssiThreshold` mặc định
là `-80 dBm`.

Ở chế độ `OPTIONAL`, lỗi/thiếu BLE không làm hỏng check-in GPS bình thường;
BLE hợp lệ có thể xác nhận vị trí GPS biên, nhưng không thể tự hợp thức hóa GPS
bị từ chối do mock location. Ở chế độ `REQUIRED`, thiếu hoặc sai BLE đưa kết
quả đủ điều kiện sang `REVIEW`; QR động có thể hoàn tất xác minh trong các
trường hợp được policy cho phép. Bằng chứng được lưu trong
`AttendanceAttempt.metadata.ble` và hiển thị tại nhật ký kiểm toán của phiên.

Ứng dụng cần native development build để dùng BLE; Expo Go không bao gồm module
native này. iOS quảng bá mã phiên/tầng/token trong rotating service UUID, còn
Android dùng service data. RSSI là tín hiệu gần đúng, không phải bảo đảm tuyệt
đối về tầng; hiệu chuẩn thực tế và QR fallback vẫn cần thiết.

Data trả về là discriminated union:

```json
{ "status": "VALID" }
```

```json
{
  "status": "REVIEW",
  "reasons": ["LOW_CONFIDENCE_SCORE"]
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

Reason có thể trả về:

- Validation: `LOW_CONFIDENCE_SCORE`, `MOCK_LOCATION`, `OUT_OF_RANGE`,
  `INVALID_LOCATION_TIMESTAMP`.
- BLE: `BLE_REQUIRED`, `BLE_NOT_DETECTED`, `BLE_UNAVAILABLE`,
  `BLE_INVALID_TOKEN`, `BLE_WRONG_FLOOR`, `BLE_WEAK_SIGNAL`,
  `BLE_SESSION_MISMATCH`, `BLE_VERIFIED`.
- Check-in: `TOO_MANY_ATTEMPTS`, `DUPLICATE_DEVICE`.

## Device binding requests

| Method | Path                                            | Quyền        | Body                                     | Data trả về                                |
| ------ | ----------------------------------------------- | ------------ | ---------------------------------------- | ------------------------------------------ |
| `GET`  | `/v0/devices/me/binding-request`                | JWT          | Không có                                 | Yêu cầu gần nhất của tài khoản hoặc `null` |
| `POST` | `/v0/devices/me/binding-request`                | JWT          | `{ deviceId, platform, model?, reason }` | Yêu cầu vừa tạo hoặc yêu cầu đang chờ      |
| `GET`  | `/v0/admin/device-binding-requests`             | JWT, `admin` | Không có                                 | Danh sách yêu cầu `PENDING` toàn hệ thống  |
| `POST` | `/v0/admin/device-binding-requests/:id/approve` | JWT, `admin` | Không có                                 | Yêu cầu đã duyệt                           |
| `POST` | `/v0/admin/device-binding-requests/:id/reject`  | JWT, `admin` | `{ note? }`                              | Yêu cầu đã từ chối                         |

Lý do gửi yêu cầu dài 3–500 ký tự. Chỉ có một yêu cầu `PENDING` trên mỗi tài
khoản và mỗi thiết bị. Khi duyệt, thiết bị mới được gắn và cấp trạng thái
`TRUSTED` lâu dài; thiết bị cũ (nếu có) bị gỡ khỏi tài khoản. Trạng thái này chỉ
bỏ yêu cầu xác minh trạng thái `UNVERIFIED`: check-in vẫn bắt buộc attestation
hợp lệ, nonce/challenge, GPS và các kiểm tra chống root/emulator. Nó không miễn
lỗi attestation, vị trí giả hoặc ngoài phạm vi. Thiết bị đang hoạt động trên
một tài khoản khác không thể được duyệt cho đến khi liên kết cũ được gỡ.
Check-in không tự gắn thiết bị trong lúc tài khoản có yêu cầu đang chờ.

## Attendance review

Review chỉ tồn tại trong Redis đến hết cửa sổ chốt 10 phút sau `closeAt`.
Client không được gửi `reasons`.

### Gửi yêu cầu

`POST /v0/attendance/review-requests`

- Quyền: JWT, `participant`.
- Chỉ hợp lệ khi record vẫn `absent`, chưa khóa và có reasons từ lần check-in
  `REVIEW` gần nhất.

```json
{
  "sessionId": 1,
  "note": "Em đang có mặt trong lớp"
}
```

`note` là tùy chọn, tối đa 300 ký tự.

### Danh sách yêu cầu

`GET /v0/attendance/sessions/:sessionId/review-requests`

- Quyền: JWT, `organizer` tạo phiên.
- Chỉ trả record có `reviewRequested = true` và chưa bị khóa.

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
    "reasons": ["LOW_CONFIDENCE_SCORE"],
    "note": "Em đang có mặt trong lớp"
  }
]
```

### Duyệt hoặc từ chối

`PATCH /v0/attendance/sessions/:sessionId/review-requests/:userId`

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

| Method  | Path                      | Quyền hiện tại | Body                                                   | Data trả về |
| ------- | ------------------------- | -------------- | ------------------------------------------------------ | ----------- |
| `POST`  | `/v0/accounts`            | JWT, `admin`   | `{ code, fullname, role, unitId, username, password }` | `{ user, account }` không chứa password hash |
| `GET`   | `/v0/accounts`            | JWT, `admin`   | Không có                                               | Danh sách tài khoản an toàn |
| `GET`   | `/v0/accounts/:id`        | JWT, `admin`   | Không có                                               | Account không chứa password hash |
| `PATCH` | `/v0/accounts/:id/status` | JWT, `admin`   | `{ status, note? }`                                    | Khóa/mở khóa/vô hiệu hóa; note bắt buộc khi khóa hoặc vô hiệu hóa |

`role` khi tạo account chỉ nhận `organizer` hoặc `participant`.

## Users

| Method  | Path                                | Quyền hiện tại | Body                            | Data trả về                                                                         |
| ------- | ----------------------------------- | -------------- | ------------------------------- | ----------------------------------------------------------------------------------- |
| `GET`   | `/v0/users`                         | Public         | Không có                        | `User[]`                                                                            |
| `GET`   | `/v0/users/me`                      | JWT            | Không có                        | `UserProfileResponse`                                                               |
| `PATCH` | `/v0/users/me`                      | JWT            | Hồ sơ cá nhân (không gồm email) | `UserProfileResponse`                                                               |
| `POST`  | `/v0/users/me/email-change/request` | JWT            | `{ email }`                     | `{ message }`; gửi mã đổi email, hoặc xác minh lại email hiện tại nếu chưa xác minh |
| `GET`   | `/v0/users/me/email-change/status`  | JWT            | Không có                        | `{ pendingEmail }`; email chờ xác minh hoặc `null`                                  |
| `POST`  | `/v0/users/me/email-change/confirm` | JWT            | `{ code }`                      | `UserProfileResponse`; lưu email và đánh dấu đã xác minh sau khi OTP hợp lệ         |
| `GET`   | `/v0/users/:id`                     | Public         | Không có                        | `User \| undefined`                                                                 |
| `POST`  | `/v0/users/test-filter`             | Public         | `UserFilterCriteria`            | `number[]` user ID                                                                  |

`UserProfileResponse.emailVerified` cho biết email đã được xác minh bằng mã hay chưa. Các email đã tồn tại trước khi có trạng thái này được xem là chưa xác minh.

## Tags

Tất cả endpoint tag yêu cầu JWT. Base path hiện tại là `/tags`, chưa có `/v0`.

| Method   | Path                         | Mô tả                           |
| -------- | ---------------------------- | ------------------------------- |
| `POST`   | `/tags`                      | Tạo tag thuộc user hiện tại     |
| `GET`    | `/tags`                      | Lấy tag do user hiện tại sở hữu |
| `GET`    | `/tags/:id`                  | Lấy tag theo ID                 |
| `DELETE` | `/tags/:id`                  | Xóa tag do user hiện tại sở hữu |
| `GET`    | `/tags/:tagId/users`         | Lấy user ID được gắn tag        |
| `GET`    | `/tags/users/:userId/tags`   | Lấy tag của một user            |
| `POST`   | `/tags/:tagId/users/:userId` | Gắn tag vào user                |
| `DELETE` | `/tags/:tagId/users/:userId` | Gỡ tag khỏi user                |

## Units

Các endpoint unit hiện là public và base path là `/units`.

| Method  | Path          | Body                   | Data trả về          |
| ------- | ------------- | ---------------------- | -------------------- |
| `GET`   | `/units`      | Không có               | `Unit[]`             |
| `GET`   | `/units/tree` | Không có               | `UnitTreeResponse[]` |
| `GET`   | `/units/:id`  | Không có               | `Unit \| null`       |
| `POST`  | `/units`      | `{ name, parentId? }`  | `Unit`               |
| `PATCH` | `/units/:id`  | `{ name?, parentId? }` | `Unit`               |

## Error code liên quan attendance review

| Code                                         | Ý nghĩa                                          |
| -------------------------------------------- | ------------------------------------------------ |
| `ATTENDANCE_REVIEW_COOLDOWN`                 | Check-in lại trong thời gian cooldown            |
| `ATTENDANCE_REVIEW_USER_NOT_IN_SESSION`      | Không có record của user trong phiên             |
| `ATTENDANCE_REVIEW_ALREADY_CHECKED_IN`       | Record đã `present`                              |
| `ATTENDANCE_REVIEW_RECORD_LOCKED`            | Organizer đã chốt record                         |
| `ATTENDANCE_REVIEW_NOT_ELIGIBLE`             | Record không có reasons hợp lệ để yêu cầu review |
| `ATTENDANCE_REVIEW_REQUEST_NOT_FOUND`        | Không có yêu cầu review đang chờ                 |
| `ATTENDANCE_REVIEW_RESOLUTION_WINDOW_CLOSED` | Ngoài cửa sổ chốt hoặc buffer đang flush         |

Các nhóm code còn lại được định nghĩa tại
`packages/shared/src/api/response/codes/`.
