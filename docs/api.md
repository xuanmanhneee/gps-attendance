# API v2

Xem [hợp đồng phân quyền](integration/permissions-v2.openapi.yaml) và [hướng dẫn vận hành](integration/permissions-v2.md). Swagger tại `/api-docs` liệt kê các đường dẫn của bản đang chạy. Đăng nhập lại để nhận JWT v2.

# Lưu trữ API v0

Các mục bên dưới mô tả bản trước PERM-01. Chỉ dùng để đối chiếu khi chuyển phiên bản.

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

`logout` thu hồi refresh token được gửi lên. Access token đã cấp có hạn 15 phút.
Mỗi request dùng JWT đều đối chiếu trạng thái tài khoản và vai trò hiện tại.
Nếu tài khoản bị khóa, vô hiệu hóa hoặc vai trò đã đổi, API trả 401.

### Giới hạn tốc độ

Khi vượt giới hạn, API trả `429` với code `TOO_MANY_REQUESTS`.

- **Đăng nhập** giới hạn theo username để người dùng chung IP qua NAT hoặc
  CGNAT không chặn lẫn nhau. Tối đa `LOGIN_MAX_FAILURES` (mặc định 10) lần thử
  trong `LOGIN_FAILURE_WINDOW_SEC` (mặc định 300 giây). Mỗi lần thử được tính
  trước khi xác thực và bộ đếm được xoá khi đăng nhập đúng. Khi hàng chờ
  bcrypt đầy, API trả `503` với code `SERVICE_UNAVAILABLE`.
- **Thử lại đăng nhập** khi API trả `503 SERVICE_UNAVAILABLE` kèm
  `Retry-After: 2` do hàng chờ đầy. Mobile và dashboard chờ ngẫu nhiên 2–5
  giây rồi thử lại tối đa hai lần. Sai mật khẩu, 429 và lỗi mạng không kích
  hoạt cơ chế này.
- **Refresh và logout** không dùng giới hạn theo IP. Refresh xoay token một
  lần cho mỗi token còn hiệu lực. Logout thu hồi phiên theo hash của token.
  Client không tự gửi lại hai thao tác này khi gặp 503.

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
| `GET`   | `/v0/attendance-sessions/me`                    | JWT                           | [Bộ lọc](#standalone-android)    | `MyAttendanceSessionResponse[]`            |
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
Tên phiên phải có nội dung và tối đa 255 ký tự. Bán kính từ 0,01 đến 999.999,99 m.
Nếu phiên đã thay đổi trong lúc server xử lý yêu cầu sửa, đóng hoặc hủy, API trả 409.
Tải lại phiên trước khi quyết định tiếp.

Roster gồm mọi user khớp criteria, không phân biệt role: criteria là nơi quyết
định ai thuộc phiên, server không lọc thêm. Lưu ý đăng nhập mobile chỉ dành cho
`participant`, nên user role khác có trong roster sẽ ở trạng thái `absent` trừ
khi được xử lý thủ công. Roster được khởi tạo lúc `openAt − 5 phút`: nếu
thời điểm đó đã qua khi tạo phiên, việc khởi tạo chạy ngay trong request
`POST`; nếu chưa, job `attendance:init-roster` chạy đúng thời điểm đó.

## Check-in

Với `GET /v0/attendance-sessions/me`, khi trạng thái điểm danh còn là `absent`,
`myAttendance.reviewState` là `pending` nếu đang chờ duyệt hoặc `locked` nếu đã
chốt vắng. Trường này được bỏ qua trong các trường hợp khác. Chỉ có thể gửi
lại lượt đang chờ khi phiên còn mở.

### `POST /v0/attendance/check-in`

JWT của participant. Tối đa ba lần thử trong hai phút cho mỗi người và phiên.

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
    "nonce": "<nonce dùng một lần>",
    "publicKey": "<SPKI DER dạng base64>",
    "signature": "<chữ ký ECDSA DER dạng base64>"
  }
}
```

Lấy `integrity.nonce` từ `POST /v0/attendance/challenge`. Mọi lượt đều phải ký.
Server trả `INVALID_DEVICE_PROOF` khi chữ ký, khóa hoặc liên kết thiết bị sai.
Các trường bắt buộc bị thiếu sẽ bị từ chối ở bước kiểm tra DTO.

Data trả về là discriminated union:

```json
{ "status": "VALID" }
```

```json
{
  "status": "ACTION_REQUIRED",
  "nextStep": "SCAN_QR",
  "reasons": ["LOW_ACCURACY"]
}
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

`VALID` ghi `present` và giữ thiết bị. `REVIEW` vẫn là `absent`, lưu lý do và khóa thiết bị đã xác minh
trong Redis. Chỉ giữ fingerprint trong phiên khi duyệt có mặt. `REJECTED` không ghi record mới vào buffer.

