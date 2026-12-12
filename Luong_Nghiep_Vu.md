# BÁO CÁO CHI TIẾT CÁC LUỒNG NGHIỆP VỤ

## Hệ thống điểm danh thông minh định vị GPS và chống gian lận đa tầng

> **Phạm vi:** Tài liệu mô tả các luồng nghiệp vụ chính theo cấu trúc Backend, Prisma schema, Redis và API hiện có trong repository. Các sơ đồ tập trung vào cách hệ thống xử lý; không hàm ý mọi tính năng đã được nghiệm thu production trên thiết bị hoặc hạ tầng thật.

---

## 1. Mục đích và phạm vi

Hệ thống quản lý điểm danh theo vòng đời của một buổi học:

1. Chuẩn bị danh mục tổ chức, địa điểm, học phần, lớp học phần, lịch học và danh sách người học.
2. Tạo phiên điểm danh gắn với lớp, ca học, địa điểm và thời gian.
3. Cho phép người tham gia gửi yêu cầu điểm danh từ ứng dụng.
4. Đánh giá yêu cầu bằng GPS và các tín hiệu hỗ trợ như trạng thái thiết bị, BLE, QR và device attestation.
5. Ghi nhận kết quả ban đầu, đưa trường hợp chưa đủ căn cứ vào hàng chờ xem xét.
6. Cho phép người tổ chức xử lý ngoại lệ, đóng phiên và lưu kết quả cuối.
7. Hỗ trợ đồng bộ với hệ thống ngoài và cung cấp dữ liệu để tra cứu, báo cáo, kiểm toán.

Tài liệu phân biệt các thành phần dữ liệu thường bị nhầm lẫn:

- **AttendanceRecord:** trạng thái điểm danh tổng hợp của một người trong một phiên.
- **AttendanceAttempt:** một lần gửi yêu cầu điểm danh, bao gồm kết quả, lý do và bằng chứng.
- **AttendanceHistoryEvent:** sự kiện lịch sử về việc phân công, thử điểm danh, duyệt hoặc cập nhật trạng thái.
- **AuditLog:** dấu vết hành động quản trị hoặc thay đổi dữ liệu có tác động nghiệp vụ.

---

## 2. Vai trò và trách nhiệm

| Vai trò | Trách nhiệm nghiệp vụ chính |
|---|---|
| `admin` | Quản lý địa điểm, học phần, lớp học phần, danh sách ghi danh, tài khoản, thiết bị và cấu hình quản trị. Có thể xem/quản lý phiên theo quyền hệ thống. |
| `organizer` | Quản lý các lớp được phân công; tạo phiên, theo dõi điểm danh, phát QR/BLE, xử lý `REVIEW`, đóng phiên và cập nhật trạng thái khi cần. |
| `participant` | Đăng nhập, xem phiên được phân công, gửi yêu cầu điểm danh, gửi giải trình khi cần và tra cứu lịch sử cá nhân. |
| Integration Client | Hệ thống bên ngoài được cấp API key; đồng bộ dữ liệu đơn vị/người dùng, tạo hoặc truy vấn phiên và đọc kết quả. |
| Background Worker / Scheduler | Xử lý hàng đợi attempt, chốt attendance buffer, đối soát phiên quá hạn và xử lý tác vụ tích hợp nền. Đây là thành phần kỹ thuật, không phải người dùng nghiệp vụ. |

Quyền được xác thực và kiểm tra ở Backend. Việc ẩn hoặc hiện nút trên Dashboard/Mobile không thay thế kiểm tra quyền API. Danh tính `userId` trong JWT là `User.id`; không được dùng nhầm `Account.id` cho các quan hệ nghiệp vụ.

---

## 3. Mô hình dữ liệu phục vụ nghiệp vụ

### 3.1. Dữ liệu định danh và tổ chức

- `User` lưu hồ sơ và role nghiệp vụ.
- `Account` lưu thông tin đăng nhập, trạng thái tài khoản và liên kết với `User`.
- `RefreshSession` lưu hash token, JTI, family, thời hạn và trạng thái thu hồi của refresh token.
- `Unit` tổ chức người dùng theo cây đơn vị.
- `RegisteredDevice` gắn `deviceId` với người dùng, trạng thái tin cậy và thông tin thiết bị.

### 3.2. Dữ liệu học vụ và địa điểm

- `Course` là danh mục học phần.
- `AcademicTerm` mô tả năm học/học kỳ.
- `CourseSection` nối học phần, kỳ học, giảng viên, phòng và danh sách ghi danh.
- `ClassEnrollment` biểu diễn quan hệ người học–lớp học phần, có trạng thái ghi danh.
- `TimetableSlot` mô tả ngày/thứ, thời gian và phòng của ca học.
- `Campus`, `Building`, `Room` mô hình hóa khuôn viên, tòa nhà và phòng/tầng.
- Tòa nhà trong Location Registry có tọa độ, geofence, ngưỡng độ chính xác GPS, trạng thái hoạt động và cờ xác minh.

### 3.3. Dữ liệu phiên và kết quả điểm danh

- `AttendanceSession` là phiên điểm danh cụ thể, gồm người tạo, thời gian, trạng thái, roster criteria, vị trí/radius, phòng/tòa nhà/lịch và cấu hình BLE.
- `AttendanceRecord` lưu trạng thái tổng hợp; khóa duy nhất `(sessionId, userId)` bảo đảm tối đa một record cho mỗi người trong mỗi phiên.
- `AttendanceAttempt` lưu từng yêu cầu điểm danh, tọa độ, độ chính xác, khoảng cách, device ID, cờ mock, kết quả, lý do và metadata.
- `AttendanceHistoryEvent` lưu các mốc lịch sử như phân công phiên, kết quả GPS, quyết định REVIEW hoặc sửa record.
- `DeviceIntegrityCheck` lưu verdict App Attest/Play Integrity theo người dùng, thiết bị và phiên.
- `WebhookDelivery` lưu thông điệp tích hợp cần gửi cùng trạng thái, số lần thử và thời điểm thử tiếp theo.
- `AuditLog` lưu hành động quản trị và metadata thay đổi.

### 3.4. PostgreSQL và Redis trong từng luồng

