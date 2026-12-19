# Permission thuần trong Attendance Core và phân quyền qua SDK

> Tài liệu lịch sử. Adapter quản lý quyền (`f1a2b98`) chạy ngoài Attendance Server tại mốc `f1a2b98`. [Kế hoạch refactor phân quyền](refactor-phan-quyen.md) thay thế các quyết định kiến trúc cũ về Account, Role và adapter.

18/12/2026 · Đề xuất triển khai · [Lộ trình](README.md) · [SDK](sdk-diem-danh.md) · [Mốc kiểm thử ban đầu](sdk-00.md)

## Đích đến và phạm vi

Attendance Core chỉ xét **nguồn, chủ thể, hành động và tài nguyên**. Cùng một yêu cầu với cùng quyền và dữ liệu phải cho cùng kết quả dù bên gọi dùng RBAC, quy tắc theo thuộc tính hay cấp quyền trực tiếp. Thêm hệ thống mới không yêu cầu sửa Core hoặc SDK.

| Thành phần | Trách nhiệm |
|---|---|
| Attendance Core | Định nghĩa catalog, giới hạn quyền mỗi kết nối, kiểm tra permission và dữ liệu thực tế. Schema, DTO, token, guard và API của Core không có role |
| Adapter quản lý quyền | Chạy riêng, quản lý nhóm và ghi quyền trực tiếp. Attendance Server xác thực tài khoản và kiểm tra quyền hiện hành |
| Backend LMS, HRM hoặc adapter của đối tác | Quản lý danh tính và chính sách riêng, xác định quyền hiện hành từ phiên đã xác thực trước khi gọi SDK |
| SDK | Cung cấp kiểu dữ liệu, vận chuyển yêu cầu và lỗi. Không lưu bảng ánh xạ role, không tự cấp quyền |

Chuyển một lần trên môi trường mới, không cần chuyển dữ liệu cũ, đồng bộ hai schema hay duy trì hai guard. Vẫn tạo migration có thể chạy từ DB trống. Không reset DB đang dùng. Các bước dưới đây có thể review riêng, chỉ phát hành cùng bộ phiên bản đã kiểm thử.

[Quy ước hiện hành](../docs/conventions/roles.md) đặt role tại adapter từ PERM-01. Chỉ Adapter quản lý quyền giữ `admin`, `organizer`, `participant` làm seed mặc định và cấp quản trị gốc qua seed hoặc vận hành server.

## PERM-00 · Chốt hành vi cần giữ

Đã hoàn thành ngày 18/12/2026. Xem [kết quả và chênh lệch quyền](perm-00.md), [ma trận HTTP](perm-00-http.md) và [chỉ mục role](perm-00-role.md). Các ca mới trong ma trận là đặc tả kiểm thử cho các bước sau.

- [x] Ghi SHA thực tế của Attendance và `integration/lms`, chạy lại các ca auth, guard, SDK và luồng điểm danh trên fixture riêng. Ghi riêng thay đổi chưa commit. Dùng [SDK-00](sdk-00.md) để so sánh.
- [x] Lập bảng từng HTTP method + path, guard cấp class và method, điều kiện service/repository, truy vấn Redis, caller, permission dự kiến, scope, ca cho phép và từ chối. Mốc khảo sát có 46 vị trí `@Roles` trong 11 controller. Kiểm kê thêm route chỉ có JWT, route công khai, API tích hợp, job và đường gọi service trực tiếp.
- [x] Phân loại mọi chỗ dùng `role` trong Prisma, seed, DTO, JWT, bộ lọc roster, báo cáo, import, dashboard, mobile, demo, fixture và script tải. Tách quyền thực hiện thao tác khỏi tư cách thành viên roster, người tạo phiên và người được phân công.
- [x] Chuyển hành vi ba role cũ thành ma trận kiểm thử của Adapter quản lý quyền. Tạo bộ ca tương ứng cho Core chỉ dùng quyền và dữ liệu. Ghi riêng mọi thay đổi quyền mặc định.

