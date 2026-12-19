# Refactor phân quyền cho ứng dụng nội bộ và hệ thống ngoài

**Đã triển khai và kiểm thử · Mốc đối chiếu `f1a2b98`**

Kế hoạch này thay thế các quyết định phân quyền mâu thuẫn trong [lộ trình PERM](phan-quyen-sdk.md). Ranh giới cần tách nằm giữa ứng dụng và Attendance Core trong cùng server. Giữ một ứng dụng NestJS và một DB Attendance. Không cần service giải quyền, DB riêng hay proxy cho ứng dụng nội bộ.

## 1. Hai luồng vào cùng một Core

**Chỉ kết nối server-to-server (S2S) đã xác thực mới được bỏ qua Account và Role nội bộ.** Web và mobile của đối tác gọi backend của họ. Backend giữ khóa kết nối, xác thực người dùng, tự tính quyền và gọi API tích hợp qua HTTPS. Client không được giữ khóa, chỉ định nguồn hoặc tự gửi quyền. Route nội bộ chỉ nhận phiên nội bộ, từ chối header S2S. Route S2S không nhận JWT nội bộ và không tự chuyển sang quyền máy khi thiếu ủy quyền.

| Bước | Ứng dụng nội bộ | Hệ thống ngoài như LMS, HRM |
|---|---|---|
| Xác thực người dùng | Module Auth xác thực Account và kiểm tra phiên đăng nhập. | Hệ thống chủ xác thực người dùng theo cơ chế riêng. Bỏ qua đăng nhập, Account và Role nội bộ. |
| Xác định User | Account nội bộ liên kết với User. | Adapter ở backend hệ thống chủ gửi định danh ngoài. Server tra User theo nguồn đã xác thực và mã người dùng. |
| Xác định quyền | Module Role trong ứng dụng nội bộ tính quyền từ các role của Account. | Adapter của hệ thống chủ chuyển vai trò, phân công hoặc chính sách riêng thành quyền có phạm vi và gửi qua SDK backend. |
| Kiểm tra trước khi gọi Core | Kiểm tra trạng thái Account, phiên và quyền truy cập ứng dụng tương ứng. | Server xác thực kết nối, kiểm tra chủ thể và giới hạn ủy quyền của nguồn cho từng yêu cầu. |
| Thực thi | Core kiểm tra User, Permission, phạm vi và điều kiện nghiệp vụ. | Cùng chính sách và cùng đường thực thi trong Core. |

Ví dụ, khi mở phiên điểm danh, người tổ chức nội bộ có thể nhận quyền qua Role. Giảng viên LMS có thể nhận cùng quyền qua phân công giảng dạy. Với cùng phạm vi và điều kiện nghiệp vụ, Core phải cho cùng kết quả. Giảng viên LMS chỉ cần có User tương ứng trong Attendance.

## 2. Trách nhiệm và dữ liệu

### Ứng dụng nội bộ

- Auth và Account quản lý thông tin đăng nhập, khóa tài khoản, phiên và thu hồi phiên. Role quản lý bộ quyền, gán role cho Account và tính quyền hiệu lực. Các module này gọi trực tiếp trong NestJS.
- Giữ chức năng quản trị nhóm quyền hiện có, kể cả nhóm tùy chỉnh. Seed các role quản trị, tổ chức và tham gia. Tạo User, Account và gán role nội bộ trong cùng giao dịch để tránh tài khoản tạo dở.
- Tính lại quyền từ dữ liệu hiện hành khi đăng nhập, làm mới phiên và xử lý yêu cầu. Không lấy role cũ trong token làm căn cứ hoặc duy trì thêm bản sao quyền hiệu lực trong `user_access`. Tải theo lô khi xử lý danh sách.
- Dashboard và mobile vẫn có thể dùng role để tổ chức giao diện nội bộ. Kiểm tra quyền vào từng ứng dụng như `dashboard.login` tại biên nội bộ. Mọi thao tác nghiệp vụ đều phải được server kiểm tra độc lập với menu.

### Tích hợp bên ngoài