| Thành phần | Vai trò nghiệp vụ/kỹ thuật |
|---|---|
| PostgreSQL | Nguồn dữ liệu bền vững; lưu danh mục, phiên, kết quả, attempt, lịch sử, integrity, audit và tích hợp. Foreign key, unique key và transaction bảo vệ tính toàn vẹn. |
| Redis session/cache | Lưu session context, roster warm state, lecturer anchor và device trust cache để giảm đọc lặp khi mở phiên. |
| Redis attempt queue | Giữ attempt tạm thời cho tới khi Worker ghi thành công xuống PostgreSQL và xác nhận item. |
| Redis attendance buffer | Giữ trạng thái điểm danh live theo phiên/người dùng để cập nhật đồng thời và phục vụ snapshot trực tiếp. |
| Redis scheduler/lease | Lập lịch pre-warm/flush, claim tác vụ và hạn chế nhiều tiến trình xử lý cùng một job/shard. |
| Redis rate-limit/challenge | Hỗ trợ giới hạn lần thử, nonce attestation, token blacklist và OTP có thời hạn. |

Redis là lớp xử lý nóng và đệm; không thay thế PostgreSQL làm nguồn dữ liệu cuối.

---

## 4. Tổng quan vòng đời nghiệp vụ

```mermaid
flowchart TD
    A["Admin chuẩn bị dữ liệu học vụ và địa điểm"] --> B["Tạo lớp học phần, lịch và ghi danh"]
    B --> C["Organizer tạo phiên điểm danh"]
    C --> D["Backend kiểm tra phòng, lịch, roster và cấu hình"]
    D --> E["Tạo AttendanceSession + AttendanceRecord ban đầu"]
    E --> F["Khởi tạo Redis buffer và lập lịch pre-warm/flush"]
    F --> G{"Phiên đang mở?"}
    G -->|Chưa| G
    G -->|Đang mở| H["Participant gửi yêu cầu check-in"]
    H --> I["Xác thực, kiểm tra gian lận và đánh giá bằng chứng"]
    I -->|Đạt| J["VALID: cập nhật trạng thái live"]
    I -->|Cần người xem| K["REVIEW: chờ organizer"]
    I -->|Không đạt| L["REJECTED: ghi lý do"]
    K --> M["Organizer duyệt hoặc từ chối"]
    M --> J
    M --> N["Giữ absent / cập nhật kết quả"]
    J --> O["Hết phiên và hết review window"]
    N --> O
    O --> P["Flush buffer, finalize và tạo webhook nếu cần"]
    P --> Q["Tra cứu lịch sử, báo cáo và kiểm toán"]
```

---

## 5. Luồng 1 — Đăng nhập và duy trì phiên xác thực

### 5.1. Đăng nhập bằng tên đăng nhập và mật khẩu

1. Người dùng gửi định danh và mật khẩu tới endpoint đăng nhập phù hợp.
2. Backend tìm Account theo username; có thể phân giải theo mã người dùng hoặc email đã xác minh nếu đủ điều kiện.
3. Backend kiểm tra Account tồn tại, đang active và mật khẩu khớp với password hash.
4. Backend tải hồ sơ User và role.
5. Endpoint participant chỉ chấp nhận role `participant`; endpoint quản trị áp dụng kiểm tra role tương ứng.
6. Backend phát access token và refresh token. JWT mang `User.id` trong `sub`, kèm role và JTI.
7. Refresh token được băm và lưu thành refresh session gắn với family; token thô không được lưu dưới dạng token hash field.
8. Hành động đăng nhập được ghi audit theo cấu hình hiện có.

### 5.2. Đăng nhập Google

1. Client gửi Google ID token.
2. Backend xác minh token với Google và các audience/client ID được cấu hình.
3. Email phải tồn tại và đã được Google xác minh.
4. Backend tìm liên kết Google hiện có; nếu chưa liên kết thì chỉ tiếp tục khi tìm được đúng một User phù hợp và role được endpoint cho phép.
5. Backend liên kết Google identity với Account phù hợp rồi phát token theo cùng cơ chế đăng nhập thông thường.
6. Thiếu cấu hình Google, token không hợp lệ, email không xác minh hoặc account/role không phù hợp sẽ bị từ chối; không tự tạo account tùy tiện từ token Google.

### 5.3. Refresh, logout và phát hiện token reuse

- Refresh token được xác minh chữ ký, issuer/audience, expiry và các claim bắt buộc.
- Khi refresh, phiên cũ và phiên kế tiếp được xử lý trong transaction; token mới được phát hành theo rotation.
- Nếu phát hiện token cũ đã bị dùng lại trong cùng family, family liên quan bị thu hồi/blacklist để hạn chế tác động của token bị đánh cắp.
- Logout thu hồi refresh family và blacklist access/refresh token hoặc JTI trong Redis theo thời hạn còn lại.

### 5.4. Đặt lại mật khẩu bằng email

1. Người dùng gửi email; Backend chuẩn hóa email và áp dụng cooldown.
2. Chỉ gửi mã nếu email khớp duy nhất với User có email xác minh và Account đang active.
3. Mã xác nhận 6 chữ số được tạo ngẫu nhiên; Redis lưu HMAC/hash cùng user/account, thời hạn 300 giây và bộ đếm thử.
4. Email được gửi; nếu gửi lỗi thì challenge/cooldown liên quan được dọn để không tạo trạng thái thành công giả.
5. Khi xác nhận, Backend so sánh mã theo cách constant-time và giới hạn tối đa 5 lần nhập sai.
6. Mã hợp lệ được tiêu thụ một lần; trong transaction, mật khẩu mới được băm, cập nhật và toàn bộ refresh session của Account bị thu hồi.
7. Hành động reset mật khẩu được ghi audit.
8. Response không tiết lộ email có tài khoản hay không, giúp giảm khả năng dò danh sách người dùng.

---

## 6. Luồng 2 — Chuẩn bị danh mục địa điểm

### Tác nhân

Admin.

### Tiền điều kiện

- Campus đã tồn tại hoặc được tạo trước.
- Người thao tác có role `admin`.

### Các bước nghiệp vụ

1. Admin tạo hoặc chọn Campus.
2. Admin tạo Building thuộc Campus với mã, tên, latitude/longitude.
3. Building mới được tạo ở trạng thái chưa xác minh; geofence và ngưỡng GPS chưa được coi là hợp lệ.
4. Admin cập nhật geofence radius, GPS accuracy threshold, lecturer validation radius và trạng thái hoạt động.
5. Khi tọa độ thay đổi, Backend tự hạ cờ `verified` để yêu cầu xác minh lại tọa độ mới.
6. Chỉ cho phép đánh dấu verified khi tối thiểu radius và accuracy threshold đã được khai báo.
7. Admin tạo Room thuộc Building, khai báo mã/tên/tầng và trạng thái.
8. Các thay đổi địa điểm được ghi AuditLog để truy vết người thao tác và giá trị trước/sau.