Với `ACTION_REQUIRED`, chưa tạo yêu cầu duyệt và chưa ghi có mặt.
`SCAN_QR` đề nghị quét QR của phiên và gửi lại với GPS mới. QR hợp lệ có thể
xác nhận vùng biên khi độ chính xác đạt ngưỡng thường, hoặc bù sai số GPS
dương tối đa 75 m khi toàn bộ vùng sai số nằm trong phiên và chỉ có lỗi GPS.
Nếu vẫn cần xác minh (`MEET_ORGANIZER`) hoặc không quét được, người tham gia
gặp giảng viên và chủ động gửi lại với `requestReview: true`. Mỗi lần gửi
cần challenge và chữ ký mới. Server kiểm tra lại, chỉ lưu `REVIEW` nếu
vẫn cần duyệt. Cờ này không thay đổi quyết định từ chối.
Server ghi nhớ bước xác minh theo người, phiên và fingerprint đến giờ đóng.
Lượt đầu hoặc đổi máy vẫn nhận `ACTION_REQUIRED` nếu cần xác minh thêm, kể cả
khi gửi sẵn `requestReview: true`. Không cần quét thành công nếu camera không dùng được.

Các điều kiện quyết định kết quả

| Kết quả | Điều kiện (lý do) |
| --- | --- |
| `REJECTED` | `MOCK_LOCATION` (cờ vị trí giả), `INVALID_LOCATION_TIMESTAMP` (dữ liệu vị trí cũ quá 2 phút hoặc nhanh hơn đồng hồ máy chủ quá 30 giây), `OUT_OF_RANGE` (vùng sai số nằm hẳn ngoài phiên hoặc GPS yếu và vùng sai số vượt biên), `INTEGRITY_FAILED` (bằng chứng sai hoặc sai nonce). |
| `ACTION_REQUIRED` hoặc `REVIEW` | `LOW_ACCURACY` (accuracy lớn hơn `ATTENDANCE_MAX_ACCURACY_M`, mặc định 50 m, hoặc `<= 0`, chưa được QR xác nhận), `RISK_REVIEW` (từ 40 điểm), `UNCERTAIN_BOUNDARY` (vị trí sát biên chưa có QR), `INTEGRITY_UNAVAILABLE` (thiết bị không cung cấp được bằng chứng). |
| `VALID` | Không có tín hiệu nào ở trên. |

Reason còn lại ở mức check-in: `DEVICE_BLOCKED` (máy bị chặn), `TOO_MANY_ATTEMPTS`, `DUPLICATE_DEVICE` (thiết bị
đã được người khác dùng trong chính phiên này; từ chối cứng) và
`INVALID_CHALLENGE` (nonce thiếu, hết hạn, đã dùng hoặc không thuộc user/phiên
này). `LOW_CONFIDENCE_SCORE` không còn được sinh ra nhưng vẫn hợp lệ trong dữ
liệu review cũ.

### Đăng ký khóa thiết bị

Sau đăng nhập hoặc khôi phục phiên, app của participant tự đăng ký khóa. Nếu mạng lỗi,
lượt điểm danh có chữ ký hợp lệ cũng thực hiện đăng ký. Có thể đọc các liên kết
đang hoạt động qua `GET /v0/devices/me`. Mỗi bản ghi gồm `id`, `deviceId`,
`platform`, `model`, `fingerprint`, `trustStatus`, `successCount`, `approved` và `fastCheckInSuspended`, xếp theo lần dùng gần nhất.

1. `POST /v0/devices/challenge` trả `{ userId, nonce, expiresInSec }` từ JWT.
2. Ký trên Android Keystore hoặc iOS Secure Enclave. Khóa riêng chỉ dùng trên máy.
3. `POST /v0/devices/register` nhận `{ device, integrity }` như payload trên, trả
   `{ id, fingerprint, trustStatus, approved, ownedByOther }`. Challenge sai hoặc chữ ký sai trả
   `DEVICE_TRUST_INVALID_PROOF`. Nonce đăng ký và nonce điểm danh tách biệt.

Dùng ECDSA P-256 với SHA-256 trên UTF-8 của mảng JSON theo đúng thứ tự trong
`packages/shared/src/api/device-trust/proof.ts`. Mảng đăng ký gồm
`["gps-register-v1", userId, nonce, publicKey, deviceId, platform, model]`.
Mảng điểm danh đổi phần tử đầu thành `"gps-check-in-v1"` và nối
`sessionId, latitude, longitude, accuracy, Math.round(timestamp), isMockLocation`.
Server tính fingerprint SHA-256 dạng hex từ SPKI DER không nén và kiểm tra
trùng khóa khi ghi nhận có mặt.