**Đạt khi** mỗi đường vào có chủ thể, điều kiện dữ liệu và test dự kiến. Mọi thay đổi quyền mặc định đều được liệt kê trước khi triển khai.

## PERM-01 · Chốt hợp đồng dùng chung

Đã chốt ngày 18/12/2026. Xem [hợp đồng và ma trận seed](perm-01.md), [catalog dùng chung](../packages/shared/src/api/permissions/index.ts), [OpenAPI phân quyền v2](../docs/integration/permissions-v2.openapi.yaml) và [fixture SDK](../packages/attendance-client/test/permissions.test.ts).

61 quyền người dùng có cặp scope xác định và 3 quyền đồng bộ chỉ cấp cho kết nối. Các bước sau dùng mã trong catalog và các quyết định PERM-01 thay cho đề xuất ở PERM-00. Hợp đồng này chưa thay đổi guard hoặc dữ liệu đang chạy.

### Cách tính quyền

| Scope | Căn cứ tại server | Ví dụ |
|---|---|---|
| `own` | Quan hệ cụ thể theo tài nguyên | Người tạo phiên hoặc chủ bản ghi cá nhân |
| `assigned` | Phân công còn hiệu lực cho đúng sessionId | Trợ giảng được giao phiên A. Có mặt trên roster chỉ cho phép thao tác cá nhân |
| `unit` | Đơn vị được cấp và đơn vị sở hữu tài nguyên | Chỉ đúng đơn vị ở bản đầu, không tự mở rộng xuống đơn vị con |
| `all` | Toàn bộ phạm vi dữ liệu của nguồn hiện tại | Không vượt qua ranh giới ứng dụng tích hợp |

- [x] Định nghĩa cặp permission và scope hợp lệ cho từng loại tài nguyên. Với thao tác tạo, kiểm tra đích trước khi ghi. Với thao tác cá nhân, luôn ràng buộc người thực hiện. Thiếu căn cứ, scope không hỗ trợ hoặc quyền lạ đều từ chối.
- [x] Adapter hợp các phạm vi của cùng hành động, giữ nguyên đích của từng lần cấp. Core chỉ xét các quyền được ủy quyền trong giới hạn kết nối. Đọc mọi phiên và sửa phiên A không cho phép sửa phiên B. Quyền lạ hoặc vượt giới hạn bị từ chối, không có wildcard hay ngoại lệ theo tên.

### Hợp đồng ủy quyền theo từng yêu cầu

Ví dụ dữ liệu do backend đã xác thực dựng cho một thao tác đọc phiên. Mã ngoài được tra trong nguồn gắn với kết nối.

```json
{
  "subject": "U01",
  "grants": [
    { "permission": "session.read", "scope": "assigned", "sessionId": "S01" }
  ]
}
```

1. Adapter lấy người dùng từ phiên và tính quyền hiện hành. Chỉ gửi quyền liên quan tới yêu cầu. Với nguồn nội bộ, server đọc user_access sau khi xác thực JWT. Với đối tác, SDK server gửi cùng request qua HTTPS bằng thông tin xác thực riêng của kết nối.
2. Core suy ra nguồn từ kết nối, tra người dùng trong nguồn, kiểm tra trạng thái, mã quyền và phạm vi được phép ủy quyền. Ví dụ trên chỉ hợp lệ nếu U01 thực sự được phân công cho S01. Với `unit` phải có đơn vị đích, với `own` kiểm tra quan hệ sở hữu. Ràng buộc ID chỉ có thể thu hẹp phạm vi.
3. Tính lại khi gửi yêu cầu mới, kể cả retry, xử lý outbox thay mặt người dùng và check-in sau challenge. Không lưu tập quyền người dùng tại Core, không phát token tái sử dụng chứa quyền. Nếu không xác định được quyền hiện hành thì từ chối. Nếu backend đối tác bị xâm phạm, Core chỉ giới hạn được thiệt hại trong phạm vi kết nối và các quan hệ dữ liệu tự kiểm chứng.

### Hợp đồng API