### Điều kiện chặn quan trọng

- Không tạo phiên từ Building chưa active, chưa verified hoặc thiếu geofence/accuracy threshold.
- Không dùng dữ liệu tọa độ đã thay đổi nhưng chưa xác minh lại.
- Room phải liên kết được với Building trong Location Registry để sử dụng theo luồng học vụ hiện tại.

### Kết quả

Địa điểm đủ điều kiện được sử dụng làm nguồn tọa độ/radius chuẩn cho lớp học phần và phiên điểm danh. Tọa độ do client gửi không được dùng để tự cấu hình geofence của phiên.

---

## 7. Luồng 3 — Nhập học phần, lớp học phần, thời khóa biểu và roster

### 7.1. Nhập danh mục Course/Term/Section

1. Admin gửi danh sách học phần và dữ liệu kỳ/lớp học phần.
2. Backend chuẩn hóa mã học phần (trim/uppercase), loại tên phần ghi chú cuối chuỗi theo quy tắc import và phát hiện mã lặp trong request.
3. Mã kỳ học được kiểm tra theo định dạng/giá trị được hỗ trợ; kỳ trùng hoặc không hợp lệ làm kế hoạch import bị từ chối.
4. Course/term/section được đối chiếu với dữ liệu hiện có để tạo mới, cập nhật hoặc ghi nhận không thay đổi.
5. Quan hệ lớp học phần với kỳ, môn học, giảng viên và phòng được kiểm tra trước khi sử dụng.

### 7.2. Tạo lịch học

1. Admin chọn lớp học phần.
2. Tạo ca học theo thứ trong tuần hoặc ngày cụ thể; xác định phút bắt đầu/kết thúc và phòng nếu có.
3. Backend xác thực ngày/thứ và quan hệ phòng/lớp.
4. Ca học đã được phiên điểm danh tham chiếu không được xóa theo hành vi endpoint hiện có.

### 7.3. Nhập roster lớp học phần

1. Admin gửi mã sinh viên hoặc dữ liệu hồ sơ sinh viên cho một lớp học phần.
2. Backend chuẩn hóa MSSV bằng trim/uppercase, phát hiện mã trùng trong cùng request và tìm User hiện có.
3. Bản ghi có role không phải `participant`, thiếu thông tin cần tạo hồ sơ, xung đột username hoặc vượt sức chứa được phân loại riêng.
4. Với sinh viên mới, Backend tạo User role `participant` cùng Account trong transaction; username mặc định theo dữ liệu import hoặc mã sinh viên. Thông tin profile như họ tên, email, ngày sinh, giới tính và cohort được cập nhật theo trường được gửi.
5. Sinh viên đã tồn tại được tái sử dụng; nếu được gửi theo dạng hồ sơ đầy đủ, luồng import có thể cập nhật profile/credential theo chính sách hiện tại.
6. Quan hệ `ClassEnrollment` được upsert sang trạng thái active trong transaction.
7. Kết quả import trả về các nhóm mã: đã nhập, đã ghi danh, không xác định, trùng, vượt sức chứa, xung đột username, thiếu dữ liệu và role xung đột.

### Ghi chú vận hành

- Import roster là dữ liệu nền cho bước tạo phiên. Phiên từ lớp học phần yêu cầu roster active, trừ trường hợp có participant criteria hợp lệ.
- Hãy kiểm tra báo cáo từng nhóm kết quả sau import; không chỉ nhìn số dòng trong file nguồn.
- Tránh gửi dữ liệu mật khẩu hoặc tài khoản thật trong tài liệu/demo công khai.

---

## 8. Luồng 4 — Tạo phiên điểm danh

### Tác nhân

Organizer hoặc Admin; Integration Client có luồng tạo riêng.

### Tiền điều kiện

- Thời gian đóng phiên sau thời gian mở.
- Với lớp học phần: người tạo được phân công dạy lớp, hoặc là Admin.
- Có roster active hoặc tiêu chí participant hợp lệ.
- Lớp đã có timetable và organizer đã chọn ca học cụ thể.
- Room active, Building active/verified và có GPS configuration cần thiết.
- Nếu bật BLE bắt buộc, tầng phòng phải parse được thành giá trị tầng số nằm trong phạm vi hỗ trợ.

### Các bước xử lý

1. Organizer chọn CourseSection, timetable slot, tiêu đề, thời gian mở/đóng và policy BLE.
2. Backend kiểm tra người tạo có quyền trên lớp học phần.
3. Backend xác thực slot thuộc đúng CourseSection, ngày mở khớp ngày/thứ học theo múi giờ `Asia/Ho_Chi_Minh`.
4. Backend chọn phòng của slot hoặc phòng mặc định của lớp.
5. Backend lấy latitude, longitude, geofence radius, GPS accuracy threshold, Building/Room ID và floor từ Location Registry; không dựa vào tùy chọn tọa độ tùy ý khi tạo phiên học vụ.
6. Backend lấy danh sách user IDs đủ điều kiện từ enrollment và participant criteria.
7. Repository tạo AttendanceSession cùng attendance record trạng thái `absent` cho roster và AuditLog trong transaction.
8. Sau khi tạo dữ liệu bền vững, hệ thống khởi tạo attendance buffer cho các user; dữ liệu roster vào Redis theo batch 500.
9. Scheduler đặt job pre-warm ở thời điểm trước giờ mở tối đa 5 phút (nếu thời gian đó đã qua thì chạy sớm nhất có thể).
10. Scheduler đặt job flush tại `closeAt + review-resolution window`.
11. Backend cache session context và các dữ liệu liên quan để giảm đọc DB ở hot path.

### Kết quả

Phiên được tạo cùng roster attendance ban đầu, lịch nền và session context cache. Trạng thái session được tính theo thời gian hiện tại và trạng thái lưu.

### Các lý do từ chối thường gặp

- Khoảng thời gian không hợp lệ.
- Người tạo không được phân công lớp.
- Lớp không có roster active, timetable hoặc chưa chọn slot.
- Ngày mở không khớp timetable.
- Phòng chưa liên kết Building đã xác minh hoặc Building chưa hiệu chuẩn GPS.
- BLE REQUIRED nhưng không xác định được tầng.

---

## 9. Luồng 5 — Check-in của participant

### 9.1. Dữ liệu đầu vào

Client gửi đến endpoint `POST /v0/attendance/check-in` với Bearer access token và dữ liệu tương ứng, thường gồm:

- `sessionId`.
- GPS latitude/longitude, accuracy, timestamp đo và cờ mock-location nếu client cung cấp.
- Device ID, platform, model.
- Integrity token/nonce hoặc App Attest proof theo nền tảng.
- BLE evidence nếu thiết bị quét được beacon.
- QR token nếu đang dùng QR động.

DTO/route schema kiểm tra hình dạng dữ liệu; Backend vẫn là bên tính verdict, không tin cậy kết luận tự khai từ client.

### 9.2. Cửa kiểm soát trước khi xử lý

1. JWT xác định participant và `User.id`.
2. Device rate limit và role guard xác thực quyền gọi.
3. Backpressure guard đọc trạng thái queue attempt (có cache ngắn). Nếu vượt ngưỡng, trả `503 Service Unavailable` cùng `Retry-After: 5`; request chưa đi vào toàn bộ pipeline.
4. Backend tải session context; phiên phải tồn tại, đang mở và thời điểm hiện tại nằm trong khoảng mở/đóng.
5. Timestamp GPS được kiểm tra độ mới và tính hợp lệ; dữ liệu cũ hoặc lệch thời gian bị từ chối.
6. Backend xác định BLE evidence, đo khoảng cách đến tâm phiên, tạo attempt pending và đọc attendance record hiện tại.
7. Người dùng phải thuộc roster của phiên; nếu không, attempt được hoàn tất với lý do `USER_NOT_IN_SESSION`.
8. Nếu record đã present, yêu cầu bị từ chối là đã điểm danh.

### 9.3. Kiểm tra chống lạm dụng và thiết bị

1. Kiểm tra số lần thử trong cửa sổ rate-limit; vượt giới hạn trả `REJECTED`.
2. Đọc trạng thái trust của RegisteredDevice từ cache hoặc PostgreSQL; roster warmed có thể cho phép đánh giá unverified mà không đọc DB từng request.
3. Kiểm tra thiết bị có bị dùng bởi người khác trong cùng session hay không.
4. Kiểm tra attestation:
   - Android dùng Play Integrity theo cấu hình verifier.
   - iOS xác minh App Attest assertion với public key đã đăng ký và counter.
   - Nonce gắn ngữ cảnh user/session/device phải được tiêu thụ một lần.
   - Counter iOS phải tăng để loại replay assertion cũ.
5. Thiết bị bị block, verdict rooted/emulator theo policy hoặc device duplicate có thể bị từ chối.
6. Kết quả attestation được đính vào attempt để Worker ghi bền vững.

### 9.4. Kiểm tra vị trí và quyết định

1. Backend tính khoảng cách Haversine giữa tọa độ check-in và tâm geofence của phiên.
2. Sai số GPS được dùng để phân vùng:
   - **INSIDE:** `distance + accuracy <= radius`.
   - **OUTSIDE:** `distance - accuracy > radius`.
   - **UNCERTAIN:** các trường hợp còn lại.
3. Mock location bị loại cứng; OUTSIDE bị từ chối theo policy GPS.
4. Nếu accuracy vượt threshold của phiên, kết quả chuyển sang REVIEW hoặc theo rule cụ thể.
5. Với vùng UNCERTAIN, hệ thống có thể dùng vị trí giảng viên đã xác minh gần nhất làm neo hỗ trợ; dữ liệu thiếu hoặc xa được bổ sung reason và có thể REVIEW/REJECT theo độ rủi ro.
6. BLE verifier kiểm tra:
   - Session short ID có khớp phiên không.
   - Rolling HMAC token có hợp lệ trong cửa sổ thời gian hiện hành/gần nhất không.
   - Floor quảng bá có khớp floor của phòng không.
   - RSSI có đạt ngưỡng phiên không.
7. QR động do organizer lấy từ endpoint phiên đang mở. Token được HMAC ký, gắn session ID và có chu kỳ hiệu lực 30 giây. QR chỉ có thể giải quyết một số tình huống REVIEW liên quan BLE/vị trí trong nhà; không biến một trường hợp bị loại cứng thành hợp lệ.
8. Backend kết hợp verdict GPS, integrity, trust, BLE/QR và các lý do để quyết định `VALID`, `REVIEW` hoặc `REJECTED`.

### 9.5. Ghi nhận hot path

- Với `VALID`, Redis Lua cập nhật record trong attendance buffer và claim device theo thao tác nguyên tử.
- Với `REVIEW`, hệ thống giữ kết quả cần xem xét và reasons; không tự đánh dấu `present` cuối cùng trước khi được giải quyết.
- Hai request đồng thời không được phép cùng claim một device hoặc ghi đè trạng thái đã khóa/đã present.
- Attempt được cập nhật result/reasons trong Redis pending và đưa vào shard queue.
- API trả verdict cho client; worker ghi attempt, history, integrity và thiết bị xuống PostgreSQL theo batch.

### Sơ đồ tuần tự

```mermaid
sequenceDiagram
    participant P as Participant App
    participant G as Guards
    participant API as Attendance API
    participant R as Redis
    participant V as GPS/Device/BLE/QR Policy
    participant W as Attempt Worker
    participant DB as PostgreSQL
    P->>G: JWT + check-in payload
    G->>R: kiểm tra rate / queue backlog
    alt queue quá tải
        G-->>P: 503 + Retry-After
    else được tiếp nhận
        G->>API: xác thực user và role
        API->>R: session/cache + attempt pending
        API->>API: session time + roster + record status
        API->>V: xác thực integrity, GPS, BLE/QR
        V-->>API: verdict + reasons
        API->>R: Lua cập nhật live buffer/claim device
        API->>R: hoàn tất attempt, đưa vào shard queue
        API-->>P: VALID / REVIEW / REJECTED
        W->>R: lấy tối đa 250 attempt/shard
        W->>DB: batch ghi attempt/history/device/integrity
        DB-->>W: commit thành công
        W->>R: acknowledge và xóa attempt khỏi queue
    end
```

### Bảng kết quả check-in

