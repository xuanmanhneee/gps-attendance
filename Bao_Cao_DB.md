# BÁO CÁO CƠ SỞ DỮ LIỆU HỆ THỐNG ĐIỂM DANH GPS

> **Thời điểm đối chiếu:** 12/12/2026
> **Phạm vi:** Backend `server/attendance`, Prisma schema và lịch sử migration PostgreSQL trong repository.
> **Lưu ý:** Tài liệu này mô tả thiết kế trong mã nguồn. Không có truy vấn trực tiếp tới database staging/production trong quá trình lập báo cáo; vì vậy số lượng bản ghi, cấu hình runtime, trạng thái migration đã áp dụng và chính sách lưu trữ thực tế cần được xác nhận trên môi trường triển khai.

## 1. Mục tiêu và nguồn tham chiếu

Báo cáo giải thích cấu trúc dữ liệu, quan hệ giữa các bảng, ràng buộc, luồng ghi/đọc và cách vận hành database. Nguồn tham chiếu chính:

- [Prisma schema](./server/attendance/prisma/schema.prisma)
- [Thư mục migrations](./server/attendance/prisma/migrations/)
- [Prisma configuration](./server/attendance/prisma.config.ts)
- [Prisma runtime service](./server/attendance/src/common/database/prisma.service.ts)
- [Prisma pool configuration](./server/attendance/src/common/database/postgres-pool.config.ts)
- [Attendance session repository](./server/attendance/src/attendance-sessions/repositories/prisma-attendance-session.repository.ts)
- [Attendance record repository](./server/attendance/src/attendance-record/repositories/prisma-attendance-record.repository.ts)
- [Hướng dẫn vận hành Prisma](./server/attendance/src/prisma/README.md)
- [Script backup PostgreSQL](./scripts/backup-postgres.sh), [script restore PostgreSQL](./scripts/restore-postgres.sh) và [workflow kiểm chứng backup/restore](./.github/workflows/db-backup-verify.yml)

Repository hiện định nghĩa **27 Prisma model**, **16 enum**, và có **33 thư mục migration**. Tên model trong Prisma được ánh xạ sang tên bảng snake_case thông qua `@@map`; tên cột cũng có thể được ánh xạ bằng `@map`.

## 2. Tổng quan kiến trúc dữ liệu

- **DBMS:** PostgreSQL. Các Compose profile hiện có dùng image `postgres:16-alpine`; phiên bản production phải xác nhận riêng.
- **ORM:** Prisma 7 với `@prisma/adapter-pg`, kết nối qua `pg` Pool.
- **Schema source:** `server/attendance/prisma/schema.prisma`.
- **Migration source:** `server/attendance/prisma/migrations/`; provider được khóa là PostgreSQL.
- **Nguồn cấu hình migration:** `MIGRATION_DATABASE_URL` được ưu tiên, nếu không có thì dùng `DATABASE_URL`.
- **Dữ liệu nghiệp vụ chủ yếu:** tài khoản/hồ sơ, đơn vị, khóa học và ghi danh, phiên điểm danh, kết quả điểm danh, bằng chứng lịch sử, thiết bị tin cậy, audit, thông báo và tích hợp webhook.
- **Dữ liệu xử lý nóng:** attempt queue và attendance buffer có các cấu trúc ở Redis; chúng không phải bảng PostgreSQL. PostgreSQL là nơi lưu trữ bền vững cho các model được mô tả trong schema.

Các trường tọa độ dùng `Decimal` thay vì kiểu dấu phẩy động; khóa chính phần lớn là số tự tăng. Một số định danh kỹ thuật dùng UUID. Những cặp bảng nối nhiều-nhiều dùng khóa chính ghép.

## 3. Sơ đồ quan hệ thực thể

Sơ đồ sau biểu diễn các quan hệ chính khai báo trong Prisma schema hiện tại. Các quan hệ tùy chọn được ghi chú trong danh mục bảng; sơ đồ tập trung vào luồng dữ liệu, không thay thế toàn bộ định nghĩa field/index.