- Adapter nằm trong backend của từng hệ thống chủ. Adapter ánh xạ định danh, đơn vị, thẻ và chính sách của hệ thống đó. SDK vận chuyển `subject` và `grants` cho từng yêu cầu. Không đồng bộ role hoặc tạo Account nội bộ cho User ngoài.
- [Điểm vào tích hợp](../server/src/integration/access.ts) lấy nguồn từ kết nối đã xác thực. Từ chối chủ thể không xác định, quyền lạ, phạm vi sai hoặc vượt giới hạn ủy quyền. Không tin quyền do trình duyệt hay điện thoại tự gửi.
- Tách quyền đồng bộ dữ liệu của kết nối máy với quyền hành động thay người dùng. Không dùng quyền máy làm quyền mặc định khi thiếu chủ thể. Không cần API ghi quyền lâu dài, hàng đợi đồng bộ quyền hay dịch vụ trung gian.

### Attendance Core

- Về phân quyền, Core chỉ biết **User và Permission**. Hai điểm vào cùng tạo ngữ cảnh `{ sourceId, userId, grants }`. Mỗi grant biểu diễn một quyền kèm phạm vi. `userId` là ID của User trong Attendance. `sourceId` dùng để cô lập dữ liệu.
- [Policy](../server/src/permissions/policy.ts) kiểm tra quyền trên tài nguyên cụ thể theo phạm vi `own`, `assigned`, `unit` hoặc `all` trong nguồn. Vẫn kiểm tra danh sách tham gia, phân công, trạng thái phiên, GPS và điều kiện điểm danh. Thiếu quyền thì từ chối.
- Core không phụ thuộc Account, Role, mật khẩu, JWT, khóa kết nối hay giá trị nguồn cố định như `sourceId === 1`. User tồn tại độc lập với Account. Quan hệ từ Account tới User do ứng dụng nội bộ quản lý.
- Thống kê người tham gia dựa trên dữ liệu tham gia nghiệp vụ. Tách đánh giá rủi ro và hạn chế điểm danh theo User khỏi thao tác khóa Account nội bộ. Không suy ra tư cách tham gia hoặc khả năng bị khóa từ tên role hay quyền điểm danh.

## 3. Các mốc triển khai

ACCESS-00 đến ACCESS-05 đã triển khai. ACCESS-06 ghi nhận kết quả theo từng môi trường bên dưới. [Quy ước](../docs/conventions/roles.md) và [hướng dẫn vận hành](../docs/integration/permissions-v2.md) mô tả hợp đồng hiện hành.

| Loại quyền | Nơi cấp và kiểm tra |
|---|---|
| `dashboard.login`, `mobile.login` | Role nội bộ và kiểm tra phiên theo ứng dụng |
| `account.create`, `account.read`, `role.read`, `role.manage`, `role.assign` | Role nội bộ và API quản trị `@Local` |
| [Permission và phạm vi nghiệp vụ](../packages/shared/src/api/permissions/index.ts) | Role nội bộ hoặc backend S2S trong giới hạn ủy quyền. Core kiểm tra từng tài nguyên |
| `integration.*.sync` | Quyền máy của nguồn S2S. Không chấp nhận ủy quyền người dùng trên các route này |