| Kết quả | Ý nghĩa | Hành vi tiếp theo |
|---|---|---|
| `VALID` | Bằng chứng đạt các điều kiện được cấu hình | Cập nhật trạng thái live; ghi attempt/history nền; chờ flush cuối |
| `REVIEW` | Có mặt bằng chứng nhưng còn yếu tố chưa thể tự kết luận | Organizer xem lý do và phê duyệt/từ chối |
| `REJECTED` | Vi phạm điều kiện bắt buộc hoặc rủi ro vượt ngưỡng | Không ghi nhận check-in thành công; attempt vẫn được lưu cùng reasons khi pipeline persistence hoàn tất |
| HTTP `503` | Hệ thống đang chặn tiếp nhận do queue quá tải | Client chờ theo `Retry-After` rồi thử lại; không xem là verdict nghiệp vụ |
| HTTP `4xx` | Sai request, sai trạng thái phiên, không có quyền hoặc lỗi nghiệp vụ | Sửa đầu vào/điều kiện; không tự retry lặp vô hạn |

---

## 10. Luồng 6 — Attempt Worker và lưu vết bất đồng bộ

### 10.1. Tạo attempt

- Khi request được xử lý, Redis tạo attempt pending với ID duy nhất và thời điểm server.
- Attempt được giữ trong pending hash/index cho tới khi có verdict.
- Sau khi Attendance API hoàn tất đánh giá, attempt được cập nhật kết quả, reasons và thông tin attestation.
- Attempt được đưa vào queue tổng và queue shard dựa trên `sessionId mod WORKER_SHARDS`.

### 10.2. Worker xử lý

1. Worker chạy nền khoảng mỗi 250 ms khi background workers được bật.
2. Worker khởi tạo/khôi phục shard index nếu cần.
3. Worker lấy lease cho shard để tránh tiến trình khác xử lý đồng thời cùng shard.
4. Worker lấy tối đa 250 ID, đọc payload và xác thực attempt đã có kết quả cuối.
5. Worker loại khỏi queue và đưa vào dead-letter các attempt tham chiếu session không còn tồn tại để điều tra, thay vì bỏ âm thầm.
6. Worker gom RegisteredDevice; upsert/cập nhật thiết bị.
7. Worker `createMany` AttendanceAttempt theo `queueId` duy nhất.
8. Worker xác nhận attempt đã tồn tại sau ghi; nếu thiếu bản ghi thì không acknowledge queue.
9. Worker tạo `AttendanceHistoryEvent` theo source key idempotent và tạo `DeviceIntegrityCheck` nếu có attestation.
10. Chỉ sau khi persistence thành công, Worker mới ACK và xóa payload khỏi Redis queue/pending.
11. Nếu lỗi, worker giữ lại dữ liệu để retry; log và metrics cho phép quan sát tình trạng flush.

### 10.3. Bảo vệ trùng và phục hồi

- `queueId` duy nhất trên AttendanceAttempt và `sourceKey` duy nhất trên history/integrity hỗ trợ xử lý lại không tạo duplicate.
- Lease có TTL để worker khác có thể tiếp quản khi tiến trình cũ dừng.
- Attempt pending bị bỏ dở quá thời gian quy định được promote thành `REJECTED` với `ATTEMPT_INCOMPLETE`, sau đó đưa qua persistence để còn dấu vết.
- Backpressure dựa trên queue backlog; nó là cơ chế bảo vệ hệ thống, không xóa dữ liệu queue.

---

## 11. Luồng 7 — BLE và QR động trong phòng học

### 11.1. BLE Beacon

1. Organizer yêu cầu token BLE của session đang mở và có quyền quản lý session.
2. Backend xác định floor từ Room; nếu floor không parse được, không phát beacon token.
3. Beacon token chứa session short ID, floor và rolling token HMAC-SHA256; rolling token đổi mỗi 30 giây.
4. Client phát beacon; participant quét và gửi evidence gồm mã phiên, tầng, token, RSSI, thời gian quét và trạng thái Bluetooth.
5. Backend tái tính HMAC thay vì tin token do client khai báo.
6. Backend đánh giá mode `DISABLED`, `OPTIONAL` hoặc `REQUIRED`.
7. Sai phiên, token hết hạn, sai tầng hoặc RSSI yếu tạo reason tương ứng; quyết định kết hợp với GPS theo policy.

**Giới hạn nghiệp vụ:** RSSI bị ảnh hưởng bởi thiết bị, tường, cửa và môi trường vô tuyến. Beacon là bằng chứng hỗ trợ xác định khu vực/tầng, không phải phép đo khoảng cách chính xác tuyệt đối.

### 11.2. QR động

1. Organizer gọi endpoint cấp QR khi session đang mở.
2. Backend tạo token chứa session ID, nonce HMAC, thời điểm cấp và hết hạn.
3. Token được ký HMAC-SHA256 và có hiệu lực 30 giây.
4. Dashboard/Màn hình trình chiếu cập nhật mã khi token hết hạn.
5. Participant quét QR và gửi token trong check-in payload.
6. Backend xác thực chữ ký constant-time, session ID, thời điểm cấp/hết hạn và nonce.
7. QR chỉ hỗ trợ các nhánh policy được cho phép như uncertain indoor location hoặc BLE REQUIRED chưa đạt; không override GPS OUTSIDE/hard reject.

### Đánh giá ngoại lệ BLE/QR

| Tình huống | Xử lý tổng quát |
|---|---|
| GPS hợp lệ, BLE đạt | Có thể xác nhận `VALID` nếu các điều kiện integrity/trust khác cũng đạt |
| GPS REVIEW do vùng biên, BLE đạt | BLE có thể giải quyết một số uncertainty theo policy |
| GPS bị OUTSIDE, BLE hợp lệ | Không tự động xác nhận có mặt; có thể hạ từ hard reject GPS sang REVIEW trong rule cụ thể để con người xem xét |
| BLE REQUIRED nhưng không có beacon | Chuyển REVIEW/reason BLE, hoặc QR có thể xử lý nếu rule cho phép |
| QR sai phiên/hết hạn/sai chữ ký | Không được tính là bằng chứng xác thực |

---

## 12. Luồng 8 — Attestation và quản trị độ tin cậy thiết bị

### 12.1. Nonce challenge

1. Participant đã đăng nhập gửi `sessionId` và `deviceId` yêu cầu challenge.
2. Backend tạo nonce gắn user/session/device và thời hạn (TTL 120 giây theo cấu hình hiện tại).
3. Ứng dụng dùng nonce để tạo proof từ nền tảng.
4. Backend chỉ chấp nhận nonce đúng ngữ cảnh và chưa bị tiêu thụ.

### 12.2. Android Play Integrity

- Ứng dụng gửi integrity token.
- Backend xác minh token ở server-side theo cấu hình provider/audience.
- Verdict và reasons được lưu trong pipeline attempt/integrity.
- Không xem giá trị do client tự khai là bằng chứng thay thế cho provider verification.

### 12.3. Apple App Attest