Mỗi tài khoản và mỗi fingerprint chỉ có tối đa một liên kết hoạt động.
Khi cả hai chưa liên kết, đăng ký lần đầu tạo máy UNVERIFIED. Nếu máy thuộc người
khác hoặc tài khoản đang có máy khác, đăng nhập phụ trả id = null. ownedByOther
cho biết máy đã có chủ. Không trả ID chủ, không tạo liên kết chéo hay đổi quyền.
Người mượn điểm danh thường, không nhận lợi thế hoặc tích lũy tiến độ của chủ máy.
Mỗi phiên chỉ ghi nhận một lần cho mỗi User.id và một lần cho mỗi fingerprint,
kể cả khi duyệt thủ công. Yêu cầu chờ duyệt chưa chiếm lượt. Khi duyệt trùng máy,
API trả 409 với mã ATTENDANCE_REVIEW_DEVICE_USED. Đổi máy không cấp thêm lượt.
Fingerprint đại diện cho khóa, có thể thay đổi khi cài lại ứng dụng.

### Yêu cầu đăng ký và đổi máy

| API | Quyền và dữ liệu |
| --- | --- |
| POST /v0/devices/requests | participant gửi device, integrity với challenge đăng ký mới và reason (1–500 ký tự). Thêm previousId là ID liên kết cũ của mình nếu muốn đổi máy. |
| GET /v0/devices/requests | participant đọc yêu cầu của mình, mới nhất trước. |
| POST /v0/devices/requests/:id/cancel | participant hủy yêu cầu đang chờ của mình. |
| GET /v0/admin/devices/requests | admin đọc hàng chờ, cũ nhất trước. |
| POST /v0/admin/devices/requests/:id/decision | admin gửi status APPROVED hoặc REJECTED và note (1–500 ký tự). |

Danh sách trả về id, userCode, userFullname, target, previous, reason, status,
decisionNote, createdAt và fastCheckInSuspended của máy đích.
Thao tác ghi trả về { ok: true } trong data. Trạng thái ban đầu PENDING.
Khi hủy (CANCELLED) hoặc từ chối, cả hai máy giữ nguyên quyền. Khi duyệt, chỉ
liên kết previous được thu hồi nếu có. Không cần truy cập máy cũ.
Yêu cầu trùng, máy bị chặn hoặc quyết định đã chốt trả 409 DEVICE_TRUST_REQUEST_CONFLICT.

### Fast Check-in

Sau 3 phiên khác nhau được ghi nhận thành công hoặc khi admin duyệt yêu cầu,
máy đủ điều kiện lịch sử (approved). Máy TRUSTED cũ vẫn cần đạt điều kiện này.
Chỉ chủ máy được tăng tốc khi điểm rủi ro dưới 20 và không có lượt bị từ chối vì trùng máy trong 14 ngày.
Máy đang chờ đổi không được ưu tiên. Mobile chỉ dùng approved làm gợi ý chuẩn bị.
Các kiểm tra GPS, chữ ký, nonce, QR, integrity và trùng máy vẫn áp dụng.

`ATTENDANCE_GPS_EXPERIMENT=shadow` ghi một sự kiện `attendance.gps.low_accuracy_candidate`
cho mỗi lượt đã chuyển duyệt nếu máy đủ điều kiện, chỉ có LOW_ACCURACY, sai số dương
vượt ngưỡng cấu hình nhưng tối đa 75 m và toàn bộ vùng sai số nằm trong phiên.
Mặc định tắt. Chế độ shadow chỉ ghi nhận số liệu. Xem [cách đo trên mobile](../plans/fast-check-in-may-sach.md).
Chỉ đặt ATTENDANCE_DEVICE_CACHE=single-process khi có duy nhất một tiến trình
ghi quyền và phục vụ điểm danh. Máy đủ điều kiện trong cache phiên được gom ghi
lastSeenAt qua Redis. Khi tắt hoặc thiếu cache, server kiểm tra PostgreSQL trực tiếp.
Khi nâng cấp, chạy migration trước và triển khai đồng bộ sau khi chốt các phiên cũ.
Không chạy lẫn các phiên bản đọc buffer Redis khác nhau.

### Quản lý thiết bị

Admin và organizer vẫn có thao tác quản lý trực tiếp. Reset giữ lịch sử và yêu cầu
bỏ chặn trước nếu thiết bị đang bị chặn.

| API | Dữ liệu |
| --- | --- |
| GET `/v0/admin/devices` | Query tùy chọn `search`, `trustStatus`, `page` (từ 1), `limit` (1–100). Phân trang các liên kết hoạt động 1–1. Không bao gồm đề nghị đổi máy đang chờ hoặc liên kết đã thu hồi. |
| PATCH `/v0/admin/devices/:id/trust` | Body gồm `trustStatus` và `note` tùy chọn. |
| POST `/v0/admin/devices/:id/replace` | Gửi `newDeviceId`, tùy chọn `trustStatus` và `note`. Chỉ admin, cần yêu cầu đổi máy đang chờ cho khóa đích chưa có chủ và trạng thái TRUSTED. |
| DELETE `/v0/admin/devices/:id` | Xóa liên kết. Query `note` tùy chọn. |

