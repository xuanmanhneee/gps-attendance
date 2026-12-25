# BÁO CÁO CẢI TIẾN HỆ THỐNG GPS ATTENDANCE (12/12/2026 → 25/12/2026)

> **Phạm vi:** các thay đổi từ `12/12` đến `25/12/2026`, gồm các tính năng đã hoàn thiện và phần tối ưu trong working tree ngày `25/12` (gán phòng lớp học phần, tách cache Redis và cấu hình benchmark).
> - **Số slide:** 20 slide; trọng tâm là thay đổi và giá trị mang lại, số liệu chỉ dùng làm bằng chứng.

---

## Slide 1 — Trang bìa

### BÁO CÁO CẢI TIẾN HỆ THỐNG GPS ATTENDANCE
**Giai đoạn thực hiện: 12/12/2026 – 25/12/2026**

- **Chủ đề:** Nâng cấp tính năng, bảo mật, trải nghiệm người dùng, toàn vẹn dữ liệu và tối ưu chịu tải thực tế.
- **Thành phần bao phủ:** Backend (`server/attendance`) · Web Admin (`client/admin-dashboard`) · Mobile (`client/mobile-client`) · Windows BLE Broadcaster (`client/windows-ble-broadcaster`) · Hạ tầng Docker/Redis/Nginx.
- **Kết quả nổi bật:** Hệ thống được hoàn thiện về nghiệp vụ, bảo mật, trải nghiệm và khả năng chịu tải; các thay đổi được kiểm chứng bằng kiểm thử và benchmark.

> **Lời trình bày:** “Kính thưa Hội đồng, hôm nay em xin trình bày những thay đổi chính của hệ thống GPS Attendance trong giai đoạn vừa qua. Báo cáo tập trung vào việc hệ thống đã được bổ sung và cải thiện những gì, các thay đổi đó giải quyết vấn đề nào, và kết quả được kiểm chứng ra sao. Em sẽ ưu tiên ý nghĩa đối với người dùng và vận hành; số liệu chỉ dùng để minh họa cho hiệu quả.”

---

## Slide 2 — Kết quả đánh giá nổi bật

### Trọng tâm của đợt cải tiến
- **Hoàn thiện nghiệp vụ:** bổ sung luồng BLE, quản lý lớp học phần, thiết bị và thông báo điểm danh.
- **Tăng an toàn:** siết xác thực, phân quyền theo phạm vi và toàn vẹn dữ liệu.
- **Kiểm chứng vận hành:** profile mạng có shaping đạt ổn định qua 3 lượt; lượt full baseline vẫn **INCOMPLETE** do độ trễ nội bộ thiếu ổn định và phát sinh 503 ở soak.

> **Lời trình bày:** “Có thể tóm tắt đợt cải tiến thành ba hướng: hoàn thiện nghiệp vụ, tăng an toàn và nâng khả năng vận hành. Kết quả benchmark hiện có cả phần tích cực lẫn điểm chưa đạt: profile mạng ổn định qua ba lượt, nhưng lượt full chưa qua cổng do độ trễ nội bộ biến động và một lần soak có 503. Em sẽ trình bày rõ cả kết quả lẫn giới hạn, không coi đây là xác nhận SLA.”

---

## Slide 3 — Dòng thời gian cải tiến (12/12 → 25/12)

```mermaid
flowchart LR
    A["12/12<br/>Mốc tài liệu & nạp học phần"] --> B["13–14/12<br/>Mở rộng Web & đồng bộ giao diện"]
    B --> C["16/12<br/>Hoàn thiện ứng dụng"]
    C --> D["17–18/12<br/>BLE & Windows Broadcaster"]
    D --> E["20–24/12<br/>CourseScope · Cookie · toàn vẹn dữ liệu"]
    E --> F["25/12<br/>Tách Redis Cache · benchmark riêng · API phòng"]
```

- **13–14/12:** Mở rộng chức năng Web, chuẩn hóa màu sắc giao diện xanh lá/trắng.
- **16/12:** Hoàn thiện ứng dụng và bắt đầu kiểm chứng hiệu năng.
- **17–18/12:** Hoàn thiện luồng BLE và tích hợp `windows-ble-broadcaster` (WinRT).
- **20–24/12:** Phân hoạch vai trò Admin/Giảng viên, HttpOnly Cookie, ràng buộc khóa ngoại, thông báo lỗi tiếng Việt.
- **25/12:** Tách cache Redis, cấu hình benchmark riêng và bổ sung API đổi phòng lớp học phần; full baseline lặp lại cho thấy profile mạng ổn định nhưng internal/soak cần điều tra thêm.

> **Lời trình bày:** “Lộ trình bắt đầu từ việc mở rộng các chức năng Web và Mobile, tiếp đó hoàn thiện luồng BLE và ứng dụng phát beacon trên Windows. Sau đó nhóm tập trung vào bảo mật, phân quyền và tính toàn vẹn dữ liệu. Ở giai đoạn cuối, nhóm tách cache và bổ sung API đổi phòng. Benchmark lặp lại đã kiểm chứng profile mạng, đồng thời chỉ ra các điểm tải nội bộ và soak cần xử lý tiếp.”

---

## Slide 4 — Kiến trúc hệ thống: Trước (12/12) vs. Sau (25/12)