```mermaid
erDiagram
    USER ||--o| ACCOUNT : "có tài khoản"
    ACCOUNT ||--o{ REFRESH_SESSION : "có phiên làm mới"
    USER ||--o{ USER_TAG : "được gắn"
    TAG ||--o{ USER_TAG : "gán cho người dùng"
    UNIT o|--o{ UNIT : "đơn vị cha/con"
    UNIT o|--o{ USER : "phân công"
    UNIT o|--o{ COURSE : "quản lý"

    CAMPUS ||--o{ BUILDING : "bao gồm"
    BUILDING o|--o{ ROOM : "chứa"
    BUILDING o|--o{ ATTENDANCE_SESSION : "địa điểm"
    ROOM o|--o{ COURSE_SECTION : "phòng học"
    ROOM o|--o{ TIMETABLE_SLOT : "phòng lịch"
    ROOM o|--o{ ATTENDANCE_SESSION : "phòng phiên"

    COURSE ||--o{ COURSE_SECTION : "mở lớp học phần"
    ACADEMIC_TERM ||--o{ COURSE_SECTION : "thuộc học kỳ"
    USER o|--o{ COURSE_SECTION : "giảng dạy"
    COURSE_SECTION ||--o{ CLASS_ENROLLMENT : "danh sách ghi danh"
    USER ||--o{ CLASS_ENROLLMENT : "tham gia lớp"
    COURSE_SECTION ||--o{ TIMETABLE_SLOT : "có lịch"
    COURSE_SECTION o|--o{ ATTENDANCE_SESSION : "có phiên"
    TIMETABLE_SLOT o|--o{ ATTENDANCE_SESSION : "lập phiên"

    USER ||--o{ ATTENDANCE_SESSION : "tạo phiên"
    INTEGRATION_CLIENT o|--o{ ATTENDANCE_SESSION : "tạo qua tích hợp"
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_RECORD : "có kết quả"
    USER ||--o{ ATTENDANCE_RECORD : "được điểm danh"
    USER o|--o{ ATTENDANCE_RECORD : "cập nhật"
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_ATTEMPT : "nhận lần thử"
    USER ||--o{ ATTENDANCE_ATTEMPT : "gửi lần thử"
    USER o|--o{ ATTENDANCE_ATTEMPT : "duyệt"
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_HISTORY_EVENT : "ghi lịch sử"
    USER ||--o{ ATTENDANCE_HISTORY_EVENT : "đối tượng"
    USER o|--o{ ATTENDANCE_HISTORY_EVENT : "người thực hiện"
    ATTENDANCE_ATTEMPT o|--o{ ATTENDANCE_HISTORY_EVENT : "dẫn chiếu"
    ATTENDANCE_SESSION ||--o{ LECTURER_LOCATION_VERIFICATION : "xác minh vị trí"
    USER ||--o{ LECTURER_LOCATION_VERIFICATION : "giảng viên"

    INTEGRATION_CLIENT ||--o{ WEBHOOK_DELIVERY : "nhận webhook"
    ATTENDANCE_SESSION ||--o{ WEBHOOK_DELIVERY : "sự kiện phiên"
    ATTENDANCE_SESSION o|--o{ NOTIFICATION : "phát thông báo"
    USER o|--o{ NOTIFICATION : "tạo thông báo"
    NOTIFICATION ||--o{ USER_NOTIFICATION_STATE : "trạng thái nhận"
    USER ||--o{ USER_NOTIFICATION_STATE : "đọc thông báo"
    USER ||--o{ PUSH_TOKEN : "đăng ký token"

    USER ||--o{ REGISTERED_DEVICE : "đăng ký thiết bị"
    USER ||--o{ DEVICE_INTEGRITY_CHECK : "được kiểm tra"
    REGISTERED_DEVICE o|--o{ DEVICE_INTEGRITY_CHECK : "thiết bị"
    ATTENDANCE_SESSION o|--o{ DEVICE_INTEGRITY_CHECK : "phiên kiểm tra"
    USER o|--o{ AUDIT_LOG : "tác nhân"
```

### 3.1. Các trung tâm dữ liệu nghiệp vụ

1. **`User` là hồ sơ nghiệp vụ**, chứa `User.id`, mã người dùng, role và thông tin cá nhân/tổ chức.
2. **`Account` là thông tin đăng nhập**, liên kết một-một với `User`; `Account.id` khác với `User.id`. JWT và các quan hệ nghiệp vụ phải dùng đúng loại ID.
3. **`AttendanceSession` là đơn vị tổ chức**, xác định người tạo, thời gian, vị trí, lớp học phần và điều kiện tham gia.
4. **`AttendanceRecord` là trạng thái/kết quả hiện hành** của một user trong một session; ràng buộc unique bảo đảm một hàng kết quả cho mỗi cặp session-user.
5. **`AttendanceAttempt` và `AttendanceHistoryEvent` là bằng chứng chi tiết** về các lần check-in, đánh giá và thay đổi trạng thái; không đồng nghĩa với kết quả hiện hành.
6. **`WebhookDelivery` là outbox** cho việc phát sự kiện ra hệ thống ngoài; trạng thái giao được lưu riêng với dữ liệu phiên.

## 4. Danh mục bảng theo miền

### 4.1. Danh tính, tài khoản và tổ chức