`:id` là ID số của bản ghi. Nếu không tìm thấy, API trả 404 với mã
`DEVICE_TRUST_NOT_FOUND`. Máy thay thế chưa được duyệt hoặc đăng ký lại sau khi xóa có trạng thái
`UNVERIFIED` và vẫn được điểm danh bình thường. `BLOCKED` từ chối điểm danh.
`TRUSTED` vẫn phải qua kiểm tra GPS, thiết bị dùng chung, challenge và integrity.
Duyệt máy chỉ áp dụng từ lần kiểm tra tiếp theo, không tự duyệt lượt đang chờ.

### Challenge và xác minh integrity

`POST /v0/attendance/challenge` — JWT, body `{ sessionId }`, trả
`{ userId, nonce, expiresInSec, maxAccuracyMeters, qrMaxAccuracyMeters }`. Nonce dùng một lần, hết hạn sau 120 giây và gắn với
(user, phiên); bằng chứng integrity phải mang nonce này nên một gói hợp lệ bị
sao chép sang người khác, phiên khác hoặc dùng lại đều bị từ chối.

`INTEGRITY_MODE`:

- `off` (mặc định) chỉ tắt kiểm tra attestation. Chữ ký và nonce vẫn bắt buộc.
- `mock`: verifier giả để dev/test. Token có dạng `mock:valid:<nonce>` hoặc
  `mock:invalid:<nonce>`. Server **từ chối khởi động** với `mock` ở production.
- `play` dùng Google Play Integrity trên Android. Server kiểm tra package,
  thời gian (tối đa 120 giây, cho phép lệch trước 30 giây), nonce,
  `MEETS_DEVICE_INTEGRITY` và chính sách ứng dụng bên dưới.
  Token sai dẫn đến `INTEGRITY_FAILED`. Thiếu token (kể cả iOS)
  hoặc dịch vụ Google không khả dụng dẫn đến `INTEGRITY_UNAVAILABLE`
  và đề nghị gặp giảng viên nếu các kiểm tra khác không từ chối.

Với `INTEGRITY_MODE=play`, chọn `PLAY_INTEGRITY_POLICY` trong `server/.env`:

- `strict` (mặc định) yêu cầu `PLAY_RECOGNIZED` và `LICENSED`.
- `sideload` chỉ chạy khi `NODE_ENV=development` hoặc `test`. Server chấp nhận
  `UNRECOGNIZED_VERSION` hoặc `PLAY_RECOGNIZED` và bỏ qua giấy phép Play.
  Google phải trả đúng package và một chứng chỉ ký khớp `PLAY_INTEGRITY_CERT_SHA256`.
  Lấy 64 ký tự hex ở dòng `Signer #1 certificate SHA-256 digest` khi chạy
  `apksigner verify --print-certs <file.apk>`. Không dùng hash của file APK.
  Thiếu chứng chỉ hoặc app có verdict `UNEVALUATED` sẽ bị từ chối.
  Các bản cùng package ký bằng cùng khóa có thể dùng chung cấu hình này.

Để bật `play` trên standalone:

1. Bật Play Integrity API trong dự án Google Cloud. Đặt
   `EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER` bằng số
   dự án đó trong `client/mobile-client/.env`, tắt `EXPO_PUBLIC_MOCK_INTEGRITY`.
2. Dùng APK có module native và đúng cấu hình trên. Với `sideload`, cài APK trực tiếp.
   Với `strict`, liên kết dự án trên Play Console và cài từ Google Play bằng
   tài khoản được cấp quyền. App dùng nonce làm `requestHash`.
3. Trong `server/.env`, đặt `INTEGRITY_MODE=play`,
   `GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME=com.nhom09.gpsattendance` (khớp
   `ANDROID_PACKAGE` trong `client/mobile-client/.env`) và `GOOGLE_APPLICATION_CREDENTIALS_JSON` là JSON service account
   một dòng trong dấu nháy đơn. Chỉ lưu khóa trên server. Khởi động lại server.
   Server từ chối khởi động nếu thiếu cấu hình bắt buộc hoặc mode không hợp lệ.

## Attendance review

Cửa sổ duyệt bắt đầu tại `openAt` và kết thúc ngay khi đạt `closeAt + 10 phút`.
Từ mốc này danh sách duyệt trả rỗng và không nhận quyết định mới.
Quyết định được lưu cùng kết quả để có thể ghi lại lịch sử vào PostgreSQL nếu lần đầu lỗi.
Client không được gửi `reasons`.

### Danh sách review candidate

`GET /v0/attendance/sessions/:sessionId/reviews`

- Quyền: JWT, `organizer` tạo phiên.
- Chỉ tạo yêu cầu khi người tham gia chủ động gửi `requestReview: true` và nhận `REVIEW`.
- Server tự xác định lý do. Client không được gửi reasons.

```json
[
  {
    "reviewId": "3d62b1a1-fab9-4d8a-aeec-39da7cc89521",
    "sessionId": 1,
    "userId": 42,
    "student": {
      "code": "2312345",
      "role": "participant",
      "fullname": "Nguyễn Văn A"
    },
    "reasons": ["LOW_ACCURACY"]
  }
]
```