**Trước cải tiến:** Redis dùng chung cho cache và trạng thái điểm danh; khi tải cao, cache cạnh tranh tài nguyên với queue/ghi đĩa. Cấu hình Nginx production cũng chưa tách riêng cho benchmark một nguồn tải.

```mermaid
flowchart TD
    subgraph OLD["Mốc 12/12"]
        O1["Nginx (nginx.conf chung)"] --> O2["Backend API"]
        O2 --> O3["Redis dùng chung<br/>(trạng thái + cache)"]
        O2 --> O4["PostgreSQL"]
    end

    subgraph NEW["Mốc 25/12 (Hiện tại)"]
        N1["Nginx<br/>cấu hình production · cấu hình benchmark"] --> N2["Backend API + CourseScopeGuard"]
        N2 --> N3["Redis chính (noeviction, AOF/RDB)<br/>Queue · Lock · Buffer · App Attest iOS"]
        N2 --> N4["Redis Cache (allkeys-lru, tắt RDB/AOF)<br/>Session · Criteria · Device Trust"]
        N2 --> N5["PostgreSQL (ràng buộc dữ liệu được củng cố)"]
        N6["Windows BLE Broadcaster<br/>(WinRT)"] -.-> N2
    end
```

- **Giảm tranh chấp Redis:** tách hoàn toàn cache đọc thuần khỏi trạng thái bền vững (`noeviction` vs. `allkeys-lru`).
- **Tách cấu hình Edge:** giữ nguyên `nginx.conf` strict cho production; bổ sung `nginx.perf.conf` riêng cho benchmark tập trung từ một địa chỉ nguồn.
- **Bổ sung tầng thiết bị:** `windows-ble-broadcaster` cấp beacon động định kỳ qua API.

> **Lời trình bày:** “Trước đây, Redis vừa lưu trạng thái quan trọng của điểm danh, vừa phục vụ dữ liệu cache có thể tạo lại. Khi tải tăng, hai nhóm dữ liệu này tranh chấp tài nguyên. Nhóm đã tách cache sang một Redis riêng, còn Redis chính tiếp tục giữ queue, lock và dữ liệu cần bảo toàn. Cấu hình benchmark cũng được tách riêng để không làm nới lỏng cấu hình production.”

---

## Slide 5 — Cải tiến CSDL & Tính toàn vẹn dữ liệu

**Khóa ngoại là gì?** Đây là ràng buộc buộc một mã ở bảng này phải trỏ tới bản ghi có thật ở bảng khác. Ví dụ, `attendance_records.session_id` phải trỏ tới một phiên có trong `attendance_sessions`; nhờ đó không thể lưu lượt điểm danh cho một phiên không tồn tại.

**Các quan hệ khóa ngoại trong hệ thống** được tổ chức theo nghiệp vụ:
- **Tài khoản & tổ chức:** tài khoản–người dùng; người dùng–đơn vị; đơn vị cha–đơn vị con; chủ sở hữu tag–người dùng; bảng nối người dùng–tag.
- **Học vụ & lịch học:** học phần–môn học/học kỳ; phân công giảng viên và sinh viên–lớp học phần; lớp học phần–phòng/ca học; tòa nhà–cơ sở.
- **Điểm danh:** phiên–người tạo/lớp/phòng/tòa nhà/ca học; bản ghi, lượt thử và lịch sử điểm danh–phiên/người dùng; lượt thử–người duyệt.
- **Thiết bị & an toàn:** thiết bị, yêu cầu đổi thiết bị, kiểm tra tính toàn vẹn–người dùng/thiết bị/phiên liên quan.
- **Thông báo, tích hợp & truy vết:** trạng thái thông báo–người nhận; webhook–phiên/ứng dụng tích hợp; audit–người thực hiện.

**Phần được bổ sung gần đây:** `tags.owner_id → users.id` và `device_binding_requests.pending_user_id → users.id`, nhằm chặn mã người dùng không tồn tại trong hai quan hệ này.

**Cách xử lý khi bản ghi được tham chiếu bị xóa:** `RESTRICT` chặn xóa nếu còn dữ liệu phụ thuộc; `CASCADE` xóa các bản ghi phụ thuộc; `SET NULL` chỉ gỡ liên kết tùy chọn và giữ bản ghi liên quan. Quy tắc được chọn theo ý nghĩa nghiệp vụ, không áp dụng một kiểu cho mọi quan hệ.

**Rủi ro triển khai:** code và schema phải tương thích. Triển khai migration theo hướng tiến tới, xác nhận đúng database và có backup; không dùng `migrate reset` để hoàn tác trên dữ liệu cần giữ.