| Model / bảng | Vai trò và dữ liệu quan trọng | Khóa/quan hệ chính |
|---|---|---|
| `User` / `users` | Hồ sơ người dùng: `code`, `role`, `fullname`, `unitId`, email, trạng thái xác minh email và thông tin hồ sơ. | PK `id`; unique `code`; FK tùy chọn tới `Unit`; có nhiều quan hệ tới lớp, phiên, kết quả, attempt, thiết bị, audit và thông báo. |
| `Account` / `accounts` | Định danh đăng nhập: username, password hash tùy chọn, Google ID tùy chọn, trạng thái tài khoản. | PK `id`; unique `userId`, `username`, `googleId`; FK tới `User` theo quan hệ một-một. |
| `RefreshSession` / `refresh_sessions` | Theo dõi refresh-token đã hash, `jti`, `familyId`, hạn dùng, thu hồi và quan hệ rotation. | PK UUID; unique `tokenHash`, `jti`, `replacedBySessionId`; FK `accountId`; index theo account, expiry, family. |
| `Unit` / `units` | Cây tổ chức dạng cha-con, cấp đơn vị và mã ngoài. | PK `id`; tự tham chiếu `parentId`; unique `externalCode` nếu có. |
| `Tag` / `tags` | Nhãn do owner tạo để phân loại người dùng. | PK `id`; index `ownerId`. |
| `UserTag` / `user_tags` | Bảng nối người dùng và tag. | PK ghép `(tagId, userId)`; FK tới `Tag` và `User`, cascade khi xóa hai phía. |

Role trong schema chuẩn hóa là `admin`, `organizer`, `participant`. `Account.id` không được nhầm với `User.id`; quy ước chi tiết ở [auth guards](./docs/conventions/auth-guards.md) và [roles](./docs/conventions/roles.md).

### 4.2. Học vụ và địa điểm

| Model / bảng | Vai trò và dữ liệu quan trọng | Khóa/quan hệ chính |
|---|---|---|
| `AcademicTerm` / `academic_terms` | Kỳ học: năm học, học kỳ, ngày bắt đầu/kết thúc, cờ dùng khoảng ngày mặc định. | PK `id`; unique `(academicYear, semester)`. |
| `Course` / `courses` | Danh mục môn học: mã, tên, tín chỉ, đơn vị và người tạo. | PK `id`; unique `code`; FK tùy chọn tới `Unit` và `User`. |
| `CourseSection` / `course_sections` | Lớp học phần theo môn/kỳ, giảng viên, phòng và sĩ số tối đa. | PK `id`; unique `(termId, code)`; FK tới môn và kỳ; giảng viên/phòng tùy chọn. |
| `ClassEnrollment` / `class_enrollments` | Quan hệ ghi danh người học vào lớp học phần, trạng thái active/withdrawn/completed. | PK ghép `(courseSectionId, userId)`; index theo lớp/trạng thái và user/trạng thái. |
| `TimetableSlot` / `timetable_slots` | Lịch học theo thứ, ngày cụ thể tùy chọn, phút bắt đầu/kết thúc, phòng. | PK `id`; FK tới lớp; phòng tùy chọn; index theo lớp/thứ và phòng/thứ. |
| `Campus` / `campuses` | Cơ sở vật chất cấp campus. | PK `id`; unique `code`. |
| `Building` / `buildings` | Tòa nhà/cơ sở có tọa độ, bán kính GPS, loại và trạng thái. | PK `id`; unique `code`; FK bắt buộc tới `Campus`; index `(campusId, type, status)`. |
| `Room` / `rooms` | Phòng học, tầng, trạng thái và tọa độ tùy chọn. | PK `id`; unique `code`; FK tùy chọn tới `Building`. |

`AttendanceSession` có thể gắn với lớp học phần, tòa nhà, phòng và một lịch cụ thể. Các FK này phần lớn nullable nhằm cho phép phiên được tạo thủ công hoặc không gắn toàn bộ cấu trúc học vụ.

### 4.3. Điểm danh, lịch sử và tích hợp

| Model / bảng | Vai trò và dữ liệu quan trọng | Khóa/quan hệ chính |
|---|---|---|
| `AttendanceSession` / `attendance_sessions` | Phiên điểm danh: tiêu đề, cửa sổ thời gian, tọa độ/radius, trạng thái, người tạo, vị trí, cấu hình BLE, participant criteria và thời điểm finalize. | PK `id`; FK creator bắt buộc; FK liên kết học vụ/địa điểm/integration tùy chọn; index theo creator, thời gian và các FK thường truy vấn. |
| `AttendanceRecord` / `attendance_records` | Kết quả hiện hành: trạng thái, thời điểm check-in, device, tọa độ, accuracy, khoảng cách và người cập nhật. | PK `id`; unique `(sessionId, userId)`; FK tới session/user; index theo session/status/time và user/updatedAt. |
| `AttendanceAttempt` / `attendance_attempts` | Một lần gửi check-in: GPS, mock-location flag, device, server timestamp, kết quả, lý do, metadata và thông tin review. | PK `id`; unique `queueId` nullable; FK session/user, reviewer tùy chọn; index theo session-user/time, session-device/time và user-result/time. |
| `AttendanceHistoryEvent` / `attendance_history_events` | Dòng sự kiện phục vụ truy vết: tạo/gán session, attempt, GPS verdict, quyết định review và cập nhật record. | PK `id`; unique `sourceKey` nullable; FK session/user, actor/attempt tùy chọn; index theo user/time, session-user/time và attempt. |
| `LecturerLocationVerification` / `lecturer_location_verifications` | Bằng chứng kiểm tra vị trí người tổ chức: tọa độ, accuracy, thời điểm client/server, khoảng cách và verdict. | PK `id`; FK session và lecturer; index theo session/time, lecturer/time. |
| `IntegrationClient` / `integration_clients` | Client tích hợp ngoài, hash API key, webhook URL/secret, rate limit và cờ hoạt động. | PK `id`; unique `apiKeyHash`; có nhiều session và delivery. |
| `WebhookDelivery` / `webhook_deliveries` | Outbox giao sự kiện: event ID/type, payload, retry count, thời gian retry, HTTP status và lỗi cuối. | PK `id`; unique `eventId` và `(integrationClientId, sessionId, eventType)`; index `(status, nextAttemptAt)`. |