| Mốc | Công việc | Điều kiện hoàn thành |
|---|---|---|
| ACCESS-00 · Hợp đồng | Kiểm kê quyền hiện có, phân loại quyền nội bộ, nghiệp vụ và đồng bộ máy. Lập ma trận hành động, phạm vi, lỗi và dữ liệu kiểm thử cho hai luồng. | Mỗi quyền có nơi cấp và nơi kiểm tra rõ ràng. Có ca cho phép và từ chối tương ứng. |
| ACCESS-01 · Dữ liệu | Thiết kế lại schema và seed sạch. Đặt liên kết role ở Account nội bộ. Tách dữ liệu phân công, tham gia và rủi ro khỏi mô hình đăng nhập. | Seed có User nội bộ kèm Account và User ngoài không có Account hoặc Role nội bộ. |
| ACCESS-02 · Core | Thống nhất guard, policy và ngữ cảnh thực thi. Rà soát service, tác vụ nền, báo cáo, đơn vị và rủi ro để loại phụ thuộc xác thực nội bộ. | Kiểm thử Core chạy với User và quyền mà không cần dữ liệu Account, Role. CI kiểm tra chiều phụ thuộc module. |
| ACCESS-03 · Nội bộ | Đưa quản lý role và tính quyền vào NestJS. Nối Auth, API quản trị, tạo tài khoản, import và thu hồi phiên. | Đổi hoặc gỡ role có hiệu lực từ yêu cầu tiếp theo kể cả khi JWT còn hạn. Giao dịch lỗi không để lại tài khoản dở dang. |
| ACCESS-04 · Tích hợp | Chuẩn hóa đầu vào ủy quyền, SDK backend và ví dụ ánh xạ tại hệ thống chủ. Kiểm thử bằng hai nguồn độc lập. | Luồng ngoài chạy khi tắt module đăng nhập và RBAC nội bộ. Không đọc hoặc ghi bảng Account, Role. |
| ACCESS-05 · Client và dọn dẹp | Chuyển dashboard sang API nội bộ, rà lại mobile, cấu hình, exports, fixture và script. Gỡ `adapters/access`, proxy `/access/v2`, schema `access_adapter`, `user_access` và `risk_lockable` cũ. | Khởi động ứng dụng nội bộ chỉ cần server và DB cho phần phân quyền. Không còn đường gọi adapter cũ. |
| ACCESS-06 · Nghiệm thu | Cập nhật quy ước, tài liệu API và hướng dẫn khởi tạo. Chạy CI, kiểm thử SDK đóng gói, dashboard, Android thật và đo hiệu năng. | Ghi kết quả theo commit và đối chiếu toàn bộ tiêu chí bên dưới. |

Dùng DB sạch. Migration loại bỏ bảng và schema cũ, không chuyển dữ liệu thành role. Không chạy trên DB cần giữ quyền cũ. Seed lập ba role và gán cho 14 Account nội bộ. Fixture tích hợp tạo User ngoài không kèm Account trong lúc kiểm thử.

## 4. Nghiệm thu toàn hệ thống

- Kiểm thử từ chối JWT trên route S2S, khóa hoặc header ủy quyền trên route nội bộ, HTTP thiếu TLS, khóa bị thu hồi, thiếu chủ thể và yêu cầu trộn hai cơ chế.
- Chạy cùng ma trận quyền qua cả hai điểm vào. Kiểm tra thiếu quyền, sai người sở hữu, ngoài đơn vị, thiếu phân công và truy cập chéo nguồn kể cả khi có phạm vi `all`.
- Dùng hai nguồn có cùng mã người dùng để kiểm tra cách ly. Thử giả mạo nguồn, gửi quyền vượt giới hạn và dùng khóa đồng bộ để thực hiện hành động người dùng. Các yêu cầu này đều phải bị từ chối.
- Trên dashboard, tạo tài khoản, gán và sửa role, tạo phiên, phân công, xem báo cáo. Kiểm tra thu hồi role, khóa Account và thu hồi phiên khi màn hình đang mở. Xác minh không ảnh hưởng User ngoài.
- Trên điện thoại Android thật, đăng nhập và điểm danh từ giao diện chính với GPS và Play Integrity. Đối chiếu bản ghi trên dashboard. Lặp lại sau khi thu hồi quyền và xác nhận không tạo bản ghi mới.
- Đo số truy vấn, độ trễ và thông lượng trên cùng bộ dữ liệu trước và sau refactor. Kiểm tra truy vấn quyền không tăng theo từng dòng danh sách.
- Khởi tạo lại từ DB sạch bằng seed trong môi trường thử nghiệm. Không yêu cầu giữ dữ liệu cũ, tương thích ngược hay chuyển đổi dữ liệu lịch sử. Giữ nguyên demo LMS đang chạy.

## 5. Kết quả ACCESS-06 ngày 19/12/2026