> **Ghi chú kỹ thuật (không trình chiếu):** Danh mục dưới đây nhóm toàn bộ quan hệ có khai báo trong `server/attendance/prisma/schema.prisma` theo từng bảng chứa khóa ngoại:
> - **Tài khoản & tổ chức:** `Account.userId → User.id`; `RefreshSession.accountId → Account.id`, `replacedBySessionId → RefreshSession.id`; `Tag.ownerId → User.id`; `UserTag.tagId → Tag.id`, `userId → User.id`; `Unit.parentId → Unit.id`; `User.unitId → Unit.id`.
> - **Cơ sở vật chất & học vụ:** `Building.campusId → Campus.id`; `Room.buildingId → Building.id`; `Course.unitId → Unit.id`, `createdById → User.id`; `CourseSection.courseId → Course.id`, `termId → AcademicTerm.id`, `lecturerId → User.id`, `roomId → Room.id`; `CourseSectionLecturer.courseSectionId → CourseSection.id`, `userId → User.id`; `ClassEnrollment.courseSectionId → CourseSection.id`, `userId → User.id`; `TimetableSlot.courseSectionId → CourseSection.id`, `roomId → Room.id`.
> - **Phiên & kết quả điểm danh:** `AttendanceSession.createdBy → User.id`, `integrationClientId → IntegrationClient.id`, `courseSectionId → CourseSection.id`, `buildingId → Building.id`, `roomId → Room.id`, `timetableSlotId → TimetableSlot.id`; `WebhookDelivery.integrationClientId → IntegrationClient.id`, `sessionId → AttendanceSession.id`; `AttendanceRecord.sessionId → AttendanceSession.id`, `userId/updatedBy → User.id`; `AttendanceAttempt.sessionId → AttendanceSession.id`, `userId/reviewedBy → User.id`; `AttendanceHistoryEvent.sessionId → AttendanceSession.id`, `userId/actorId → User.id`, `attemptId → AttendanceAttempt.id`; `LecturerLocationVerification.sessionId → AttendanceSession.id`, `lecturerId → User.id`.
> - **Thiết bị, thông báo & truy vết:** `RegisteredDevice.userId → User.id`, `trustedExceptionSessionId → AttendanceSession.id`; `DeviceBindingRequest.userId/pendingUserId/reviewerUserId → User.id`; `DeviceIntegrityCheck.userId → User.id`, `registeredDeviceId → RegisteredDevice.id`, `sessionId → AttendanceSession.id`; `PushToken.userId → User.id`; `Notification.sessionId → AttendanceSession.id`, `createdBy → User.id`; `UserNotificationState.notificationId → Notification.id`, `userId → User.id`; `AuditLog.actorUserId → User.id`.
> Migration bổ sung hai quan hệ còn thiếu: `tags.owner_id → users.id` (không xóa owner khi tag còn tồn tại) và `device_binding_requests.pending_user_id → users.id` (nếu user bị xóa thì đặt liên kết tùy chọn thành `NULL`).

> **Lời trình bày:** “Khóa ngoại giống như một kiểm tra tham chiếu ngay tại cơ sở dữ liệu: mã phiên điểm danh phải là phiên có thật, mã sinh viên phải là người dùng có thật. Trong hệ thống, các ràng buộc này nối những nhóm dữ liệu chính: tài khoản với người dùng, lớp học phần với môn học, học kỳ, giảng viên và phòng; rồi phiên điểm danh với người tạo, lớp và các bản ghi điểm danh, lịch sử, thiết bị. Khi xóa dữ liệu, hệ thống xử lý theo từng nghiệp vụ: có quan hệ thì chặn xóa, có quan hệ thì xóa dữ liệu con, hoặc chỉ bỏ liên kết tùy chọn. Đợt này bổ sung hai liên kết còn thiếu: chủ sở hữu tag phải là người dùng có thật; người dùng đang được tham chiếu trong yêu cầu đổi thiết bị nếu bị xóa thì liên kết được đặt rỗng thay vì để lại mã mồ côi.”

---

## Slide 6 — Chuẩn hóa quy ước thiết kế & Shared Contract

**Trước cải tiến:** quy tắc theme, typography và một số hợp đồng lỗi/kiểu dữ liệu chưa được gom thành nguồn dùng chung.

- **Giao diện:** thống nhất màu sắc, trạng thái và hệ chữ.
- **Hợp đồng API:** chia sẻ mã lỗi và kiểu dữ liệu giữa backend, Web và Mobile.
- **Tác động:** giảm khả năng mỗi client diễn giải cùng một lỗi hoặc dữ liệu theo cách khác nhau.

> **Ghi chú kỹ thuật (không trình chiếu):** Quy ước trong `docs/conventions/ui-theme.md` và `typography.md`; mã lỗi trong `packages/shared/src/error_codes/`; kiểu yêu cầu thiết bị trong `packages/shared/src/types/device-binding-request.types.ts`.

> **Lời trình bày:** “Trước đây, quy tắc giao diện và một số hợp đồng dữ liệu chưa được tập trung. Nhóm đã chuẩn hóa theme, typography và chia sẻ mã lỗi cùng kiểu dữ liệu giữa backend, Web và Mobile. Thay đổi này không trực tiếp tạo thêm nghiệp vụ, nhưng giúp các thành phần hiểu thống nhất khi tiếp tục mở rộng.”

---

## Slide 7 — Bảo mật xác thực & Phân quyền `CourseScope`

**Trước cải tiến:** chưa có guard dùng chung để giới hạn thao tác của giảng viên theo lớp học phần được phân công; refresh token Web cần được bảo vệ khỏi truy cập trực tiếp từ JavaScript.

- **Xác thực Web:** refresh token chuyển vào HttpOnly cookie, kết hợp CSRF token.
- **Phân quyền:** CourseScope kiểm tra giảng viên có được gán vào lớp/phiên/bản ghi hay không.
- **Tài khoản:** bổ sung luồng đổi mật khẩu bắt buộc và quên mật khẩu.