`AttendanceRecord` lưu trạng thái cuối cùng dùng cho truy vấn nhanh; `AttendanceAttempt` lưu lịch sử lần thử; `AttendanceHistoryEvent` lưu chuỗi sự kiện. Không nên gộp ba vai trò này khi đọc báo cáo hoặc thiết kế truy vấn.

### 4.4. Vận hành, thông báo và độ tin cậy thiết bị

| Model / bảng | Vai trò và dữ liệu quan trọng | Khóa/quan hệ chính |
|---|---|---|
| `Notification` / `notifications` | Nội dung thông báo, loại, người tạo và session liên quan nếu có. | PK `id`; FK session/user creator tùy chọn; index theo thời gian và session. |
| `UserNotificationState` / `user_notification_states` | Trạng thái nhận/đọc thông báo theo từng user. | PK ghép `(notificationId, userId)`; FK cascade; index theo user, readAt, createdAt. |
| `PushToken` / `push_tokens` | Push token, nền tảng và device ID tùy chọn. | PK `id`; unique token; FK user; index user. |
| `RegisteredDevice` / `registered_devices` | Thiết bị đã biết, trạng thái tin cậy, thời điểm lần đầu/cuối và dữ liệu Apple App Attest. | PK `id`; unique `(userId, deviceId)`; `appAttestCounter` là `BigInt`; public key và key ID có thể null. |
| `DeviceIntegrityCheck` / `device_integrity_checks` | Kết quả kiểm tra Play Integrity/App Attest, verdict, reasons và liên kết session/device tùy chọn. | PK `id`; unique `sourceKey` nullable; FK user, device/session tùy chọn; index theo user/time, device/time và session. |
| `AuditLog` / `audit_logs` | Tác nhân, action, loại/ID entity, metadata JSON, request ID và thời điểm. | PK `id`; unique `sourceKey` nullable; FK actor tùy chọn; index actor/time, entity/type-ID và thời gian. |

## 5. Khóa, ràng buộc và kiểu dữ liệu

### 5.1. Khóa và tính duy nhất

- Phần lớn bảng dùng khóa chính `Int` tự tăng.
- `RefreshSession.id`, `jti`, `familyId`, `WebhookDelivery.eventId` và `AttendanceAttempt.queueId` dùng UUID theo mục đích tương ứng.
- Bảng nối dùng khóa ghép ở `UserTag`, `ClassEnrollment`, `UserNotificationState`.
- Các unique constraint nghiệp vụ quan trọng:
  - `User.code`; `Account.username`, `Account.userId`, `Account.googleId`.
  - `Course.code`; `AcademicTerm(academicYear, semester)`; `CourseSection(termId, code)`.
  - `AttendanceRecord(sessionId, userId)` — ngăn tạo hai kết quả hiện hành cho cùng user/session.
  - `RegisteredDevice(userId, deviceId)`.
  - `AttendanceSession(integrationClientId, externalId)` và `WebhookDelivery(integrationClientId, sessionId, eventType)`.
  - `sourceKey` và `queueId` trên một số bảng hỗ trợ loại trùng khi retry.
- Trong PostgreSQL, unique constraint có cột nullable cho phép nhiều hàng có giá trị `NULL` trong các trường hợp thường gặp; do đó unique `(integrationClientId, externalId)` không đồng nghĩa mọi session đều phải có external ID.

### 5.2. Kiểu dữ liệu quan trọng

| Nhóm | Dùng trong schema | Ý nghĩa |
|---|---|---|
| Tọa độ GPS | `Decimal(10,7)` | Tọa độ session, tòa nhà và attempt; tránh sai số tích lũy của floating-point khi lưu giá trị thập phân. |
| Khoảng cách/accuracy/radius | `Decimal(8,2)` | Đơn vị mét theo quy ước domain. |
| Mảng | `String[]` | Lý do/verdict và một số trường giải thích; trên PostgreSQL được lưu dạng array. |
| JSON | `Json`/`JsonB` | `participantCriteria`, metadata attempt/audit và webhook payload, dùng cho cấu trúc linh hoạt. |
| Thời gian | `DateTime` / `Date` | Thời điểm và ngày học; migration hiện dùng timestamp có độ chính xác mili-giây cho nhiều trường thời gian. Cần thống nhất timezone ở tầng API, job và client. |
| Bằng chứng App Attest | `BigInt` counter, `Text` public key | Counter chống replay không bị giới hạn ở số nguyên 32-bit; public key không phải private key. |
| Trạng thái | PostgreSQL enum | Role, session, attendance, attempt, enrollment, thiết bị, webhook và loại event được giới hạn bằng enum. |