### Duyệt hoặc từ chối

`PATCH /v0/attendance/sessions/:sessionId/reviews/:userId`

- Quyền: JWT, `organizer` tạo phiên.
- Chỉ xử lý trong khoảng `openAt ≤ giờ máy chủ < closeAt + 10 phút`. Nhật ký lưu mã yêu cầu và đánh dấu `confirmedInPerson` cho quyết định duyệt có mặt.
- Gửi `reviewId` của yêu cầu đang xem cho cả hai quyết định. Nếu yêu cầu đã bị thay thế, tải lại danh sách trước khi quyết định.
- `approve` yêu cầu `confirmedInPerson: true` sau khi gặp và đối chiếu danh tính, chuyển record thành `present`. `reject` giữ `absent`.
- Cả hai quyết định đều đặt `updateBy` và khóa các lần check-in/resolve tiếp theo.
- Với yêu cầu cũ có `DEVICE_UNVERIFIED`, candidate có thêm `device: { reviewId, fingerprint, model }`.
  Gửi `trustDeviceReviewId` bằng `device.reviewId` cùng `approve` để tin tưởng
  thiết bị này. Bỏ trường trên nếu chỉ duyệt điểm danh. Server từ chối ID cũ
  hoặc thao tác kèm `reject`.
- Nếu Redis đã chốt điểm danh nhưng PostgreSQL không thể cấp quyền cho khóa
  (ví dụ máy vừa bị chặn), API trả `{ deviceTrusted: false }`. Kiểm tra lại
  trong mục Thiết bị. Khi cả hai thành công, giá trị này là `true`.

```json
{
  "reviewId": "3d62b1a1-fab9-4d8a-aeec-39da7cc89521",
  "decision": "approve",
  "confirmedInPerson": true,
  "reason": "Đã xác nhận sinh viên có mặt"
}
```

`decision` là `approve | reject`; `reason` là tùy chọn, tối đa 500 ký tự.
Quyết định thành công được ghi `AuditLog` với action `REVIEW_RESOLVED`. Nếu ghi
audit thất bại, quyết định Redis không bị hoàn tác và lỗi được ghi vào server log.

### Nhật ký hoạt động

`GET /v0/audit-logs` dùng Bearer JWT. Admin xem toàn bộ. Organizer chỉ xem
điểm danh của thành viên và quyết định xét duyệt trong phiên mình tạo. API
ẩn mã thiết bị và phản hồi chi tiết Play Integrity với organizer. Participant
nhận 403.

Lọc bằng `account` (một phần username), `device` (16 ký tự đầu SHA-256, chỉ
admin), `action`, `sessionId`, `from` (ISO, tính cả mốc đầu), `until` (ISO,
không tính mốc cuối). `page` bắt đầu từ 1. Trả `data.items` tối đa 20 sự kiện
mới nhất trước và `data.hasMore`.

PostgreSQL lưu trong `audit_logs`. Đăng nhập và điểm danh được ghi bất đồng bộ
sau phản hồi HTTP. Nếu tiến trình dừng đột ngột có thể mất sự kiện đang ghi.
`NOT_EVALUATED` nghĩa là chưa chạy bộ xác minh. `UNEVALUATED` là giá trị do
Google trả về. Không tự tạo lại lịch sử trước khi bật ghi log.

Khi chạy từ thư mục server, file `logs/requests-YYYY-MM-DD.jsonl` ghi từng
request đã hoàn thành, thời gian xử lý, mã lỗi và các dòng stack của lỗi server.
Ngày theo UTC. Lần ghi đầu ngày dọn file cùng mẫu, giữ ngày hiện tại và 13 ngày
trước. Quy tắc này không xóa dữ liệu PostgreSQL. Giữ thư mục logs ngoài web root.

### Cảnh báo vi phạm

Chạy migration `20261216010000_risk_flags` trước khi cập nhật API. Mỗi cờ
liên kết với bản ghi audit gốc. Khi có cờ, server chờ ghi audit và cờ cùng
giao dịch trước khi trả kết quả. Ràng buộc duy nhất theo người tham gia,
phiên và loại cờ ngăn cộng lặp, kể cả sau khi bác bỏ. Không tính hồi tố.

| Tín hiệu | Điểm |
|---|---:|
| Đăng ký cùng máy với tài khoản đã liên kết trong phiên đang mở | 0 |
| Thiết bị đã điểm danh trong cùng phiên | 30 |
| Vị trí giả lập | 40 |
| Không đạt kiểm tra thiết bị từ Google | 20 |
| Chứng chỉ APK không khớp cấu hình sideload | 50 |
| Xác minh chữ ký thiết bị thất bại | 50 |