```mermaid
flowchart LR
    A["Yêu cầu của giảng viên"] --> B["JWT xác thực user/role"]
    B --> C["CourseScopeGuard lấy section/session/record"]
    C --> D["ScopeService kiểm tra phân công"]
    D --> E{"Được giao phụ trách?"}
    E -->|Có| F["Cho phép trong phạm vi"]
    E -->|Không| G["Từ chối truy cập"]
    B --> H["Admin"]
    H --> I["Cho phép theo quyền Admin"]
```

**Rủi ro & giảm thiểu:** thay đổi cookie/CSRF có thể khiến phiên cũ cần đăng nhập lại hoặc lỗi nếu backend và dashboard lệch phiên bản. Triển khai hai thành phần theo cặp, smoke test login/refresh/logout trên staging và giữ image cũ để rollback đồng bộ; cần xác nhận hành vi với phiên cũ trước khi phát hành rộng.

> **Ghi chú kỹ thuật (không trình chiếu):** `admin-auth-cookie.ts`, `csrf-token.service.ts`, `course-scope.guard.ts` và `scope.service.ts`; luồng đổi/quên mật khẩu được triển khai trên Web và Mobile.

> **Lời trình bày:** “Trước đây, quyền giảng viên chưa được áp dụng qua một guard chung theo lớp học phần. CourseScope hiện kiểm tra phân công ở backend trước khi cho phép thao tác; Admin vẫn đi theo quyền quản trị. Song song, Web bảo vệ refresh token bằng HttpOnly cookie và CSRF. Khi triển khai cần kiểm tra login, refresh và logout trên cùng phiên bản backend-dashboard để tránh lỗi tương thích.”

---

## Slide 8 — Quản trị thiết bị tin cậy (`Device Binding & Delegation`)

**Trước cải tiến:** khi sinh viên đổi hoặc mất máy, chưa có luồng yêu cầu/thẩm định thống nhất theo lớp học phần.

```mermaid
flowchart LR
    A["Sinh viên gửi yêu cầu đổi thiết bị"] --> B["PENDING + audit log"]
    B --> C["Admin / giảng viên được ủy quyền xem xét"]
    C --> D{"Quyết định"}
    D -->|Duyệt| E["Thiết bị cũ ngừng hoạt động"]
    E --> F["Thiết bị mới được TRUSTED"]
    F --> G["Cập nhật cache + audit log"]
    D -->|Từ chối| H["Lưu lý do + audit log"]
    I["Ngoại lệ theo phiên đang mở"] --> J["Có lý do, giới hạn lượt dùng, ghi audit"]
```

**Rủi ro & giảm thiểu:** chính sách một thiết bị hoạt động có thể chặn sinh viên dùng máy mới khi máy cũ hỏng. Hướng khôi phục là gửi yêu cầu để Admin/giảng viên được ủy quyền duyệt; với tình huống khẩn cấp có ngoại lệ gắn với phiên đang mở, có lý do, giới hạn sử dụng và audit. Đây là luồng xử lý nghiệp vụ, không nên sửa trực tiếp dữ liệu thiết bị trong DB.

> **Ghi chú kỹ thuật (không trình chiếu):** Yêu cầu đổi máy đi qua `DeviceBindingRequestService`; duyệt/từ chối cập nhật trạng thái và audit trong transaction; ngoại lệ theo phiên được kiểm tra trong `DeviceTrustService`.

> **Lời trình bày:** “Trước đây, đổi thiết bị thiếu một quy trình thống nhất. Hiện sinh viên gửi yêu cầu, người có thẩm quyền kiểm tra theo lớp học phần rồi duyệt hoặc từ chối; quyết định đều được ghi audit. Nếu máy hỏng ngay trước giờ học, có ngoại lệ theo phiên với lý do và giới hạn sử dụng, thay vì bỏ qua kiểm soát trên toàn hệ thống.”

---

## Slide 9 — Hệ sinh thái BLE hoàn chỉnh & Windows Broadcaster

**Trước cải tiến:** chưa có ứng dụng Windows dùng máy tính tại lớp để phát beacon BLE do hệ thống quản lý.

- Windows Broadcaster lấy token beacon từ Backend và phát qua Bluetooth.
- Web cấu hình phiên; Mobile nhận tín hiệu để hỗ trợ xác định phòng/tầng.
- Tái sử dụng máy tính có adapter BLE phù hợp, không cần một beacon chuyên dụng cho mỗi lớp.

```mermaid
flowchart LR
    A["Web tạo phiên BLE"] --> B["Backend cấp beacon token"]
    B --> C["Windows Broadcaster"]
    C --> D["BLE advertisement tại lớp"]
    D --> E["Mobile nhận beacon"]
    E --> F["Backend xác thực check-in"]
```

> **Minh chứng cần chụp trước khi bảo vệ:** ảnh ứng dụng Broadcaster đang phát và điện thoại nhận beacon; repo hiện chưa có ảnh màn hình này.

> **Ghi chú kỹ thuật (không trình chiếu):** Windows app dùng WinRT; `attendance-api-client.cs` lấy token từ API, `agent-settings-store.cs` lưu cấu hình và `agent-log.cs` ghi chẩn đoán.