### 5.3. Check constraint được tạo bằng migration SQL

Một số miền giá trị quan trọng được bảo vệ ở PostgreSQL, ngoài validation của API:

- Tọa độ latitude trong `[-90, 90]`, longitude trong `[-180, 180]`.
- Radius của session lớn hơn 0.
- Khoảng cách không âm.
- `accuracy` của attempt được migration nới giới hạn tới `0..1000`; validation nghiệp vụ có thể chặt hơn tùy luồng.
- `TimetableSlot.dayOfWeek` nằm trong `1..7`; start minute `0..1439`; end minute `1..1440`; giờ kết thúc lớn hơn giờ bắt đầu.

Khi chỉnh các giá trị này cần đọc migration áp dụng cuối cùng, không chỉ dựa vào migration đầu tiên. Ví dụ accuracy được thay đổi qua migration `20260919000000_relax_gps_accuracy_check`.

## 6. Chính sách quan hệ và xóa dữ liệu

Schema khai báo các kiểu xóa nhằm giữ tính nhất quán:

- `CASCADE`: xóa dữ liệu phụ thuộc có vòng đời gắn chặt như `UserTag`, enrollment, recipient-state và một số dữ liệu phụ thuộc session/user.
- `RESTRICT`: ngăn xóa user/course/campus/client khi dữ liệu quan trọng còn tham chiếu tới chúng.
- `SET NULL`: giữ bản ghi lịch sử nhưng bỏ liên kết tùy chọn như actor, reviewer, room hoặc một số tham chiếu địa điểm.

Ví dụ quan trọng:

- Xóa session có thể xóa attendance record/attempt/history gắn với session theo FK hiện hành. Session được tham chiếu bởi webhook outbox lại có `RESTRICT`; repository hiện xóa delivery trước khi xóa session trong transaction.
- Xóa user có thể bị chặn bởi attendance record/attempt do các FK `RESTRICT`; không nên coi việc xóa hồ sơ là thao tác đơn giản.
- `AuditLog` giữ được dấu vết khi user tác nhân bị xóa bằng cách đặt `actorUserId` về null.

Trước khi xóa hoặc ẩn danh dữ liệu production, phải kiểm tra FK trên database thực tế, yêu cầu lưu trữ hồ sơ và ảnh hưởng đến lịch sử/audit. Tài liệu này không đề xuất xóa bảng hoặc dữ liệu.

## 7. Các luồng persistence chính

### 7.1. Khởi tạo session và danh sách attendance

Khi tạo session cùng danh sách user, `PrismaAttendanceSessionRepository.createWithRecords` chạy trong một transaction:

1. Tạo `AttendanceSession`.
2. Tạo `AttendanceRecord` ban đầu với trạng thái `absent` cho roster.
3. Ghi các event `SESSION_CREATED` vào `AttendanceHistoryEvent`.
4. Ghi `SESSION_CREATED` vào `AuditLog`.

Nếu một bước trong transaction thất bại, toàn transaction không được commit; tránh session tồn tại mà thiếu một phần roster/audit khởi tạo.

### 7.2. Check-in và lưu attempt bất đồng bộ

Check-in tách riêng hai khái niệm:

- Redis giữ queue/pending/buffer nóng cho xử lý bất đồng bộ và cập nhật tức thời.
- Worker persist attempt, history, integrity check và audit xuống PostgreSQL theo batch; các model tương ứng là `AttendanceAttempt`, `AttendanceHistoryEvent`, `DeviceIntegrityCheck` và `AuditLog`.
- `queueId`/`sourceKey` unique hỗ trợ nhận diện bản ghi đã ghi khi xử lý lại. Việc retry không đồng nghĩa mọi thao tác ở các bảng đều nằm trong một transaction duy nhất; cần tiếp tục đối soát attempt, history, integrity và audit.
- `AttendanceRecord` là kết quả hiện hành, có thể được cập nhật riêng khi verdict nghiệp vụ được chấp nhận hoặc khi buffer flush.

### 7.3. Flush attendance buffer và finalize session

`upsertRecordsAndFinalize` chia các bản ghi thành batch 100:

1. Mỗi batch upsert `AttendanceRecord` theo unique key `(sessionId, userId)` trong transaction của batch.
2. Transaction của batch cuối kiểm tra session, tránh finalize session bị hủy hoặc đã finalize.
3. Cùng transaction đó đặt `finalizedAt`; nếu session có liên kết integration, tạo `WebhookDelivery` outbox trong cùng transaction.
4. Redis buffer chỉ được xóa sau khi dữ liệu bền vững đã ghi thành công theo luồng flush hiện tại.