- [x] Định nghĩa catalog trong `packages/shared`, mã lỗi theo domain và `ApiResponse<T>`. Quy định 401 cho xác thực sai, 403 khi thiếu thao tác, 404 cho tài nguyên ngoài tập được nhìn thấy. Khóa hợp đồng bằng OpenAPI và fixture.
- [x] Đề xuất phiên bản mới cho API bị thay đổi, gồm hồ sơ, auth và `/v2/integration`. Hồ sơ do adapter cung cấp trả định danh và danh sách mã quyền hiệu lực để dựng UI. Với tài nguyên cụ thể trả các thao tác được phép khi UI cần. Không gửi toàn bộ ACL hoặc khóa bí mật. Cập nhật quy ước role, auth và tài liệu SDK cùng hợp đồng.

**Đạt khi** có ma trận seed riêng cho Attendance, hợp đồng Core dùng được từ backend không có role, ví dụ cho phép và từ chối từng loại chủ thể và danh sách thay đổi phiên bản trước SDK-03/04.

## PERM-02 · Dữ liệu và phiên đăng nhập

[Triển khai và kiểm thử PERM-02](./perm-02.md)

- [x] Gỡ enum `UserRole`, cột `User.role` và index cũ khỏi `server/prisma/schema.prisma`. Core giữ danh tính điểm danh, quan hệ sở hữu, roster, phân công, nguồn và giới hạn quyền kết nối. Catalog là mã dùng chung, không tạo bảng role, bảng gán role hoặc bản sao quyền từng người trong Core.
- [x] Mỗi nguồn có ID nội bộ ổn định, gồm nguồn nội bộ và từng kết nối bên ngoài. Ràng buộc dữ liệu theo nguồn từ đầu. Dùng khóa ghép (nguồn, loại tài nguyên, externalId) cho liên kết ngoài. Thay lookup `User.code` duy nhất toàn cục bằng lookup theo nguồn. Rà khóa duy nhất, khóa ngoại, cache, hàng đợi, báo cáo và truy vấn thống kê để cấm liên kết chéo nguồn. Không tự gộp người trùng mã.
- [x] Tạo migration mới, giữ lịch sử cũ. Tạo phần lưu trữ RBAC, seed và bộ chuyển đổi quyền của Adapter quản lý quyền ngay tại bước này theo thiết kế PERM-04. Core không truy vấn bảng của adapter. Fixture Core gồm hai nguồn trùng mã, người bị khóa, phân công và các yêu cầu có hoặc thiếu quyền. Chạy bộ test Core khi không chạy adapter.
- [x] JWT do Attendance Server xác thực dùng `sub = User.id`, kiểm tra phiên bản token, trạng thái tài khoản và phiên khi login, refresh và sử dụng. Loại `role` khỏi token và `allowedRoles` khỏi luồng xác thực. Từ chối token cũ, buộc đăng nhập lại. Giữ cơ chế gom truy vấn của `JwtStrategy`, server lấy quyền hiện hành theo lô, không tin quyền client gửi.

**Đạt khi** migrate từ DB trống và seed hai lần thành công. Thu hồi quyền hoặc khóa tài khoản có hiệu lực ở request kế tiếp với token đã cấp. Test phân biệt `Account.id` và `User.id`.

## PERM-03 · Thay toàn bộ kiểm tra role trên server

[Triển khai và kiểm thử PERM-03](./perm-03.md)

- [x] Tạo module phân quyền theo [quy ước NestJS](../docs/conventions/module-structure.md). Guard xác minh thao tác sau khi xác thực. Service áp điều kiện tài nguyên cho cả HTTP, API tích hợp và lời gọi nội bộ. Mặc định từ chối route chưa khai báo. Liệt kê riêng route công khai, route chỉ cần đăng nhập và job hệ thống có quyền giới hạn.
- [x] Thay `@Roles`, `RolesGuard`, so sánh role, bảng `actions` của Risk và bộ lọc theo role trong repository. Chuyển theo nhóm bên dưới, mỗi nhóm kèm test âm và dương. Dùng chung điều kiện truy cập cho danh sách, chi tiết, đếm và ghi. Với ghi dữ liệu, kiểm tra trong điều kiện cập nhật hoặc cùng giao dịch để tránh dùng phân công đã bị thu hồi.