- Thiết bị đăng ký khóa App Attest; Backend xác minh registration và lưu key ID/public key/counter trên thiết bị.
- Khi check-in, Backend dùng public key đã đăng ký để xác minh assertion.
- Counter phải tăng đơn điệu; counter cũ hoặc lặp bị đánh dấu replay và không được xem là assertion hợp lệ.

### 12.4. Trạng thái device trust

| Trust status | Ý nghĩa xử lý |
|---|---|
| `UNVERIFIED` | Chưa được quản trị xác nhận tin cậy; tùy verdict/policy có thể yêu cầu REVIEW |
| `TRUSTED` | Được quản trị cho phép tin cậy trong những nhánh chính sách được hỗ trợ; không đồng nghĩa bỏ qua mọi kiểm tra |
| `BLOCKED` | Bị chặn; check-in bị từ chối |

Admin có thể đổi trạng thái trust, thay thiết bị hoặc reset liên kết thiết bị. Thao tác được ghi audit và cập nhật cache để thay đổi có hiệu lực trên hot path.

---

## 13. Luồng 9 — Xử lý REVIEW và override trạng thái

### 13.1. Review một attempt

1. Organizer/Admin mở danh sách attempt thuộc session.
2. Backend kiểm tra quyền người duyệt đối với session.
3. Attempt phải tồn tại, thuộc đúng session và vẫn có result `REVIEW`.
4. Organizer chọn approve/reject, nhập ghi chú và lý do review.
5. Trong một transaction, Backend cập nhật attempt có điều kiện `result = REVIEW`; điều kiện này ngăn hai người xử lý cùng lúc và tránh quyết định ghi đè.
6. Nếu approve, attendance record chuyển `present`, lấy thời gian server của attempt; nếu reject, record chuyển `absent`.
7. Cùng transaction tạo `AttendanceHistoryEvent(REVIEW_DECISION)` có reviewer, lý do và ghi chú.
8. Nếu attempt đã được xử lý trước đó, Backend trả conflict thay vì chấp nhận quyết định thứ hai.

### 13.2. Yêu cầu xem xét từ participant

- Participant có thể yêu cầu xem xét theo điều kiện endpoint/service và record hiện có.
- Yêu cầu được đánh dấu trong trạng thái live buffer nếu record đủ điều kiện và phiên chưa trong giai đoạn flush.
- Yêu cầu không tự đổi trạng thái absent thành present; kết quả cuối cần organizer quyết định.

### 13.3. Override attendance record

1. Organizer/Admin gửi trạng thái mới và lý do.
2. Redis buffer được cập nhật nếu record đang ở hot buffer và session chưa flush.
3. Nếu record đang flush, API trả conflict để người dùng thử lại sau.
4. Nếu record đã được persist, repository cập nhật record trong transaction.
5. Backend ghi AuditLog với before/after/reason và HistoryEvent `RECORD_UPDATED`.
6. Worker/final flush phải bảo toàn thông tin cập nhật thủ công; dữ liệu mới hơn hoặc record đã được quản trị cập nhật không bị một snapshot cũ ghi đè tùy tiện.

---

## 14. Luồng 10 — Đóng phiên, flush và finalize

### 14.1. Đóng phiên

- Phiên có thể hết giờ theo `closeAt` hoặc organizer đóng sớm.
- Session status và thời điểm kết thúc ảnh hưởng việc chấp nhận check-in.
- Scheduler flush được đặt sau thời điểm đóng cộng review-resolution window để tạo thời gian xử lý các yêu cầu REVIEW.

### 14.2. Flush attendance buffer

1. Scheduler Redis tick khoảng mỗi 10 giây, lấy các job đến hạn theo batch.
2. Job được claim bằng lock/lease; job còn trong index/data khi đang chạy.
3. AttendanceRecordsService gọi `beginSessionFlush`.
4. Redis đặt cờ session đang flush và trả snapshot attendance buffer.
5. Các cập nhật cạnh tranh bị chặn để không ghi vào snapshot đang chốt.
6. Service hợp nhất snapshot với các record đã persist; record có timestamp mới hơn được ưu tiên theo quy tắc merge.
7. Prisma upsert theo unique `(sessionId,userId)` thành batch 100.
8. Ở transaction cuối, Backend kiểm tra session còn tồn tại, chưa hủy/chưa finalize; cập nhật `finalizedAt`.
9. Nếu session có Integration Client và external ID, Backend tạo webhook outbox trong cùng transaction cuối.
10. Chỉ khi DB operation hoàn tất thành công, Redis mới đánh dấu hoàn tất và xóa attendance buffer/flush marker.
11. Scheduler ACK/xóa job nếu handler thành công; nếu handler lỗi, giữ job và retry với backoff.

### 14.3. Reconciler

- Reconciler chạy định kỳ mỗi 60 giây khi background workers được bật.
- Tìm tối đa 50 session quá hạn chưa `finalizedAt`.
- Lấy lease phân tán trước khi xử lý để tránh nhiều process reconcile cùng lúc.
- Nếu flush lỗi, session vẫn còn trạng thái chưa finalize để lần sau thử lại; lỗi được log.
- Job scheduler và reconciler là hai lớp bổ trợ: job xử lý theo lịch đã đặt; reconciler tìm session bị bỏ sót hoặc job không hoàn tất.

### 14.4. Nguyên tắc an toàn dữ liệu

- Không xóa attendance buffer trước khi PostgreSQL ghi/chốt thành công.
- Upsert attendance theo khóa duy nhất để thao tác lặp không sinh record trùng.
- Webhook outbox tạo cùng transaction finalize, tránh trạng thái session finalized nhưng không có sự kiện tích hợp tương ứng.
- Gate benchmark flush phải được đánh giá độc lập với latency API; API nhanh không đồng nghĩa toàn bộ queue đã drain và session đã bền vững.

```mermaid
sequenceDiagram
    participant SCH as Redis Scheduler
    participant R as Redis Buffer
    participant S as AttendanceRecordsService
    participant DB as PostgreSQL
    participant REC as Reconciler
    SCH->>R: claim job bằng lease
    SCH->>S: flushSession(sessionId)
    S->>R: set flushing + lấy snapshot
    R-->>S: buffered records
    S->>DB: hợp nhất + upsert batch 100
    S->>DB: transaction cuối: finalizedAt + webhook outbox
    DB-->>S: commit
    S->>R: complete flush và xóa buffer
    SCH->>R: ACK job
    alt Job lỗi hoặc chưa finalize
        SCH->>R: giữ job, retry backoff
        REC->>DB: tìm session quá hạn chưa finalize
        REC->>S: thử flush lại
    end
```