Chỉ tính cờ OPEN và CONFIRMED trong 30 ngày gần nhất. Không tính điểm
cho lỗi mạng, thiếu token, thiết bị mới, GPS ngoài phạm vi hay nonce hết hạn.
Đăng nhập tài khoản khác trên cùng máy không tạo cờ dù hai người cùng có tên
trong phiên. Nếu lượt điểm danh đầu tiên hợp lệ, máy mượn vẫn được ghi nhận.
Chỉ khi một tài khoản khác cố dùng lại máy đã được ghi nhận trong phiên,
hệ thống mới gắn cờ và tạm ngưng Fast Check-in của fingerprint trong 14 ngày.
Lượt bị chặn vì `DUPLICATE_DEVICE` chỉ cộng 30 điểm cho tài khoản thử.
Mã thiết
bị là 16 ký tự đầu SHA-256 của khóa đã xác minh. Điểm thiết bị độc lập,
không dùng để phạt các tài khoản khác.

- Từ 20 điểm, hiển thị số cờ mở trên thanh điều hướng dashboard, cập nhật
  mỗi phút khi trang đang hiển thị. Organizer chỉ tính trong các phiên mình tạo.
- Từ 40 điểm, lượt sau nếu không bị từ chối sẽ cần duyệt với lý do
  `RISK_REVIEW`. Các điều kiện từ chối hiện có vẫn được ưu tiên.
- Từ 70 điểm, Admin lọc theo mục cần xử lý. Từ 100 điểm đã xác nhận còn
  hiệu lực, Admin có thể khóa thủ công kèm lý do. Khóa thu hồi refresh
  token, từ chối JWT của tài khoản bị khóa. Hết điểm không tự mở khóa.

| API | Phạm vi |
|---|---|
| `GET /v0/risk-flags` | Admin toàn hệ thống, organizer theo chủ phiên, participant chỉ bản thân |
| `GET /v0/risk-flags/alerts` | Số cờ mở cần lưu ý trên dashboard |
| `PATCH /v0/risk-flags/:id` | Body gồm `action` và `note` bắt buộc từ 1 đến 500 ký tự |

Danh sách trả về `items` và `hasMore`, 20 dòng/trang. Lọc theo `page`,
`userId` (dashboard) và `view` gồm `all`, `active`, `referred` (dashboard),
`high` (Admin). Participant gửi `EXPLAIN` và organizer gửi `REFER` mỗi bên
một lần trên cờ đang hiệu lực. Admin dùng `CONFIRM`, `DISMISS`, `CLEAR`,
`LOCK`, `UNLOCK`. Các thay đổi ghi vào nhật ký, không xóa bằng chứng.
Admin xem giải trình, đề nghị và lịch sử xử lý. Organizer không thấy giải
trình, mã thiết bị hay tổng điểm toàn hệ thống.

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

Base path là `/units`. Đọc yêu cầu JWT `admin` hoặc `organizer`; chỉ `admin` được tạo, sửa, xem trước khi xóa và xóa đơn vị.

| Method  | Path          | Quyền                         | Body                   | Data trả về          |
| ------- | ------------- | ----------------------------- | ---------------------- | -------------------- |
| `GET`   | `/units`      | JWT, `admin` hoặc `organizer` | Không có               | `Unit[]`             |
| `GET`   | `/units/tree` | JWT, `admin` hoặc `organizer` | Không có               | `UnitTreeResponse[]` |
| `GET`   | `/units/:id`  | JWT, `admin` hoặc `organizer` | Không có               | `Unit \| null`       |
| `POST`  | `/units`      | JWT, `admin`                  | `{ name, parentId? }`  | `Unit`               |
| `PATCH` | `/units/:id`  | JWT, `admin`                  | `{ name?, parentId?, confirmation? }` | `Unit`               |
| `GET` | `/units/:id/delete-preview` | JWT, `admin` | Không có | `{ children, users, participants }` |
| `DELETE` | `/units/:id` | JWT, `admin` | `{ confirmation }` | `{ id }` |

### Xóa đơn vị

Hộp thoại hiển thị số đơn vị con trực tiếp, tổng số người trực thuộc và số participant trong đó. Mỗi lần xóa, admin nhập `xac-nhan`. API nhận `{"confirmation":"xac-nhan"}` và bỏ qua khoảng trắng ở hai đầu. Thiếu hoặc sai xác nhận trả về HTTP 400.

Máy chủ kiểm tra lại trong giao dịch và trả về HTTP 409 nếu còn đơn vị con (`UNIT_HAS_CHILDREN`) hoặc người trực thuộc ở bất kỳ vai trò nào (`UNIT_HAS_USERS`). Hệ thống chỉ xóa một đơn vị trống, không xóa đệ quy.

### Chuyển nhánh đơn vị

Admin gửi `PATCH /units/:id` với `{"parentId": 42, "confirmation": "xac-nhan"}` để chuyển cả nhánh hoặc `{"parentId": null, "confirmation": "xac-nhan"}` để đưa lên gốc. Đổi cha yêu cầu xác nhận mỗi lần, kể cả khi đổi tên cùng lúc. Khi chỉ đổi tên, gửi riêng `name`. Có thể gửi `name` và `parentId` cùng lúc. Máy chủ tự tính `level` của gốc là 0 và của con bằng cấp của cha cộng 1. Client không gửi `level`.