| Thứ tự | Nhóm | Ca bắt buộc |
|---|---|---|
| 1 | User, Unit, Tag, import và lọc roster | DTO không nhận quyền hoặc role, không thêm người ngoài phạm vi bằng import hoặc tag |
| 2 | Sessions, địa điểm, QR, danh sách cá nhân | Người được phân công chỉ sửa phiên được giao. Đổi ID, lọc, tìm kiếm và báo cáo không vượt phạm vi |
| 3 | Check-in, Records, Reviews | Kiểm tra lại quyền khi gửi sau challenge, giữ xác minh GPS, thiết bị, Integrity và quy tắc duyệt. Chặn tự duyệt |
| 4 | Device Trust, Risk, Audit, Analytics | Tách thao tác khóa, giải trình và xử lý. Không rò dữ liệu qua tổng số, file xuất, cache hoặc truy vấn tổng hợp |

- [x] Core cung cấp catalog chỉ đọc và ghi audit theo nguồn, chủ thể, thao tác, tài nguyên và kết quả. Loại bỏ API quản lý role khỏi hợp đồng Core. Từ chối `role`, `roles` và các trường cấp quyền tự chèn trong payload nghiệp vụ.

**Đạt khi** test guard tự rà mọi controller, kể cả route mới thiếu chính sách. Gọi thẳng API hoặc service ngoài quyền đều thất bại và không tạo tác dụng phụ nghiệp vụ.

## PERM-04 · Adapter quản lý quyền, Dashboard và mobile

- [x] Đặt RBAC và tạo tài khoản kèm nhóm trong tiến trình adapters/access. Lưu role, quyền kèm scope và gán người dùng theo đơn vị. Seed lặp ba role mặc định không tạo trùng, không ghi đè tùy chỉnh. Tách quyền quản trị cục bộ như `account.lock`, `role.manage`, `role.assign` khỏi catalog gửi tới Core.
- [x] Adapter cung cấp API quản lý role và gán/gỡ quyền. Chặn tự nâng quyền qua sửa nhóm, cấp vượt phạm vi, sửa quản trị gốc qua API và đồng thời gỡ quản trị cuối cùng. Ghi audit trước/sau. Kiểm thử riêng với người nhiều role và tài khoản bị khóa.
- [x] Nối API và kiểm thử bộ chuyển đổi đã tạo ở PERM-02 để chuyển từ phiên Attendance sang hợp đồng PERM-01. Xử lý quyền rỗng, thu hồi và thay đổi phân công. Chỉ adapter đọc cấu hình role. Dashboard quản lý role gọi API của adapter.

- [x] Thay `useRole`, `resolveUserRole`, điều hướng theo role và các mock bằng quyền từ hồ sơ. Dùng cùng phép kiểm tra cho menu, URL trực tiếp, nút, thao tác hàng loạt và export. Khi bị 403, tải lại quyền và bỏ dữ liệu cache không còn được phép xem. Xóa cache khi đổi tài khoản.
- [x] Làm màn hình danh sách role, chọn quyền và scope hợp lệ, xem người bị ảnh hưởng trước khi sửa, gán nhiều role theo đơn vị và phân công phiên. Cập nhật form tạo tài khoản, import, bộ lọc, bản dịch và trạng thái rỗng. Không cho nhập tùy ý mã quyền.
- [x] Sửa mobile ở luồng khôi phục phiên, hồ sơ, danh sách phiên, challenge, check-in và gửi duyệt. Xử lý mất quyền giữa phiên, mất mạng và token cũ. Giữ trải nghiệm người vừa quản lý vừa tham gia các phiên khác nhau.

**Đạt khi** chạy được ba bộ quyền mặc định và một role tùy chỉnh chỉ đọc, đổi tên role không đổi hành vi, bị thu hồi quyền khi màn hình đang mở không thể tiếp tục ghi. Đối chiếu SDK-03.