---

## 15. Luồng 11 — Tích hợp với hệ thống bên ngoài

### 15.1. Xác thực tích hợp

- Các endpoint tích hợp dùng `IntegrationApiKeyGuard`; request được gắn với Integration Client đã xác thực.
- ValidationPipe bật whitelist và từ chối field không được khai báo (`forbidNonWhitelisted`).
- Dữ liệu bên ngoài được ánh xạ sang role trung tính `admin`, `organizer`, `participant` ở boundary; không đưa role riêng của hệ thống ngoài vào lõi nghiệp vụ.

### 15.2. Đồng bộ Unit và User

1. Client gọi PUT đồng bộ danh sách.
2. Backend chuẩn hóa mã/tên.
3. Với Unit, Backend giải quyết quan hệ parent-child, kiểm tra cấp, parent tồn tại và chu trình.
4. Với User, Backend kiểm tra Unit tồn tại, mã user trùng và dữ liệu có thay đổi hay không.
5. Kết quả báo số lượng `created`, `updated`, `unchanged` và danh sách item thất bại theo mã/lý do.
6. Lỗi từng item được phản ánh trong kết quả; lỗi hạ tầng/ngoài dự kiến được ném lên thay vì báo thành công giả.

### 15.3. Tạo phiên tích hợp

1. Client gửi external ID, mã organizer, title, thời gian, tọa độ/radius và mã participant.
2. Backend chuẩn hóa chuỗi, kiểm tra mã student không trùng, thời gian mở/đóng và radius dương sau chuẩn hóa.
3. Backend xác thực người tổ chức có role `organizer`, từng participant có role `participant`.
4. Session được ràng buộc với Integration Client và external ID.
5. Unique key `(integrationClientId, externalId)` bảo đảm cùng external ID không tạo phiên trùng.
6. Nếu request lặp với cùng nội dung tương thích, hệ thống trả kết quả idempotent; nếu cùng external ID nhưng dữ liệu mâu thuẫn, request bị conflict.
7. Phiên tạo qua service chung tiếp tục khởi tạo attendance records/buffer và lịch flush như phiên nội bộ.

### 15.4. Đọc kết quả và webhook

- Client có thể truy vấn phiên và danh sách attendance records theo external ID thuộc chính Integration Client đó.
- Trước khi flush/finalize, response phản ánh trạng thái chưa finalized; sau finalize, có thể trả kết quả cuối.
- Khi finalize, webhook outbox được tạo trong transaction. Worker gửi webhook theo trạng thái, retry và `nextAttemptAt`; triển khai webhook có thể thất bại độc lập mà không làm mất dữ liệu attendance đã finalize.
- Client có thể hủy phiên thông qua endpoint tích hợp theo quyền client.

---

## 16. Luồng 12 — Tra cứu trực tiếp, lịch sử và báo cáo

### Participant

- Tra cứu các phiên được phân công và lịch sử điểm danh của chính mình.
- Dữ liệu lịch sử có thể hợp nhất AttendanceRecord bền vững với record mới hơn trong Redis buffer, để trạng thái live chưa flush vẫn được phản ánh.
- Tổng hợp chuyên cần tính số buổi, có mặt, vắng, trễ, miễn và tỷ lệ trên các phiên đã đóng theo logic hiện tại.

### Organizer/Admin

- Xem session detail, roster, attempt, kết quả live và analytics theo phạm vi quyền.
- Live snapshot hỗ trợ ETag; nếu nội dung chưa đổi, trả HTTP 304 để client tránh tải lại payload.
- Người tổ chức có thể theo dõi REVIEW và quyết định; thay đổi nhạy cảm cần reason/audit.

### Lưu ý tính nhất quán

- Live state trong Redis có độ mới cao nhưng chưa đồng nghĩa đã finalized trong PostgreSQL.
- Lịch sử PostgreSQL là dữ liệu bền vững; trước finalize, một số giao diện truy vấn chủ động merge với buffer.
- Báo cáo kiểm thử cần nêu rõ thời điểm snapshot và session đã finalized hay chưa.

---

## 17. Luồng 13 — Kiểm soát quá tải và phục hồi

### 17.1. Backpressure

1. Check-in request đến BackpressureGuard.
2. Guard đọc queue backlog; trạng thái được cache ngắn để tránh một truy vấn Redis quá tải ở mọi request.
3. Nếu backlog vượt ngưỡng cấu hình (mốc benchmark hiện tại là 2.000), request bị trả `503` với `Retry-After: 5`.
4. Khi Worker drain queue xuống dưới ngưỡng, request mới có thể đi tiếp.

Backpressure chỉ từ chối tiếp nhận thêm khi quá tải; không tự chứng minh queue đã drain, DB đã flush hay SLA đã đạt.

### 17.2. Các tình huống lỗi và phản ứng

| Sự cố | Phản ứng mong đợi theo thiết kế |
|---|---|
| Redis backlog tăng | Backpressure từ chối request mới; Worker tiếp tục xử lý queue |
| Worker lỗi khi persist batch | Không ACK attempt; log lỗi và retry khi có thể |
| Worker chết khi đang giữ lock | Lease hết hạn để process khác có thể tiếp quản |
| Attempt pending bị bỏ dở | Sau ngưỡng thời gian, được chuyển thành `ATTEMPT_INCOMPLETE` và ghi vết |
| Session mất nhưng attempt còn queue | Park attempt vào dead-letter để điều tra, không bỏ âm thầm |
| Flush attendance lỗi | Giữ buffer/job để retry; không xóa Redis trước DB success |
| Job scheduler process dừng | Job còn index/data; lease hết hạn cho phép worker khác claim |
| Session quá hạn bị bỏ qua job | Reconciler tìm `finalizedAt = null` và thử flush |
| Redis Sentinel failover | Cần diễn tập và xác minh riêng; mã/cấu hình Sentinel không tự chứng minh RPO/RTO production |

---

## 18. Quy tắc trạng thái cần trình bày thống nhất

### 18.1. Trạng thái phiên

`AttendanceSession.status` lưu trạng thái nghiệp vụ như draft/pending/open/closed/cancelled. Trạng thái hiển thị có thể được tính thêm từ `openAt`, `closeAt` và thời gian hiện tại. Cần phân biệt:

- **Status lưu trong DB:** lifecycle flag.
- **Computed status:** phiên chưa tới giờ, đang diễn ra hoặc đã hết giờ.
- **Finalized:** cờ/thời điểm dữ liệu điểm danh đã được chốt, không chỉ đơn giản là tới `closeAt`.

### 18.2. Trạng thái attendance

- `absent`: trạng thái khởi tạo hoặc kết quả chưa được xác nhận có mặt.
- `present`: đã được xác nhận có mặt.
- `late`: trạng thái nghiệp vụ nếu được áp dụng theo policy.
- `excused`: được miễn theo nghiệp vụ.

### 18.3. Trạng thái attempt

- `APPROVED`: verdict tự động được chấp nhận; map thành sự kiện hợp lệ.
- `REVIEW`: cần người có quyền quyết định.
- `REJECTED`: không được chấp nhận.

Khi organizer xử lý REVIEW, attempt được chuyển sang quyết định cuối phù hợp; đồng thời AttendanceRecord và HistoryEvent được cập nhật trong transaction.

---

## 19. Điểm kiểm soát nghiệp vụ và audit

Các kiểm soát nên được kiểm tra khi demo, nghiệm thu hoặc điều tra sự cố:

1. **Danh tính:** `User.id` được dùng xuyên suốt API nghiệp vụ; `Account.id` chỉ dùng trong quan hệ xác thực.
2. **Phân quyền:** mọi thao tác quản trị/organizer được guard và kiểm tra quyền ở Backend.
3. **Roster:** một participant phải thuộc session roster mới được check-in.
4. **Idempotency:** duplicate request không được tạo nhiều attendance record cho cùng user/session.
5. **Evidence:** GPS, BLE, QR, integrity verdict và reasons cần được lưu theo attempt/history khi persistence hoàn thành.
6. **Review:** quyết định phải gắn reviewer, thời gian, reason và note.
7. **Override:** cập nhật thủ công cần lý do và audit before/after.
8. **Tính nhất quán:** không xóa buffer trước DB commit; không báo finalized khi transaction cuối chưa thành công.
9. **Tích hợp:** external ID thuộc client; webhook được tạo từ outbox gắn transaction finalize.
10. **Quan sát:** theo dõi HTTP latency, queue backlog, batch flush duration, DB pool và finalized session riêng biệt.

---

## 20. Checklist kiểm thử theo luồng

### Dữ liệu nền

- [ ] Building chưa verified không được dùng tạo phiên.
- [ ] Tọa độ Building thay đổi thì cần xác minh lại.
- [ ] CourseSection không có roster active bị chặn khi tạo phiên theo luồng chuẩn.
- [ ] Roster import phát hiện mã trùng, role sai, username xung đột và vượt sức chứa.

### Xác thực

- [ ] Participant không đăng nhập được qua endpoint dành cho role khác.
- [ ] Google ID token sai audience/không verified bị từ chối.
- [ ] Refresh token rotation cấp token mới; token reuse làm thu hồi family.
- [ ] Password reset không tiết lộ email có account; code hết hạn/sai quá số lần bị từ chối.

### Tạo phiên

- [ ] Ngày và ca học phải khớp timetable.
- [ ] Session tạo cùng roster attendance ban đầu và audit.
- [ ] BLE REQUIRED không chấp nhận phòng không có floor parse được.
- [ ] Pre-warm và flush job được lên lịch đúng thời điểm.

### Check-in

- [ ] Request thiếu quyền, sai session hoặc session ngoài thời gian bị chặn.
- [ ] User ngoài roster và user đã present không được ghi nhận lần nữa.
- [ ] GPS stale/mock/outside xử lý theo policy.
- [ ] GPS uncertain tạo đúng REVIEW/reasons hoặc nhánh dual-anchor.
- [ ] BLE sai session/token/floor/RSSI bị phát hiện.
- [ ] QR sai chữ ký, hết hạn hoặc sai session không được dùng override.
- [ ] Duplicate device, blocked device và nonce replay không được xác nhận hợp lệ.
- [ ] Hai request đồng thời không tạo duplicate record hoặc claim thiết bị hai lần.

### Review và lưu bền vững

- [ ] Chỉ một reviewer có thể xử lý một attempt REVIEW.
- [ ] Quyết định review cập nhật attempt, record và history trong một transaction.
- [ ] Worker retry sau lỗi không tạo attempt/history duplicate.
- [ ] Queue ACK chỉ sau khi dữ liệu DB đã persist.
- [ ] Flush lỗi giữ buffer để thử lại; flush thành công mới xóa buffer.
- [ ] Reconciler tìm và chốt session bị bỏ sót.
- [ ] Session tích hợp tạo outbox khi finalize; webhook lỗi không làm mất attendance record.

### Chịu tải

- [ ] Queue backlog vượt ngưỡng trả `503` và `Retry-After`.
- [ ] Theo dõi riêng thời gian phản hồi API và thời gian drain/final flush.
- [ ] Sau soak, kiểm tra queue về 0, không duplicate, không DB connection saturation và toàn bộ session finalized.
- [ ] Kết quả thử nghiệm ghi rõ revision, cấu hình, phần cứng, số VU, thời gian và giới hạn môi trường.

---

## 21. Kết luận

Hệ thống tổ chức nghiệp vụ điểm danh thành các giai đoạn có ranh giới rõ:

1. **Dữ liệu nền có kiểm soát** cung cấp danh tính, học vụ, roster và vị trí chuẩn.
2. **Phiên điểm danh** đóng vai trò đơn vị nghiệp vụ trung tâm, liên kết thời gian, phòng, roster và policy.
3. **Check-in** xác thực user và session, đánh giá tín hiệu GPS/thiết bị/BLE/QR rồi phân loại `VALID`, `REVIEW` hoặc `REJECTED`.
4. **Redis** xử lý trạng thái nóng, attempt queue và buffer; **Worker/Scheduler** xử lý lưu vết, batch và finalize.
5. **PostgreSQL** giữ dữ liệu bền vững cùng ràng buộc quan hệ; history/audit giúp giải thích ai đã làm gì và vì sao.
6. **Integration boundary** cho phép đồng bộ nhưng vẫn giữ role trung tính, idempotency và outbox cho webhook.

Khi trình bày hiệu năng, cần tách riêng ba chỉ số: độ trễ phản hồi check-in, tốc độ Worker drain attempt queue và thời gian flush/finalize attendance. Chỉ khi cả ba đạt tiêu chí cùng với kiểm tra không mất dữ liệu/không trùng thì mới có thể kết luận toàn bộ luồng đã đạt yêu cầu tải.