Các batch trước có thể đã commit nếu batch sau lỗi. Upsert giúp lượt flush lại cập nhật cùng hàng thay vì tạo duplicate. Vì vậy phải xem cả `finalizedAt`, row counts và trạng thái Redis khi xác minh; chỉ thấy API trả success không chứng minh session đã finalize.

### 7.4. Override và lưu dấu vết

Override một attendance record được thực hiện trong transaction: cập nhật trạng thái `AttendanceRecord`, ghi `AuditLog` (giá trị cũ/mới, actor, lý do), và ghi `AttendanceHistoryEvent` loại `RECORD_UPDATED`. Điều này giúp truy vấn trạng thái mới và giải thích thay đổi có quan hệ transaction.

### 7.5. Webhook outbox

Outbox lưu `payload`, event ID, retry count, lịch thử lại, response code/lỗi cuối và trạng thái giao. Session finalize và tạo outbox được commit cùng transaction, nhờ đó giảm nguy cơ session đã finalize nhưng chưa có sự kiện cần gửi. Giao HTTP thành công là bước xử lý riêng và không nằm trong transaction database.

## 8. Chỉ mục và truy vấn

Các index hiện có phục vụ những truy vấn thường gặp:

- **Tài khoản/user:** tra theo username, code, role, unit, email; `User` có index role/unit và kết hợp role-unit.
- **Học vụ:** tra lớp theo course/lecturer/room; lấy roster theo section/status; lấy timetable theo section/day hoặc room/day.
- **Session:** lọc theo người tạo và thời gian, thời gian mở/đóng, course section, building, room, timetable slot.
- **Attendance:** unique session-user; lọc roster theo session/status/time; truy vấn theo user/updatedAt; attempts theo user/session/device/thời điểm; history theo user hoặc session-user.
- **Outbox:** tìm delivery cần gửi theo status và `nextAttemptAt`.
- **Audit:** tra theo actor/time, entity type/ID và time.

Index làm tăng dung lượng và chi phí ghi. Khi thay đổi query profile, hãy đo `EXPLAIN (ANALYZE, BUFFERS)` trên dữ liệu đại diện và kiểm tra index usage; không thêm index chỉ vì một cột có vẻ quan trọng. Index của khóa ngoại không phải lúc nào cũng tự được tạo, nên phải đối chiếu truy vấn thực tế.

## 9. Connection pool và truy cập đồng thời

### 9.1. Runtime pool

`PrismaService` tạo `pg` Pool, bọc bằng `PrismaPg`; cấu hình gồm:

- `DATABASE_URL` bắt buộc.
- `DB_POOL_MAX` phải là số nguyên dương; giá trị mặc định trong parser hiện tại là **2**.
- `connectionTimeoutMillis = 5000`.
- `idleTimeoutMillis = 30000`.
- `APP_ROLE` được gắn vào PostgreSQL `application_name` để phân biệt API/worker.

Ứng dụng hiện khai báo cả `DatabaseModule` (`common/database`) và `PrismaModule` (`src/prisma`). Mỗi module có `PrismaService` riêng và tự tạo pool riêng. Khi cả hai module được nạp trong cùng process, không nên tính ngân sách như chỉ có một pool: số connection tối đa có thể xấp xỉ hai pool × `DB_POOL_MAX` cho mỗi process, cộng migration, admin và công cụ khác. Cần theo dõi implementation khi refactor để tránh tính thiếu hoặc tính trùng.

Prisma runtime dùng pool của `pg` qua `PrismaPg`; tham số `connection_limit` trong URL không thay thế cấu hình `DB_POOL_MAX` cho pool adapter này. `MIGRATION_DATABASE_URL` tách URL migration khỏi URL ứng dụng nếu môi trường cần.

### 9.2. Giao dịch và tính nhất quán

- Dùng `$transaction` cho các thao tác nhiều bảng cần tính nguyên tử nghiệp vụ, như tạo session/roster/audit, override, flush cuối/finalize/outbox.
- `createMany` được dùng cho batch. Nơi có unique keys và retry cần quy định rõ `skipDuplicates`, kiểm tra count và thứ tự ACK.
- Không mặc định rằng mọi `createMany` nối tiếp trên nhiều model là atomic; phải xem ranh giới transaction trong repository cụ thể.
- Tính nhất quán phụ thuộc cả Redis queue/buffer và PostgreSQL. Cần cảnh báo queue backlog, lỗi ghi DB, connection acquire wait và lỗi flush.
- Isolation level mặc định PostgreSQL/Prisma không được override đồng nhất trong toàn dự án; chỉ chọn mức cao hơn khi có bằng chứng về race condition và kịch bản retry rõ ràng.

## 10. Migration và quy trình thay đổi schema

### 10.1. Các giai đoạn migration

33 migration trong repository phản ánh các giai đoạn chính:

| Giai đoạn | Nội dung |
|---|---|
| Khởi tạo và chuẩn hóa identity | Tạo các bảng người dùng/tài khoản/tag/unit/session/attendance; tách `Account` khỏi `User`; chuyển role về bộ role trung tính và đồng bộ dữ liệu role cũ. |
| Check-in và audit | Bổ sung attempt, GPS constraints/index, trạng thái chờ session, review audit, event history và mở rộng lý do/trạng thái review. |
| Học vụ và thông báo | Bổ sung term, course, section, enrollment, timetable, notification, push token, registered device, integrity check và audit log. |
| Địa điểm | Campus/building/room, dữ liệu registry, nguồn vị trí session và xác minh tọa độ người tổ chức. |
| Bảo mật tài khoản/thiết bị | Refresh-session rotation, Google OAuth ID, email verified, work-start date và khóa/counter Apple App Attest. |
| Queue/tích hợp | `queue_id`/idempotency keys, participant criteria, integration client, finalized timestamp và webhook outbox. |
| Học kỳ/import metadata | Cập nhật người tạo course và cờ `is_date_range_default` của academic term. |

Lịch sử migration cũ có enum role `lecturer`/`student`; schema hiện tại dùng `organizer`/`participant`. Khi dựng database từ đầu, migration phải được chạy tuần tự; không nên sửa migration đã deploy lên môi trường chia sẻ.

### 10.2. Quy trình chuẩn

**Local development**

```bash
cd server/attendance
pnpm exec prisma generate
pnpm exec prisma migrate status
pnpm exec prisma migrate dev --name descriptive_change
```

Review SQL vừa tạo, test và commit cả schema lẫn migration.

**Môi trường đã deploy**

```bash
pnpm --filter @gps-attendance/attendance exec prisma migrate deploy
pnpm --filter @gps-attendance/attendance exec prisma migrate status
```

Trước khi áp dụng: xác nhận đúng database URL, có backup theo quy trình, review thao tác `DROP`/`ALTER`/backfill/constraint, đánh giá lock và tương thích ngược với phiên bản ứng dụng đang chạy.

Không dùng `prisma migrate reset` trên dữ liệu cần giữ. `prisma db push` xuất hiện trong CI để dựng database test tạm; điều đó không phải quy trình phát hành schema cho production.

### 10.3. Điểm cần đối soát giữa schema và migration

Migration [`20261004000400_add_session_qr_challenges`](./server/attendance/prisma/migrations/20261004000400_add_session_qr_challenges/migration.sql) tạo bảng `session_qr_challenges`, unique `token_hash`, index `(session_id, expires_at)`, và thêm `attendance_attempts.qr_challenge_id`. Tuy nhiên:

- `schema.prisma` hiện không khai báo model `SessionQrChallenge`.
- `AttendanceAttempt` hiện không khai báo field/relation `qrChallengeId`.
- Tìm kiếm mã backend hiện tại không thấy code sử dụng `session_qr_challenges`.

Đây là khác biệt đáng chú ý giữa lịch sử migration và ORM schema. Không suy diễn rằng bảng chắc chắn không tồn tại ở database đã chạy migration; cũng không xóa bảng/cột tự động. Trước khi tạo migration tiếp theo, cần kiểm tra `prisma migrate status`, schema thực tế (`information_schema`), migration history trong `_prisma_migrations`, và quyết định có đưa model vào Prisma, tạo migration dọn dẹp có kiểm soát, hay giữ dữ liệu legacy.

Ngoài ra, migration theo tên có thể đã được áp dụng ở môi trường khác nhau. Chỉ kết quả truy vấn trên đúng môi trường mới xác định được schema đang chạy.

## 11. Backup, restore và phục hồi

- [Script backup](./scripts/backup-postgres.sh) tạo archive `pg_dump` custom format, kiểm tra được bằng `pg_restore --list`, và xóa archive cùng pattern cũ hơn 14 ngày trong thư mục đích.
- [Script restore](./scripts/restore-postgres.sh) kiểm tra archive và target DB, từ chối system database, yêu cầu xác nhận tên database đích, rồi chạy `pg_restore --clean --if-exists --exit-on-error`.
- [Workflow backup/restore verification](./.github/workflows/db-backup-verify.yml) chạy định kỳ/thủ công trên PostgreSQL 16 tạm: tạo bảng probe, backup, restore sang database kiểm chứng và đọc lại marker.
- Workflow chứng minh script có thể backup/restore một fixture trong CI; **không chứng minh** backup production tồn tại, mã hóa/được offsite, retention production phù hợp, RPO/RTO đạt yêu cầu hoặc toàn bộ dữ liệu ứng dụng đã được phục hồi.

Khuyến nghị vận hành:

1. Xác lập RPO/RTO theo yêu cầu nghiệp vụ và cấu hình lịch backup tương ứng.
2. Lưu backup mã hóa, hạn chế quyền đọc, có bản sao ngoài failure domain chính và chính sách retention được phê duyệt.
3. Theo dõi kết quả backup, dung lượng, thời gian tạo, quyền truy cập và tuổi bản backup gần nhất.
4. Diễn tập restore vào database cô lập; xác minh schema, migration status, số liệu nghiệp vụ và luồng đăng nhập/check-in.
5. Không đưa credential database hoặc dữ liệu cá nhân vào report/log; tách quyền ứng dụng, migration, backup và read-only analytics nếu triển khai yêu cầu.