Tạo và chuyển nhánh được tuần tự hóa trong PostgreSQL. Nếu ghi một cấp thất bại, toàn bộ thay đổi được hoàn tác. Không cho chọn chính mình, hậu duệ hoặc cha không tồn tại. Dùng GET /units/tree để đọc lại cả cây sau khi lưu.

Bộ lọc đơn vị lấy cả người trực thuộc nút được chọn và các nút con. Loại trừ áp dụng cho cả nhánh sau khi hợp các tiêu chí. Chuyển nhánh giữ nguyên unitId của thành viên và danh sách phiên đã chốt. Phiên chưa chốt sẽ dùng cây mới.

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

## Standalone Android

Các đường dẫn dưới đây dùng JWT và trả dữ liệu trong `ApiResponse.data`. Thời điểm là ISO 8601. Khoảng lọc tính từ `from` đến trước `until`, theo giờ mở phiên.

| API | Quyền và dữ liệu |
| --- | --- |
| GET /v0/attendance-sessions/:id/qr | Chủ phiên đang mở nhận `{token, expiresAt}`, không cache. Mã có hiệu lực 30 giây theo giờ server. |
| POST /v0/attendance/check-in | Thêm `qrToken` tùy chọn cùng GPS mới và chứng thực thiết bị như cũ. Mã sai trả `REJECTED` với `INVALID_QR`, giữ yêu cầu duyệt hiện có. Mã đúng hỗ trợ GPS sát biên hoặc sai số tối đa 75 m theo điều kiện ở trên, có thể dùng chung trong một phiên. |
| PATCH /v0/attendance-sessions/:id/close | Chủ phiên đang mở đóng ngay, giữ kết quả. Hạn duyệt và lịch ghi PostgreSQL chuyển về thời điểm đóng cộng 10 phút. |
| PATCH /v0/attendance-sessions/:id/records/:userId | Chủ phiên đã đóng gửi `{status, reason}`. Chấp nhận present, late, absent, excused và lý do có nội dung tối đa 500 ký tự. Từ chối khi đang chờ duyệt hoặc đang flush. |
| GET /v0/attendance-sessions/me | Không truyền scope giữ cách đọc cũ. `scope=current` lấy phiên mở. `scope=history&limit=20&before=123` lấy phiên đóng theo ID giảm dần, bỏ before ở trang đầu, trang sau dùng ID cuối trang trước, limit 1–100. `scope=calendar` yêu cầu from và until cách nhau tối đa 8 ngày. Lịch dự kiến có thể đổi đến khi chốt danh sách. |
| POST /v0/attendance/analytics/query | Admin xem toàn bộ, organizer chỉ xem phiên mình tạo. Chọn chỉ số trong `select`. Cần `where.sessionId` hoặc khoảng `where.openAt` từ `gte` đến trước `lt` tối đa 366 ngày. Có thể lọc thêm theo `userCode` và `currentUnitId`. |
| PATCH /v0/users/me | Chỉ đổi `fullname` của người đăng nhập, tối đa 100 ký tự, không được toàn khoảng trắng. |

Báo cáo bỏ phiên chưa mở và phiên hủy. Mỗi cặp người và phiên tính một lần. Trên chi tiết, khi status là absent, dùng reviewState để tách pending (đang chờ duyệt), unmarked (chưa điểm danh) và locked (đã chốt). Hai nhóm đầu vẫn thuộc mẫu số nhưng chưa tính vắng. `attendanceRate` bằng (present + late) / total. `completionRate` cộng thêm excused vào tử số. Cả hai trả null khi total bằng 0. Cờ `provisional` cho biết số liệu còn tạm thời. Excel dùng cùng quy tắc.

Thống kê mặc định dùng `scope: "finalized"`. Chọn `"all"` để tính cả các phiên đang mở hoặc `"provisional"` để chỉ xem các phiên chưa ghi vào PostgreSQL. Kết quả nằm trong `data.rows`, phân trang bằng `take`, `skip` và `data.hasMore`. Để xem danh sách vắng, nhóm theo `userCode`, chọn `absentSessionIds`, `finalizedTotal` và `finalizedAbsent`, rồi lọc bằng `having.finalizedAbsent.gte`. Xem [ví dụ truy vấn](../plans/attendance-semantic-layer.md).

Với phiên có danh sách đã chốt, chi tiết và thống kê đối chiếu từng người với danh sách trước khi trả kết quả. Khi thiếu bản ghi, API thống kê trả 503 với mã `ATTENDANCE_ANALYTICS_RECORD_UNAVAILABLE`. API chi tiết phiên và lịch cá nhân ở `scope=current`, `history` hoặc `report` trả 503 với mã `ATTENDANCE_SESSION_RECORD_UNAVAILABLE`. Cần đối soát dữ liệu trước khi kết luận vắng. Danh sách đã chốt rỗng vẫn hợp lệ.