## PERM-05 · Nhiều hệ thống qua cùng SDK

Nhánh `integration/lms` hiện dùng một `INTEGRATION_API_KEY` và tra `x-user-code` theo mã. Chuyển sang danh tính riêng cho từng kết nối. Backend đối tác vẫn xác thực người dùng, kiểm tra lớp hoặc ca làm, quản lý outbox và quy tắc nghiệp vụ riêng.

| Luồng | Server lấy danh tính từ đâu | Quyền được áp dụng |
|---|---|---|
| Attendance | Server xác thực JWT và tạo ngữ cảnh nội bộ | Quyền trực tiếp của người dùng trong nguồn 1 |
| Backend đồng bộ hoặc chạy job | Khóa riêng của ứng dụng | Chỉ các thao tác máy chủ được cấp trong nguồn đó |
| Backend thay mặt người dùng | Khóa ứng dụng và định danh lấy từ phiên phía đối tác | Giao quyền ứng dụng với quyền và phạm vi của người dùng trong cùng nguồn |

- [x] Cấp từng kết nối một ID và khóa có thể xoay, thu hồi độc lập. Chỉ lưu giá trị kiểm chứng khóa tại Attendance, che header trong log. Server suy ra nguồn từ khóa. Không nhận nguồn, quyền hoặc ID nội bộ do app tự khai. Endpoint thay mặt người dùng thiếu danh tính phải từ chối, không chuyển sang quyền máy chủ.
- [x] Mỗi đối tác tự chuyển chính sách thành quyền trước khi gọi SDK. Không đồng bộ role, mã nhóm hay bảng ánh xạ sang Attendance. Tách quyền máy chủ khỏi quyền được ủy quyền, khai báo chế độ cho từng endpoint. App không được gửi trực tiếp ngữ cảnh ủy quyền. Backend bỏ mọi header danh tính và quyền do app cung cấp rồi dựng lại từ phiên tin cậy.
- [x] Chuyển `IntegrationApiKeyGuard`, DTO, controller mobile, service, liên kết phiên và analytics sang cùng cơ chế PERM-03. Rà đủ 8 thao tác backend và 4 route mobile của SDK-04. Kiểm tra nguồn ở cả tra cứu ID nội bộ, upsert, lấy bản ghi, hủy phiên, đối soát khi timeout và xử lý lại job.
- [x] Trong `@gps-attendance/sdk/server`, nhận URL, khóa và HTTP client từ backend. Dựng lại header từ phiên đã xác thực, chỉ chuyển tiếp route cho phép. Giữ mã lỗi, externalId và quy tắc retry. Không retry 401/403. Trong `/mobile`, dùng phiên của app chủ, không đóng gói khóa hay bảng ánh xạ. Giữ byte ký và hai chế độ Integrity theo SDK-02.
- [x] Bàn giao hướng dẫn kết nối gồm đăng ký nguồn, cấp quyền tối thiểu, tính permission và scope tại backend, đồng bộ người và đơn vị, tạo phiên, lấy kết quả, thu hồi quyền và xoay khóa. Cài cùng tệp `.tgz` vào Attendance, LMS Deno và backend mẫu Node.js độc lập. Không import source monorepo trong mẫu.

[Hướng dẫn và lệnh kiểm tra](../docs/integration/permissions-v2.md). Cùng gói cài độc lập đã chạy fixture Attendance, kiểm tra kiểu ứng dụng mobile và gọi NestJS từ Node.js và Deno. Deno dùng SQLite và bộ chuyển đổi của demo LMS trong bản sao tạm. Kiểm thử toàn ứng dụng và Android thuộc bước phát hành SDK-06.