## 12. Bảo mật và vòng đời dữ liệu

- Password được lưu ở `passwordHash`, không phải password gốc; API key tích hợp có trường `apiKeyHash`.
- `IntegrationClient.webhookSecret` được lưu trong schema ở cột `webhook_secret`; luồng webhook cần đọc secret này để ký HMAC. Cần kiểm soát quyền DB, log, backup và API response đối với cột nhạy cảm; schema hiện tại không thể hiện lớp mã hóa field-level.
- `RegisteredDevice.appAttestPublicKey` là public key, nhưng key ID/counter và integrity result vẫn là dữ liệu bảo mật cần kiểm soát truy cập.
- GPS coordinates, device identifiers, attendance history, email/số điện thoại và audit metadata có thể là dữ liệu nhạy cảm. Cần chính sách retention, xóa/ẩn danh, quyền truy cập theo vai trò và quy trình xử lý yêu cầu chủ thể dữ liệu.
- Không có TTL/retention policy tổng quát được khai báo trong Prisma schema cho audit, attempts, location verification hoặc notifications. Retention cần được xác định nghiệp vụ và triển khai có kiểm soát, không tự ý xóa lịch sử.
- Giới hạn đọc/ghi phải áp dụng ở service/API; FK và enum bảo vệ tính hợp lệ quan hệ/trạng thái nhưng không thay thế authorization.

## 13. Giám sát và kiểm tra sức khỏe

Các tín hiệu database nên được theo dõi cùng nhau:

- `pg_stat_activity`: connection count, trạng thái và `application_name`.
- Pool `totalCount`, `idleCount`, `waitingCount` và thời gian chờ acquire connection. Code đo wait samples qua `InstrumentedPgPool`.
- Lỗi connect/timeout và truy vấn chậm; query latency, lock wait, deadlock, transaction kéo dài.
- `max_connections`, CPU/RAM, dung lượng volume, tốc độ tăng table/index/WAL và trạng thái checkpoint.
- Số lượng hàng theo session sau flush, số attempt/history được đối soát, `finalizedAt`, outbox pending/failed.
- `prisma migrate status` và trạng thái migration applied/failed; health service hiện kiểm tra kết nối bằng query nhẹ và migration metadata.

Không đặt giá trị `max_connections`, `shared_buffers`, IOPS hay giới hạn dung lượng production từ cấu hình Compose local. Lấy giá trị runtime trực tiếp trên môi trường cần nghiệm thu.

## 14. Tình trạng đã xác nhận và giới hạn kết luận

| Hạng mục | Kết luận theo mã nguồn |
|---|---|
| ORM schema | 27 model, 16 enum trong `schema.prisma`. |
| Migration history | 33 migration directory trong repository. |
| Engine trong config | PostgreSQL; Compose hiện dùng PostgreSQL 16. |
| Runtime adapter | Prisma 7 `PrismaPg` với node-postgres pool tùy chỉnh. |
| Runtime pool default | `DB_POOL_MAX` mặc định 2 trong parser hiện tại; hai Prisma module/provider riêng trong AppModule có thể tạo hai pool/process. |
| Attendance uniqueness | Database giới hạn một `AttendanceRecord` cho mỗi `(sessionId, userId)`. |
| Transaction minh họa | Tạo session/roster/audit, override, batch cuối/finalize/outbox có transaction theo repository. |
| Backup/restore | Có scripts và workflow xác minh fixture trong CI; chưa phải bằng chứng backup production. |
| Schema/migration drift | Migration-only `session_qr_challenges` và `qr_challenge_id` chưa được biểu diễn trong schema Prisma hiện tại. |
| Runtime production | Không được truy vấn trong báo cáo; chưa xác nhận bản PostgreSQL, dữ liệu, `max_connections`, migration status, backup hay retention thực tế. |

## 15. Kết luận

Database được thiết kế theo PostgreSQL quan hệ, với các miền dữ liệu từ identity/học vụ đến phiên điểm danh, kết quả, lịch sử/audit, integrity thiết bị và webhook outbox. Các ràng buộc unique, FK, enum, check constraint và transaction giúp bảo vệ tính nhất quán; index được đặt theo các đường truy vấn phổ biến. Attendance record là trạng thái hiện hành, còn attempt/history/audit cung cấp bằng chứng và khả năng truy vết.

Điểm cần ưu tiên trước khi coi báo cáo là mô tả chính xác cho một môi trường đang chạy là đối soát schema thực tế với migration status, đặc biệt cấu trúc QR legacy; xác nhận số lượng Prisma pool và giới hạn PostgreSQL; đồng thời chứng minh backup/restore, retention và bảo vệ secret trên đúng môi trường. Không thể suy ra các kết quả đó chỉ từ schema trong repository.