> **Lời trình bày:** “Trước đây chưa có ứng dụng Windows do hệ thống quản lý để phát beacon tại lớp. Windows Broadcaster hiện lấy token từ Backend rồi phát BLE; Mobile nhận tín hiệu để hỗ trợ xác định môi trường điểm danh. Trên hình là luồng từ lúc tạo phiên đến check-in. Khi demo, em sẽ mở phiên BLE, cho Broadcaster phát và dùng điện thoại kiểm tra nhận beacon.”

---

## Slide 10 — Cải tiến Backend API & Quản lý học vụ (24–25/12)

**Trước cải tiến:** lỗi API khó hiểu với người dùng; muốn đổi phòng lớp học phần chưa có thao tác quản trị qua API.

- Chuẩn hóa thông báo lỗi thân thiện trên Web/Mobile.
- Bổ sung cảnh báo vắng học và đồng bộ metadata học vụ qua luồng nhập/truy vấn.
- Admin đổi phòng trực tiếp; hệ thống kiểm tra phòng hợp lệ và ghi audit.

> **Ghi chú kỹ thuật (không trình chiếu):** API đổi phòng `PATCH /v0/attendance-sessions/sections/:sectionId/room`; metadata gồm `academicYear`, `studyMode`, `cohort`; cảnh báo vắng do `absence-alert.service.ts` xử lý.

> **Lời trình bày:** “Ở Backend, nhóm xử lý hai điểm gây vướng trong vận hành: thông báo lỗi khó hiểu và chưa có API quản trị để đổi phòng lớp học phần. Thông báo nay nêu hướng xử lý cho người dùng; API đổi phòng kiểm tra quyền, trạng thái phòng và lưu vết audit. Dữ liệu học vụ cũng được đưa xuyên suốt qua nhập liệu và truy vấn.”

---

## Slide 11 — Cải tiến Web Admin: Phân quyền, Thống kê & Bản đồ

**Trước cải tiến:** dashboard thiên về quản trị chung; giảng viên thiếu điểm vào riêng để xem lớp được giao và theo dõi vắng học.

- **Dành cho giảng viên:** xem lớp học phần, thống kê vắng và chi tiết sinh viên.
- **Dành cho Admin:** thống kê trong phiên, xuất Excel và hiệu chuẩn tọa độ tòa nhà.
- **Vận hành Web:** sửa xung đột route API với các đường dẫn SPA `/units` và `/tags`.

> **Minh chứng trực quan:** demo trực tiếp theo luồng *Lớp của tôi → Thống kê vắng → Chi tiết phiên*. Chưa có ảnh chụp `MyCoursesPage` và `SessionStatisticsTab` trong repo; cần chụp từ bản chạy hiện tại để thay cho ảnh minh họa chung.

> **Ghi chú kỹ thuật (không trình chiếu):** `MyCoursesPage`, `OrganizerAbsenceStatisticsPage`, `SessionStatisticsTab`, `StudentAbsenceDetailsDialog`, `BuildingCalibrationModal`; proxy được cập nhật ở `vite.config.ts` và `client/admin-dashboard/nginx.conf`.

> **Lời trình bày:** “Trước đây, giảng viên chưa có điểm vào riêng để xem lớp được giao và tình hình vắng. Web Admin hiện phân tách rõ luồng giảng viên và Admin: giảng viên theo dõi lớp, vắng học; Admin xem thống kê trong phiên, xuất dữ liệu và hiệu chuẩn tọa độ. Em sẽ demo theo đường đi từ lớp của tôi đến chi tiết phiên.”

---

## Slide 12 — Cải tiến Web Admin: Lập lịch linh hoạt & UX quản trị

**Trước cải tiến:** tạo phiên phải nhập thời gian thủ công; việc gán phòng và thông tin học vụ nằm rải rác ở các thao tác quản lý.

- Chọn khung tiết gợi ý hoặc ca/sự kiện đã lưu; vẫn chỉnh giờ tùy nhu cầu.
- Admin xem và đổi phòng ngay trên lớp học phần.
- Cải thiện mở chi tiết phiên, cập nhật hồ sơ và mẫu nhập danh sách.

![Form tạo phiên điểm danh hiện có](./presentation/public/screens/create-session.jpg)

> **Lưu ý hình ảnh:** ảnh hiện có minh họa form tạo phiên, nhưng chưa thể hiện picker ca học mới. Cần thay bằng ảnh chụp bản hiện tại trước khi bảo vệ; không dùng ảnh này làm bằng chứng Before/After.

> **Ghi chú kỹ thuật (không trình chiếu):** `ClassPeriodPresetPicker`, `class-periods.ts`, `CreateSessionModal`, `SessionCreatePage`, `CourseSectionsPage`, `SessionTable` và template Excel học vụ.

> **Lời trình bày:** “Trước đây, thời gian phiên phải nhập thủ công và phòng học được quản lý ở thao tác riêng. Nay người dùng có thể chọn khung tiết gợi ý nhưng vẫn chỉnh giờ cho buổi học hoặc sự kiện; Admin cũng đổi phòng ngay trong lớp học phần. Ảnh đang có chỉ minh họa form tạo phiên, em sẽ thay bằng ảnh chụp picker mới trước buổi bảo vệ.”