Đối chiếu với `f1a2b98` trên PostgreSQL 16 và Redis 7.4 tạm. Sau đó áp dụng `20261220000000_internal_roles` lên `gps_attendance` tại `localhost:5430`. Prisma xác nhận đủ 23 migration. Không thay đổi demo LMS.

- Migration từ DB sạch và hai lần seed thành công. Dashboard API trả 1 quản trị viên, 3 người tổ chức, 10 người tham gia. Đã đăng nhập ba tài khoản mẫu và kiểm tra quyền quản trị. Đã build dashboard và chạy 131 test.
- Trình duyệt tại `127.0.0.1:38081` gọi API nội bộ tại `127.0.0.1:38000`. Admin tạo tài khoản người tham gia, tạo nhóm tùy chỉnh, gán thành viên và sửa quyền. Người tổ chức mở được biểu mẫu tạo phiên và bị chuyển về danh sách phiên khi mở thẳng URL quản trị. Tài khoản chỉ có role participant bị từ chối đăng nhập dashboard.
- Nhóm thử có `dashboard.login` và `session.read/own` chưa có trang danh sách để mở. Sau khi thêm `session.list/own`, tài khoản thử vào được danh sách, không thấy nút tạo phiên hoặc quản trị, kể cả sau khi tải lại trang. Đăng xuất và chạy lại seed. DB 5430 còn 14 User, 14 Account, 3 Role, 14 liên kết và không còn phiên đăng nhập, phiên điểm danh hoặc nhật ký thử.
- 334 test server và 4 E2E đều qua, gồm thay đổi quyền trên cùng JWT, từ chối trộn cơ chế, cô lập nguồn và khóa điểm danh của User ngoài không có Account. SDK qua 23 test từ mã nguồn và 23 test sau đóng gói. E2E chạy với Node, Deno và fixture LMS của CI. Mobile qua typecheck và 1 test.
- Xiaomi 2312DRA50G qua USB, APK giao diện chính dùng localhost. Đăng nhập `participant01`, duyệt thiết bị bằng API quản trị. Lần đầu GPS có độ chính xác thấp nên cần xác minh. Lần sau UI báo thành công, API người tổ chức trả `present` và audit có đúng một `CHECK_IN_VALID`. Play Integrity trả `MEETS_DEVICE_INTEGRITY`, challenge, package và chứng chỉ khớp. Bản cài trực tiếp được chấp nhận theo chính sách `sideload` với `UNRECOGNIZED_VERSION`.
- Trên phiên thứ hai, gỡ role cuối trong lúc app đang mở. Điểm danh và refresh cùng trả 401, kết quả vẫn `absent`. Gán lại role, đóng hai phiên, đăng xuất, gỡ chuyển tiếp và dọn môi trường tạm. Máy giữ bản mới build dùng HTTPS mặc định, SHA-256 `40243e5244de795354f361ba74940dfd7ac0abc9013f2ff650ad69374bafc8b0`. Chưa thử điểm danh trên endpoint HTTPS mặc định.

### Chi phí đọc quyền theo lô

Đo riêng truy vấn SQL và xử lý quyền bằng Node với `pg` trên localhost. Dùng cùng 14 Account seed, mỗi Account có một Role. Tạo bảng tạm mô phỏng `user_access` của bản trước từ cùng quyền. Chạy xen kẽ hai phiên bản, bỏ 20 lượt đầu và lấy 500 lượt mỗi phiên bản. Mỗi lô chỉ có một truy vấn.

| Phiên đăng nhập mỗi lô | p50 cũ → mới | p95 cũ → mới | Phiên xử lý mỗi giây cũ → mới |
|---|---|---|---|
| 1 | 0,56 → 0,60 ms | 0,83 → 0,87 ms | 1.670 → 1.558 |
| 14 | 0,78 → 1,17 ms | 1,09 → 1,66 ms | 16.855 → 11.266 |

Tính quyền hiện hành theo Role làm tăng thời gian xử lý theo lô. Phép đo này chưa bao gồm HTTP, Prisma, kiểm tra JWT hay tải đồng thời toàn hệ thống. Không dùng để suy ra công suất điểm danh.