Sau hiệu chỉnh, API chỉ hiển thị `checkedInAt` cho trạng thái có mặt hoặc đi muộn. Bản ghi gốc vẫn giữ thời điểm thực tế để đối soát. Không suy diễn giờ điểm danh từ giờ hiệu chỉnh.

## Standalone Android 7A–7D

Các đường dẫn dưới đây dùng tiền tố `/v0/attendance-sessions` trừ khi đã ghi đầy đủ. Tất cả yêu cầu JWT, giữ cấu trúc `ApiResponse<T>`. Header `X-Server-Time` là mili giây Unix khi API nhận yêu cầu. Client ước lượng giờ máy chủ tại trung điểm chuyến đi bằng đồng hồ đơn điệu. Bỏ qua mẫu mất từ 5 giây. Không dùng giờ hiển thị để xác thực GPS hoặc QR.

| API | Quyền và dữ liệu |
| --- | --- |
| GET /operations | Admin. `requests`, `meanMs`, `attempts`, `rejected` theo mã lý do, `overdue` gồm ID phiên quá hạn, `scheduler` gồm queued, due, failures, retrying. Scheduler trả null nếu không đọc được Redis. Số liệu yêu cầu và lỗi tính từ lúc khởi động tiến trình. Mỗi lý do được tính một lần mỗi lượt, một lượt có thể có nhiều lý do. |
| GET, POST /places và PATCH /places/:id | Organizer quản lý danh mục riêng. Khi thêm hoặc thay thế, gửi đầy đủ name, address, notes, active, latitude, longitude, radius (mét). Chọn địa điểm sẽ sao chép tọa độ và bán kính vào yêu cầu tạo phiên. |
| POST / | Có thể thêm `seriesId` dạng UUID. Một lần lặp có khóa duy nhất theo chủ phiên, seriesId và openAt gốc. Gửi lại sau khi tạo trả phiên cũ. Yêu cầu tạo đồng thời có thể trả 409. Đổi giờ không thay khóa lần lặp. |
| PATCH /:id và PATCH /:id/cancel | Thêm `?pendingOnly=true` khi xử lý chuỗi để từ chối nếu phiên đã mở. Mỗi lần lặp có lịch và khóa danh sách riêng. |
| GET /:id/live?version=… | Chủ phiên nhận version và detail. Nếu nội dung trùng phiên bản gửi lên, detail bằng null. Server vẫn đọc chi tiết và tính băm. Dashboard kiểm tra mỗi 5 giây khi tab hiển thị và tự làm mới đang bật. |
| GET /v0/audit-logs?sessionId=…&participantId=… | Lọc lượt gửi theo User.id của người gửi và các quyết định theo người được duyệt hoặc hiệu chỉnh. Giữ giới hạn chủ phiên của organizer. |
| GET /notices | Participant nhận thông báo mới nhất mỗi phiên, gồm session đã ẩn vị trí đích, kind, version và read. Lần đồng bộ tìm lịch từ 24 giờ trước đến 7 ngày tới, kiểm tra lại phiên đã theo dõi và quyết định trong 30 ngày. Nhắc trước 15 phút. Chỉ báo hủy cho người từng thấy phiên. Không gửi push. |
| PATCH /notices/:id | Gửi `{ "version": "…" }` để đánh dấu đọc theo User.id và ID phiên. Bản cũ không ghi đè trạng thái thông báo mới. |
| GET /me?scope=report | Lọc openAt từ from đến trước until. Phân trang giảm theo ID bằng before và limit (tối đa 100). Bao gồm phiên đã mở có tên trong danh sách, loại phiên hủy. provisional phân biệt kết quả chưa flush. Mobile tải hết các trang trước khi tính hai tỷ lệ theo mục 6. |
| PATCH /v0/users/:id/unit/:unitId | Chỉ admin. Đặt đơn vị của User.id, trả id và unitId. Không sửa danh sách đã chốt. |

### Nhập danh sách

Tải mẫu CSV trong Quản lý người dùng hoặc Tags. Dùng UTF-8 hoặc trang tính đầu tiên của XLSX. Giữ mã có số 0 ở đầu dưới dạng văn bản. Bảo vệ tệp chứa mật khẩu và xóa bản tạm sau khi sử dụng.

- Người dùng dùng các cột `code,unitId,fullname,username,password,role`. Tạo tài khoản cần đủ dữ liệu và role participant hoặc organizer. Chuyển đơn vị chỉ điền hai cột đầu.
- Gán tag dùng `code,tagId`. Chỉ dùng tag hiện có thuộc quyền quản lý.
- Xem trước lỗi từng dòng. Nút xác nhận thực hiện tuần tự các dòng hợp lệ qua API hiện có. Nếu mất kết nối, tải lại tệp để đối chiếu các dòng đã thành công trước khi xác nhận tiếp. Lịch lặp cũng được xử lý từng phiên, không có giao dịch chung cho cả chuỗi.