---

## Slide 13 — Cải tiến Mobile App: Giao diện, Đăng nhập & Hiệu ứng

**Trước cải tiến:** trải nghiệm đăng nhập và một số thành phần giao diện chưa nhất quán; thông báo có thể mất khi chuyển màn hình.

- Đồng bộ nhận diện và trạng thái giao diện.
- Đăng nhập thuận tiện hơn; chỉ ghi nhớ tài khoản, không lưu mật khẩu.
- Toast được giữ qua chuyển màn hình; badge thông báo cập nhật theo trạng thái đọc.

![Giao diện đăng nhập Mobile](./presentation/public/screens/mobile1.jpg)

> **Ghi chú kỹ thuật (không trình chiếu):** `login.tsx`, `app-toast.tsx`, `token-storage.ts`, `animated-effects.tsx`, `notification-badge-context.tsx` và các component theme.

> **Lời trình bày:** “Trước đây, giao diện và trạng thái đăng nhập chưa liền mạch giữa các màn hình. Nhóm đã đồng bộ nhận diện, cải thiện thao tác đăng nhập và giữ thông báo khi điều hướng. Tùy chọn ghi nhớ chỉ lưu tài khoản, không lưu mật khẩu. Ảnh minh họa là màn hình đăng nhập; các màn hình thông báo và BLE cần ảnh chụp riêng.”

---

## Slide 14 — Cải tiến Mobile App: Nghiệp vụ học kỳ, Lịch & Thông báo

**Trước cải tiến:** người học chưa có hộp thư trong ứng dụng để tập trung xem phiên mới và lời nhắc mở phiên.

- Hộp thư thông báo có lọc, tìm kiếm và mở nhanh chi tiết phiên.
- Hiển thị phiên mới được phân công và phiên sắp mở/đã mở; lịch và học kỳ được trình bày linh hoạt hơn.
- Thông báo tổng hợp từ API trong ứng dụng, **chưa phải push notification** khi app đóng.

> **Minh chứng cần chụp trước khi bảo vệ:** màn hình `THÔNG BÁO` với ví dụ “Phiên điểm danh mới” và “Phiên đã mở”; repo hiện chưa có ảnh chụp màn hình này.

> **Ghi chú kỹ thuật (không trình chiếu):** `notifications.tsx`, `search.tsx`, `change-password.tsx`, `oauthredirect.tsx`, `semester.ts`; trạng thái đã đọc lưu theo user bằng `AsyncStorage`.

> **Lời trình bày:** “Trước đây, người học chưa có hộp thư tập trung cho các thông tin về phiên điểm danh. Màn hình mới giúp biết mình vừa được phân vào phiên nào và khi nào phiên có thể check-in; người dùng cũng có thể lọc, tìm kiếm và mở chi tiết. Đây là thông báo đồng bộ khi ứng dụng tải dữ liệu, chưa phải push notification khi app đóng. Em sẽ trình chiếu ảnh màn hình thông báo sau khi chụp từ bản chạy hiện tại.”

---

## Slide 15 — Tối ưu chịu tải cốt lõi: Tách `RedisCacheService`

### Nguyên tắc phân tách (không split-brain)
| Nhóm key | Nơi lưu | Chính sách | Lý do |
|---|---|---|---|
| **Cache đọc có thể tái tạo** | **`redis-cache`** (container riêng) | `allkeys-lru`, **tắt AOF & RDB** | Giảm tranh chấp ghi đĩa; dữ liệu có thể nạp lại từ PostgreSQL |
| **Trạng thái cần bảo toàn** | **`redis` chính** | `noeviction`, **bật AOF + RDB** | Giữ an toàn queue, lock, buffer điểm danh và App Attest |

### Phạm vi triển khai hoàn chỉnh (24–25/12)
- Tích hợp cache riêng vào các luồng phiên điểm danh, check-in và quản lý thiết bị.
- Cập nhật stack benchmark và bước chuẩn bị dữ liệu để kiểm tra tải với cấu hình cache mới.

**Rủi ro & giảm thiểu:** Redis cache restart có thể làm tăng cache miss và tải đọc PostgreSQL; không nên làm mất trạng thái điểm danh vì cache chỉ chứa dữ liệu có thể dựng lại. Queue, lock và buffer vẫn ở Redis chính. Trước rollout cần kiểm tra tính mới/invalidation của cache; khi cần rollback, có thể gỡ cấu hình `REDIS_CACHE_HOST` để provider dùng Redis chính như trước. Không xóa volume Redis chính.

> **Ghi chú kỹ thuật (không trình chiếu):** `redis-cache.service.ts` và unit test; tích hợp trong `attendance-sessions.service.ts`, `attendance-check-in.service.ts`, `device-trust.service.ts`, `device-binding.service.ts`, `device-binding-request.service.ts`. Benchmark dùng `docker-compose.perf.yml`, `prepare-load.ts` và `run-perf-baseline.mjs`.

> **Lời trình bày:** “Đây là thay đổi nền tảng cho phần tối ưu hiệu năng. Cache có thể tạo lại được chuyển sang Redis riêng; còn queue, lock và buffer điểm danh tiếp tục nằm ở Redis chính. Nếu cache restart, hệ thống phải nạp lại cache và có thể tăng truy vấn đọc, nhưng trạng thái điểm danh không nằm trong cache này. Khi rollback, cấu hình có thể quay về dùng Redis chính; tuyệt đối không xóa dữ liệu Redis chính.”