| Kịch bản nghiệm thu | Ánh xạ mẫu | Kết quả cần chứng minh |
|---|---|---|
| LMS | Giảng viên quản lý lớp, trợ giảng chỉ đọc phiên được giao | Tạo phiên, đồng bộ roster, điểm danh, chốt và đọc kết quả. Trợ giảng không hủy được phiên |
| HRM mẫu không có role | Backend cấp trực tiếp quyền xem báo cáo theo đơn vị và tự điểm danh | Tái sử dụng API phiên và bản ghi, không cần role hoặc endpoint riêng |
| Hai nguồn cùng mã `U01` và phiên `S01` | Khóa A và B riêng | Kết quả độc lập kể cả khi gọi lại. Khóa A không đọc, hủy, ghi hoặc thống kê dữ liệu B. Thu hồi A không ảnh hưởng B |

**Đạt khi** chạy SDK-04/05, test giả mạo header, sai nguồn, khóa hết hiệu lực, thiếu quyền một trong hai phía và truy cập chéo lớp đều đạt. Có log audit phân biệt ứng dụng với người được đại diện.

## PERM-06 · Kiểm thử, dọn cơ chế cũ và phát hành

[Biên bản, checksum và điều kiện chuyển phiên bản](perm-06.md). Đã kiểm thử bản mới nhất trên localhost ngày 19/12/2026. Không có production.

- [x] Test Core theo permission, phạm vi, nguồn và trạng thái, không dùng tên role. Test adapter riêng với ba role seed, nhiều role và role tùy chỉnh. So sánh kết quả cùng quyền từ Attendance, LMS và HRM. Kiểm tra giả mạo role, thiếu quyền, thu hồi giữa hai request, truy vấn phân trang, cập nhật đồng thời và tổng hợp trên DB thật.
- [x] Rà fixture, seed, benchmark, demo, dev console, OpenAPI, CI, env mẫu và tài liệu. Xóa guard, enum, claim và nhánh quyết định cũ. CI kiểm tra Core không import module RBAC, SDK không export kiểu role và hợp đồng Core không có trường role. Giữ migration lịch sử và RBAC riêng của adapter.
- [x] Ở gốc repo chạy `pnpm build`, `pnpm test:sdk`, các suite server, PostgreSQL, e2e, dashboard và mobile theo CI. Chạy SDK-06 trên Android thật và mẫu cài ngoài workspace. So sánh OpenAPI, p95, tỷ lệ lỗi và số truy vấn khi check-in với PERM-00 cùng cấu hình tải. Trung vị p95 tăng 17,4% sau tối ưu, cần đo lại trên máy ổn định.
- [x] Ghi SHA gốc, thay đổi chưa commit, phiên bản SDK, checksum, kết quả, giới hạn và bằng chứng từ hai nguồn. Kiểm tra từ chối truy cập chéo nguồn và thu hồi quyền.
- [x] Diễn tập trên localhost với DB và Redis tách biệt. Kiểm tra API, worker, SDK và client, đối soát phiên Android, thử chuyển bản cũ → mới → cũ trước khi mở ghi. Quy trình xử lý dữ liệu thật được giữ trong biên bản để tham khảo.

## Thứ tự thực hiện và ước lượng

| Mốc | Phụ thuộc | Công dự kiến cho một người có Codex hỗ trợ |
|---|---|---|
| PERM-00/01 | Có hai mốc code để so sánh | 3–5 giờ |
| PERM-02 | Chốt hợp đồng | 3–5 giờ |
| PERM-03 | Có schema và fixture | 5–8 giờ |
| PERM-04 | RBAC tại adapter và UI sau PERM-01, nối API sau PERM-03 | 4–7 giờ |
| PERM-05 | Chốt giao thức SDK-02, dùng chung kiểm tra PERM-03 | 5–9 giờ |
| PERM-06 | Hai client và hai nguồn đã nối thật | 4–6 giờ |

Tổng sơ bộ **24–40 giờ công** với DB mới, đã có môi trường thử và các phần SDK nền sẵn sàng. Chốt lại sau PERM-00. Phần tăng so với ước lượng 17–30 giờ là tách nguồn trên cùng dịch vụ, quản lý khóa độc lập và kiểm chứng bằng backend thứ hai. Không tính xây sản phẩm HRM, hoàn thành toàn bộ SDK nền hoặc chờ thiết bị và thông tin xác thực bên ngoài.