---

## Slide 16 — Chẩn đoán và khắc phục nút thắt khi benchmark

### Vấn đề được phát hiện
- Cấu hình giới hạn kết nối của Nginx production không phù hợp với benchmark tập trung từ một IP.
- API bị backpressure khi hàng đợi tăng cao.
- Redis vừa giữ trạng thái bền vững vừa phục vụ cache, gây tranh chấp tài nguyên khi ghi đĩa.

### Thay đổi được áp dụng
- Tạo cấu hình Nginx riêng cho benchmark, không nới lỏng cấu hình production.
- Tách cache đọc thuần sang `redis-cache`; Redis chính tiếp tục giữ queue, lock và dữ liệu cần bền vững.
- Cập nhật stack và script chuẩn bị tải để sử dụng đúng cache mới.
- Full baseline mới không gặp lỗi hạ tầng nhưng vẫn ghi nhận 503 backpressure ở soak-r02; đây là điểm còn phải truy nguyên, chưa được xem là đã khắc phục hoàn toàn.

> **Lời trình bày:** “Trong các lần đo, nhóm không chỉ tăng giới hạn để làm biến mất lỗi. Đã có thay đổi tách cấu hình benchmark và vai trò Redis; lượt full mới không có lỗi hạ tầng, nhưng soak lần hai vẫn phát sinh 503 do backpressure. Vì vậy, phần tối ưu chưa thể tuyên bố hoàn tất cho mọi profile và cần tiếp tục đối chiếu metric API, hàng đợi và Worker.”

---

## Slide 17 — Benchmark: môi trường và cấu hình đo

| Thành phần | Cấu hình của full baseline |
|---|---|
| Host | Docker Desktop/WSL2; 12 CPU, khoảng 3,82 GiB RAM khả dụng |
| Backend | 3 API + 1 Worker; mỗi container giới hạn 2 CPU / 2 GiB |
| Data stores | PostgreSQL 16 + `pg_stat_statements`; Redis chính 1 CPU / 512 MiB; Redis cache 1 CPU / 384 MiB |
| Đo tải | Grafana k6 2.3.0; pool tối đa mỗi Prisma client: API 15, Worker 15, tool 1 |
| Run | `20261225T072112133Z-8864`; full scope, 3 lần/profile dự kiến; kết quả `INCOMPLETE` |

- **Profile:** warmup 40 req/s × 20s; internal 150 req/s × 60s; network-rtt100 100 req/s × 60s; soak 100 req/s × 30 phút.
- **Mạng:** shaping 50 ms delay + 10 ms jitter + 0% loss mỗi chiều chỉ áp dụng cho `network-rtt100`; các lượt soak trong run này không bật shaping.
- **Fixture:** soak dùng 180.100 tài khoản; mỗi repetition tạo phiên/fixture mới. Đây là quy mô dữ liệu, không phải số người dùng đồng thời.
- Giới hạn RAM container là quota; tổng quota cao hơn RAM Docker khả dụng, không phải tài nguyên vật lý được đảm bảo.

> **Lời trình bày:** “Full baseline chạy trên Docker Desktop/WSL2 với ba API, một Worker, PostgreSQL 16 và k6 2.3.0. Các profile được tách riêng: chỉ network-rtt100 áp dụng delay và jitter; soak 30 phút không bật shaping. Fixture soak có 180.100 tài khoản nhưng không có nghĩa là 180.100 người dùng đồng thời. Đây là cấu hình kiểm thử local, không phải môi trường production.”

---

## Slide 18 — Kết quả full baseline: profile nào đạt, profile nào còn lỗi?

| Profile | Tải và số lượt | HTTP P95 (ms) | Kết quả |
|---|---|---|---|
| `warmup` | 40 req/s × 20s, 1 lượt | 8,32 | PASS |
| `internal` | 150 req/s × 60s, 3 lượt | 231,55 / 15,07 / 7,94 | Từng lượt PASS; **độ ổn định FAIL** (spread 223,61 ms) |
| `network-rtt100` | 100 req/s × 60s, 3 lượt; có shaping | 118,35 / 118,03 / 118,17 | 0 lỗi; **ổn định PASS** (spread 0,32 ms) |
| `soak` | 100 req/s × 30 phút; mới chạy 2/3 lượt | 7,92 / 26,68 | Lượt 1 PASS; lượt 2 **FAIL** |

**Chi tiết soak-r02:** 179.923 request gửi, 179.036 hoàn tất; 887 lỗi HTTP 503 do backpressure và 78 iteration bị drop. Không ghi nhận lỗi hạ tầng/502/timeout. Sau flush, các request được chấp nhận đã đối soát với history/audit; không có duplicate hoặc queue backlog.

> **Kết luận đúng phạm vi:** full baseline `INCOMPLETE`; gate độ ổn định internal **FAIL**, soak mới hoàn thành 2/3 lượt và có một lượt lỗi. Profile mạng có shaping ổn định, nhưng điều đó không xóa bỏ lỗi soak.

> **Ghi chú đối chiếu (không trình chiếu):** run `20261225T072112133Z-8864`; P95 ổn định đạt khi drift tương đối ≤20% hoặc spread tuyệt đối ≤5 ms. Kết quả 7,71 ms ở run cũ là một lần đo exploratory, không đại diện cho độ lặp lại của full profile.

> **Lời trình bày:** “Kết quả lặp cho thấy bức tranh không đồng nhất. Profile mạng có shaping ổn định qua ba lượt và không có lỗi. Ngược lại, profile internal biến động P95 rất lớn; soak lần hai có 887 lỗi 503 và 78 iteration bị drop, nên run tổng thể chưa đạt và mới hoàn thành hai trong ba lượt soak. Các request được chấp nhận vẫn đối soát được với history và audit, nhưng điều đó không làm cho kết quả tải trở thành PASS. Vì vậy, em chỉ kết luận profile mạng đã ổn định; tải internal và soak cần điều tra tiếp.”

---

## Slide 19 — Giới hạn hiện tại & Minh bạch phạm vi kiểm chứng

### Đã kiểm chứng
- Kiểm thử bảo mật backend: **79/79 tests đạt trong 11 suites**.
- Cấu hình Docker/Nginx, script benchmark và kiểm tra kiểu backend được xác nhận hợp lệ.
- Profile `network-rtt100` đạt ổn định qua 3 repetitions, không có lỗi HTTP.
- Ở soak-r02, các request được chấp nhận đã đối soát history/audit; không có duplicate hoặc backlog.

### Chưa có số liệu — không suy diễn
- Chưa đo thời gian thao tác giảng viên trước/sau khi tạo phiên, xem thống kê vắng hoặc gán phòng.
- Chưa có số đếm lỗ hổng bảo mật trước/sau hoặc báo cáo pentest độc lập.
- `79/79` là kết quả unit test bảo mật backend, **không phải** % coverage toàn hệ thống và không thay thế E2E.

### Cần kiểm chứng tiếp
- Full baseline `20261225T072112133Z-8864` ở trạng thái **INCOMPLETE**: internal không đạt cổng ổn định; soak-r02 có 887 lỗi 503, soak mới chạy 2/3 repetitions. `readyForPhase1=false`.
- Cần truy nguyên độ trễ internal-r01 và backpressure ở soak-r02, sau đó chạy đủ repetitions để đánh giá lại.
- Cần rebuild stack dev để kiểm tra các thay đổi mới nhất trên môi trường đang chạy.
- Cần kiểm thử App Attest trên iOS thật và BLE trong môi trường lớp học.
- Cần chụp màn hình các trang My Courses, thống kê vắng, picker ca học, thông báo và BLE từ bản chạy hiện tại.

> **Lời trình bày:** “Các kiểm thử unit bảo mật backend đều đạt, nhưng đây không phải phần trăm bao phủ toàn hệ thống và cũng không thay thế E2E. Full baseline vẫn incomplete: profile internal thiếu ổn định, soak lần hai có 503 và chưa đủ ba repetitions. Nhóm cần truy nguyên các điểm này trước khi kết luận hiệu năng. Đồng thời, chúng em chưa đo thời gian thao tác hay số lỗi tính năng trước/sau nên không đưa ra các con số đó.”

---

## Slide 20 — Tổng kết & Lộ trình tiếp theo

### 3 trụ cột giá trị cải tiến (12/12 → 25/12/2026)
1. **Nghiệp vụ & trải nghiệm:** bổ sung Windows BLE Broadcaster, phân tách trải nghiệm Admin/Giảng viên, thống kê vắng, lịch linh hoạt, gán phòng và thông báo điểm danh.
2. **Bảo mật & toàn vẹn:** chuyển xác thực Web sang HttpOnly Cookie + CSRF, cô lập quyền theo lớp học phần, quản lý thiết bị tin cậy và củng cố ràng buộc dữ liệu.
3. **Vận hành & hiệu năng:** tách cache khỏi Redis trạng thái, cô lập cấu hình benchmark và xử lý các nút thắt khi tải cao.

### Việc cần hoàn tất trước khi triển khai rộng
1. Rebuild stack dev và kiểm tra các API, proxy sau thay đổi.
2. Điều tra P95 bất thường ở internal-r01 và 503 backpressure ở soak-r02; chạy đủ ba repetitions soak và xác nhận lại integrity/performance gates.
3. Chụp ảnh các trang mới từ bản chạy hiện tại; không dùng screenshot cũ để khẳng định Before/After.
4. Kiểm thử với thiết bị Android/iOS thật và Windows BLE Broadcaster trong lớp học; đo thời gian thao tác nếu muốn báo cáo mức cải thiện UX.

> **Lời trình bày:** “Tóm lại, đợt cải tiến bổ sung nghiệp vụ, làm rõ quyền hạn và tăng an toàn dữ liệu. Benchmark mới xác nhận được độ ổn định của profile mạng, đồng thời phát hiện vấn đề còn lại ở tải nội bộ và soak. Trước khi triển khai rộng, nhóm cần khắc phục và chạy đủ lượt xác nhận, sau đó kiểm tra trên thiết bị thực tế. Em xin kết thúc phần trình bày và sẵn sàng trả lời câu hỏi của Hội đồng.”
