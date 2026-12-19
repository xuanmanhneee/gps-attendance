# SDK điểm danh dùng chung cho Standalone và LMS

Ngày 18/12/2026 · Đã đóng gói lõi SDK-01 · [Mốc kiểm thử SDK-00](sdk-00.md) · [Bản thử SDK-01](sdk-01.md)

## Kết quả cần bàn giao

[PERM-01](perm-01.md) đã chốt [OpenAPI phân quyền v2](../docs/integration/permissions-v2.openapi.yaml). SDK-04 dùng khóa kết nối riêng, chỉ dựng header `X-Attendance-Delegation` cho 9 thao tác đại diện. Ba endpoint đồng bộ chỉ nhận quyền máy chủ. Với hồ sơ tích hợp, Core trả code và fullname, backend đối tác thêm permission hiệu lực cho UI. Không suy ra danh sách quyền từ grant của một request.

Theo [kế hoạch phân quyền](phan-quyen-sdk.md), SDK-00/01 vẫn là mốc so sánh. SDK-02 giữ giao thức bằng chứng thiết bị. Tách thay đổi JWT, hồ sơ và API tích hợp sang phiên bản mới theo PERM-01, kiểm thử SDK-03 với PERM-04, SDK-04/05 với PERM-05 và chỉ phát hành SDK-06 khi PERM-06 đạt. Các đường dẫn v1 bên dưới mô tả nguồn cần chuyển.

Attendance Core và SDK chỉ dùng permission và phạm vi dữ liệu. Standalone Adapter quản lý role mặc định. LMS tự ánh xạ quyền lớp, HRM mẫu cấp quyền trực tiếp. Backend tính quyền từ phiên tin cậy cho mỗi lần gọi. Không gửi role hoặc bảng ánh xạ vào Core, không để app tự khai quyền.

Một gói `@gps-attendance/sdk` có phiên bản, cài từ cùng một tệp `.tgz` vào app và backend trường. Bản đầu nhắm tới Expo/React Native Android, Node.js và Deno theo các ứng dụng hiện có. Trường giữ đăng nhập, giao diện, phân quyền học vụ và dữ liệu lớp. SDK cung cấp phần tích hợp để trường không phải chép Kotlin, tự viết lại quy trình ký, xử lý challenge hay tự ghép từng request đến Attendance.

Standalone là ứng dụng dùng SDK đầu tiên. LMS là phép thử độc lập với tài khoản trường. Một app mẫu trống nằm ngoài workspace là phép thử cài đặt. Chỉ phát hành sau khi cả ba chạy được với cùng bản đóng gói.

**Đơn vị triển khai.** Cài SDK vào hai tiến trình phù hợp. Vẫn cần Attendance Service chạy riêng với NestJS, PostgreSQL, Redis và các job hiện có. Trường có thể tự vận hành dịch vụ. Cài npm chưa đủ để cấu hình quyền Android, mã ứng dụng, khóa ký bản phát hành, dự án Google và thông tin xác thực backend. Không đưa khóa tích hợp, khóa QR hay thông tin tài khoản dịch vụ Google vào app.

## Mốc xuất phát và cách làm việc giữa hai nhánh

| Nguồn | Phần cần giữ và kiểm tra |
|---|---|
| `standalone@620d425` | [SDK hiện tại](../packages/attendance-client/src/index.ts), [shared](../packages/shared/src/index.ts), [mobile](../client/mobile-client/src/api/attendance.api.ts), dashboard, API JWT, [CI](../.github/workflows/attendance.yml) |
| `integration/lms@dfaaeb7` | `server/src/integration`, `demo/lms/src/integration`, hai client LMS, checklist D1–D3 trong `plans/lms-03-completion-and-attendance.md` |
| Khoảng cách | Hai package private. Client trỏ vào TypeScript và phụ thuộc `workspace:*`. Mobile LMS dùng alias về source. Hai app có bản riêng của GPS, định danh, AttendanceKey và Integrity. Backend LMS tự viết HTTP client và proxy. API tích hợp chỉ có trên nhánh LMS ở hai mốc này. |

- [x] Khi bắt đầu, ghi lại SHA thực tế, lockfile, cấu hình thử đã ẩn bí mật và thay đổi chưa commit. Dùng checkout sạch cho từng mốc. Không gộp thay đổi auth, benchmark hay dữ liệu demo đang làm dở vào việc đóng gói.
- [ ] Làm phần chung trên nhánh `feature/attendance-sdk` từ Standalone. Đồng bộ từng mốc đã xanh sang nhánh thử dựa trên `integration/lms`. Chạy lại bộ kiểm thử của cả hai trước khi nhận thay đổi. Giữ một nguồn SDK, không sửa song song hai bản.
- [ ] Trước khi đồng bộ, đối chiếu chênh lệch `packages/shared`, analytics, kiểm tra quyền và Integrity. Giữ các bổ sung tích hợp khi hợp nhất. Đưa phần hợp đồng cần cho SDK về nguồn chung trước khi triển khai client tương ứng.
- [ ] Phát hành kèm định danh image Attendance Service **có** `/v2/integration` đã kiểm thử. Bản Standalone dùng JWT vẫn chạy độc lập khi không có API tích hợp hoặc API key. Không mở thêm route theo mặc định trên các máy đang vận hành.

## Biên giới của một package

| Đường import dự kiến | Phần đưa vào | Phần ứng dụng hoặc dịch vụ giữ |
|---|---|---|
| `@gps-attendance/sdk/core` | Contract cần cho tích hợp, mã lỗi, HTTP, tạo nội dung ký, `createAttendanceClient`, trạng thái và điều kiện check-in | App quản lý phiên đăng nhập, lựa chọn giao diện, thông báo và bản dịch |
| `@gps-attendance/sdk/mobile` | Adapter Expo Android cho quyền vị trí, mẫu GPS và cờ mock, thiết bị, lưu ID, AttendanceKey, ký, Play Integrity, luồng gửi QR và yêu cầu duyệt | App cấp HTTP đã xác thực, vòng đời đăng nhập, cấu hình công khai, giao diện camera và điều hướng. Cung cấp ví dụ nối camera hiện có |
| `@gps-attendance/sdk/server` | Client gọi API tích hợp, xử lý lỗi, timeout, chuyển tiếp theo danh sách route cho phép, truyền chủ thể và quyền được ủy quyền theo PERM-01 | Backend trường kiểm tra phiên, tính quyền từ chính sách và phạm vi lớp, outbox, đối soát, tính điểm. Attendance Service quyết định hợp lệ, chống gian lận, ghi nhận, duyệt và tổng hợp |

NestJS và dashboard Standalone tiếp tục dùng contract cùng nguồn với SDK. Không buộc server tự gọi HTTP vào chính nó. Giữ `packages/shared` là nguồn nội bộ cho các contract hiện có, chỉ xuất tập cần thiết. Không kéo quản trị tài khoản, Prisma, Redis hoặc logic học vụ vào gói. Không đổi schema, Redis key, tên job, API công khai hay chính sách chấm điểm trong đợt này.

## Thứ tự triển khai

### SDK-00 · Ghi nhận hành vi trước khi di chuyển

- [x] Chạy build, typecheck, kiểm thử tự động và ghi nhận OpenAPI của hai SHA gốc. Chạy lại test client sau khi bổ sung ba ca hồi quy trên cả hai bản.
- [ ] Xác minh tại thiết bị trước khi chuyển adapter. Tách kết quả trên máy thật khỏi các bài test dùng fixture trong [biên bản SDK-00](sdk-00.md).

- [ ] Lập bảng từng caller → API → fixture → test cho cả hai nhánh. Rà import tĩnh, động, alias, Metro, TypeScript references, Dockerfile, workflow, test mock, app config và cấu hình Expo autolinking. Ghi rõ chức năng chỉ có ở một ứng dụng.
- [ ] Chạy bộ kiểm tra ở cuối tài liệu trên bản gốc. Lưu kết quả, OpenAPI từng nhánh, request/response mẫu đã ẩn dữ liệu, số lượt ghi, trạng thái sau chốt và mốc hiệu năng. Phân biệt lỗi có sẵn với hồi quy mới. 14 test client đã qua khi khảo sát chỉ là một phần mốc gốc.
- [ ] Bổ sung test mô tả hành vi còn thiếu trước khi di chuyển. Dùng DB/Redis thử riêng và dữ liệu tái lập được. Mỗi lượt so sánh dùng challenge mới và phiên tương đương. Không gửi song song hai lần điểm danh thật để so sánh.

**Đạt khi** có thể chạy lại cùng tập tình huống trên bản cũ và bản mới, biết trường nào thay đổi theo thời gian và trường nào phải khớp tuyệt đối.

### SDK-01 · Đóng gói lõi và giữ tương thích

- [x] Phát triển từ `packages/attendance-client`. Giữ API client hiện có qua export tương thích trong thời gian chuyển caller. Xây artifact SDK từ cùng mã và phần shared được sử dụng. Không tạo bản sao thủ công của type hay mã lỗi.
- [x] Tách đồ thị import ba entry point. Xuất JS và khai báo TypeScript dùng được từ môi trường đích. Kiểm tra resolve trên Node, Deno, Metro và Vite. Đặt thư viện native phụ thuộc nền tảng ở peer phù hợp, ghi phiên bản đã thử. Import core/server không khởi tạo Expo hay yêu cầu cài React Native.
- [x] Cập nhật build, watch, clean, CI và lockfile. Giữ tên package nội bộ và Docker build context hiện có. Kiểm tra gói nén có JS, khai báo kiểu, mã Android, cấu hình module và hướng dẫn. Không để alias nội bộ, `workspace:*`, import từ package private, file môi trường hay fixture lọt vào artifact phát hành.
- [x] Cài thử tệp nén trong thư mục trống bên ngoài repo, không kế thừa node_modules, tsconfig hoặc Metro của dự án. Kiểm tra từ cả JavaScript và TypeScript. Thử build Android tối thiểu ngay ở bước này để phát hiện lỗi autolinking sớm.

**Đạt khi** chạy được test client qua API cũ và API mới, app mẫu nhận đúng một module AttendanceKey, backend mẫu import được khi không cài Expo.

### SDK-02 · Cố định giao thức trước khi gom adapter

- [ ] Lập bộ dữ liệu kiểm thử cố định cho `deviceProofMessage`, nonce, user, phiên, tọa độ, thời gian, sai số, cờ mock, thiết bị và public key. Đối chiếu byte được ký, hash và kết quả verify thay vì so sánh chữ ký ECDSA sinh ngẫu nhiên.
- [ ] Giữ đúng hai cách đang có. Standalone dùng nonce cho Play Integrity. Luồng LMS có `bindPayload` dùng SHA-256 của `serializeCheckInIntegrityInput` phiên bản 2. Xác định cách chọn theo hợp đồng endpoint đã cấu hình, đối chiếu encoding trên Android và server. Test chéo sai chế độ phải bị phát hiện khi bật xác minh. Không tự thử lại với chế độ yếu hơn.
- [ ] Trong phạm vi giao thức bằng chứng thiết bị, kiểm tra cả app cũ với server mới và app mới với server đang chạy cho từng đường tích hợp. Giữ `ApiResponse<T>`, HTTP status, code, thứ tự lý do nếu UI phụ thuộc, tên schema và operationId. Tách mọi thay đổi giao thức bắt buộc sang kế hoạch nâng phiên bản riêng.

**Đạt khi** server xác minh đúng bằng chứng hợp lệ của từng app, phát hiện dữ liệu sai và không cần tắt Integrity để chuyển SDK.

### SDK-03 · Chuyển mobile Standalone trước

- [ ] Di chuyển theo thứ tự đọc vị trí → thông tin thiết bị và lưu ID → module Kotlin và ký → provider Integrity. Sau mỗi bước, cho `client/mobile-client/src/api/attendance.api.ts` dùng adapter mới, chạy lại test tương ứng. Giữ điểm nối `getPublicKey`, `sessionVersion`, `prepareCheckIn`, metrics và cờ prefetch.
- [ ] Giữ tên module `AttendanceKey`, alias Keystore `gps-attendance-sign-v1`, khóa lưu `app_device_id`, vùng lưu và định dạng cũ. Gỡ đăng ký module cục bộ trong cùng thay đổi nối module từ gói. Cài đè APK cùng application ID và chứng thư, không xóa app. So sánh ID và fingerprint trước/sau trong từng app. Không chia sẻ khóa giữa hai app.
- [ ] Bảo toàn luồng đăng nhập và đăng ký thiết bị dùng chung bằng chứng, warm-up, refresh, logout, đổi tài khoản, rời màn hình, hủy camera, xin duyệt, retry và thông báo lỗi. Giữ công cụ giả lập của Dev Mode trong app thử. Không đóng gói nút ép kết quả hay token giả làm mặc định.
- [ ] Chạy lại Standalone trên Android thật với GPS, camera và Play Integrity. Kiểm tra bản thiếu module, từ chối quyền, thiết bị không hỗ trợ và mạng gián đoạn. Giữ hành vi lỗi rõ ràng khi không ký được.

**Đạt khi** app đã cài nâng cấp được, thiết bị tin cậy không bị coi là mới, luồng cũ và số lần gọi GPS/challenge vẫn khớp với mốc gốc.

### SDK-04 · Đóng gói client backend và chuyển LMS

- [ ] Từ `demo/lms/src/integration/attendance-client.ts` và `attendance.gateway.ts`, tách phần gọi HTTP và kiểu dữ liệu dùng chung. Nhận URL, thông tin xác thực và fetch qua cấu hình backend. Giữ cách phân biệt lỗi dữ liệu, 429, timeout và 5xx. Tránh retry lồng nhau giữa SDK và outbox.
- [ ] Đối chiếu controller thật với từng method khi chuyển từ `/v1/integration` sang `/v2/integration`. Phân biệt tác vụ máy chủ và thao tác thay mặt người dùng, không tự chuyển chế độ khi thiếu quyền. Bao phủ PUT units/users/tags, POST sessions, GET sessions/:externalId và records, POST cancel và analytics/query. Giữ externalId và cách đối soát khi mất phản hồi tạo phiên. Không hứa hỗ trợ các API chưa có.
- [ ] Tách phần chuyển tiếp của `mobile-attendance.integration.ts`. Chỉ chuyển GET users/me, GET attendance-sessions/me, POST attendance/challenge, POST attendance/check-in từ `/v0` sang `/v2/integration/mobile`. Dựng lại header từ khóa server và ngữ cảnh ủy quyền do backend tính lại theo PERM-01. Kiểm tra phân trang, body, status, lỗi, timeout và từ chối route lạ. Không tin mã người dùng hoặc API key do app gửi.
- [ ] Thay lớp gọi Attendance trong Deno bằng SDK. Giữ nguyên router, mapper, SQLite, outbox, kiểm tra quyền lớp và công thức điểm của trường. Kiểm tra Docker build và chạy khi không mount source từ monorepo.
- [ ] Giữ JWT Standalone với `User.id`, tách khỏi `Account.id` và mã người dùng trường. Sau chuyển đổi, SDK dùng permission và phạm vi dữ liệu theo PERM-05. Test từ chối truy cập chéo giữa hai lớp, hai người học, hai ứng dụng và người dùng bị khóa.

**Đạt khi** cùng gói chạy được từ Node và Deno, backend LMS qua test tích hợp với Attendance thật, lỗi mạng không tạo trùng phiên hoặc bản ghi.

### SDK-05 · Chuyển mobile LMS và kiểm tra hai sản phẩm

- [ ] Cài đúng artifact Standalone đã thử. Nối HTTP và vòng đời đăng nhập LMS, cấu hình đúng giao thức Integrity. Bỏ alias sang `../../../packages`, phụ thuộc Metro vào source và module native trùng sau khi kiểm tra không còn caller.
- [ ] Chạy D1–D3 trên dữ liệu thử tách biệt. Tạo phiên từ lớp, đồng bộ roster, điểm danh trên máy thật, xem kết quả trực tiếp, đợi chốt, đối chiếu từng sinh viên trên web và mobile. Buổi đang mở chưa thay đổi điểm. Thử khởi động lại và xác nhận hàng đợi, phân quyền, điểm tay và dữ liệu đã lưu.
- [ ] Kiểm tra cả hai dashboard. Chỉ thay các khai báo trùng bằng contract SDK khi hành vi thực sự giống nhau. Giữ giao diện và endpoint riêng của mỗi hệ thống. Không yêu cầu LMS triển khai thêm màn hình Standalone để hoàn thành chuyển đổi.

**Đạt khi** hai app chạy cùng phiên bản SDK, không còn hai bản triển khai GPS, ký hoặc Integrity có thể lệch nhau. Ghi riêng kết quả LMS chạy Integrity tắt và lần kiểm tra với Google thật.

### SDK-06 · Kiểm thử phát hành và bàn giao cho trường

- [ ] Tạo bản thử có phiên bản cố định. Ghi SHA mã nguồn, checksum tệp, danh sách file, peer dependencies, phiên bản Android/Expo/Node/Deno đã chạy và image server tương thích. Kiểm tra bundle mobile không chứa code server, khóa bí mật hay cấu hình dev.
- [ ] Bàn giao app Android tối thiểu và backend mẫu độc lập. Viết hướng dẫn cài gói, cấu hình native và Play Integrity theo package name của trường, nối đăng nhập, ánh xạ người dùng, đồng bộ lớp, tạo phiên, lấy kết quả, chẩn đoán lỗi và quay lui. Ghi rõ phần cần rebuild native. Dùng cùng gói với HRM mẫu không có role. Kiểm tra thu hồi quyền, từ chối quyền vượt giới hạn kết nối và truy cập chéo nguồn.
- [ ] Dùng môi trường sạch cài đúng tệp đã kiểm tra. Chạy một vòng từ tài khoản trường đến bản ghi đã chốt và thử ít nhất một ca từ chối. Không dùng symlink workspace, sao chép mã nguồn hoặc sửa tay nội dung node_modules.
- [ ] Chỉ gỡ đường import tương thích khi rà hết caller, fixture, ví dụ và pipeline ở cả hai nhánh. Giữ bản cũ để quay lui. Việc đưa lên registry là bước phân phối riêng sau nghiệm thu.

## Ma trận chống hồi quy

Với mỗi hàng, ghi phiên bản app, SDK, server, môi trường, dữ liệu đầu vào đã ẩn danh, kết quả gốc, kết quả mới và bằng chứng. So sánh cả phản hồi và tác động lưu trữ. Chỉ đánh dấu đạt khi chạy đúng môi trường yêu cầu.

| Nhóm | Tình huống tối thiểu | Điều phải giữ |
|---|---|---|
| Phiên và quyền | current/history/calendar/report, lọc thời gian, phân trang, chưa mở, đã đóng, hủy, ngoài roster, tài khoản khác | Đúng danh sách, trạng thái và quyền. Không lộ dữ liệu người khác |
| GPS | Trong/ngoài/giáp biên, sai số lớn, mẫu cũ, thời gian tương lai, mất quyền, GPS tắt, cờ mock | Khớp chính sách và lý do gốc. Phân biệt ép cờ thử với phát hiện mock từ Android |
| Bằng chứng | Thiếu, hết hạn, dùng lại hoặc sai chủ challenge, sai chữ ký, đổi payload, thiết bị bị chặn hoặc dùng chung | Đúng mã lỗi và trạng thái thiết bị. Không ghi có mặt sai |
| Integrity | off, mock hợp lệ, invalid, unavailable, Play thật theo từng cấu hình app | Phân biệt bỏ qua, không khả dụng và thất bại. Mock không thay bằng chứng xác minh Google. Không hạ chính sách khi lỗi |
| Tương tác | VALID, REJECTED, REVIEW, ACTION_REQUIRED với SCAN_QR hoặc MEET_ORGANIZER, QR sai/hết hạn, gửi yêu cầu duyệt, giới hạn lượt | Đúng hành động tiếp, lý do, trạng thái chờ và khóa. Không coi REVIEW là VALID |
| Đồng thời | Bấm đôi, quét lặp, timeout sau ghi, refresh, đổi tài khoản, thoát màn hình, đổi khóa khi đang chuẩn bị | Không gửi lại ngầm, không dùng nonce/GPS cũ hoặc hiển thị kết quả sang tài khoản khác |
| Vận hành | Tạo/sửa/hủy phiên, roster, duyệt, nhật ký, risk, flush Redis → PostgreSQL, restart, báo cáo trực tiếp và chốt | Đối soát số bản ghi, quyết định, thống kê, CSV nếu có và điểm LMS. Không làm mất dữ liệu đã chốt |
| Hiệu năng | Bật/tắt prefetch trên cùng máy, cùng mạng, cùng chế độ Integrity và số mẫu theo [bài đo cũ](fast-check-in-may-sach.md) | So sánh p50/p95 từ thao tác đến kết quả, số lần đọc GPS, challenge, ký, gọi API và tỷ lệ lỗi. Nếu chậm vượt dao động giữa các lần đo gốc, đo lại và xử lý trước phát hành |

## Kiểm tra tự động và điều kiện dừng

1. Chạy [workflow Attendance](../.github/workflows/attendance.yml) đầy đủ với PostgreSQL và Redis thử. Giữ build, typecheck, test token mobile, client, dashboard, Jest và e2e. Đổi đường dẫn CI cùng lúc đổi package. CI đang đặt Integrity off nên cần job riêng cho mock và biên bản thử Play thật.
2. Trên nhánh LMS, chạy `deno task check` và `deno task test` từ `demo/lms`, test tích hợp NestJS, build web, typecheck mobile, build Android và chạy D1–D3. Kiểm tra OpenAPI trước/sau trên cùng nhánh. Không dùng chênh lệch chức năng giữa hai nhánh làm chuẩn hồi quy.
3. Bổ sung job đóng gói một lần, dùng cùng tệp cho các bản thử. Kiểm tra import, type, native autolink, không phụ thuộc source nội bộ, nâng cấp tại chỗ và chạy từ bản cài sạch. Lưu kết quả theo phiên bản, không lưu token, chữ ký, khóa hoặc GPS thô.
4. Dừng phát hành nếu thiếu bằng chứng cho luồng bắt buộc, có thay đổi hành vi ngoài phạm vi, sai quyền, mất khóa, trùng bản ghi, sai điểm hoặc lỗi mới. Mục chưa thử ghi rõ là chưa xác minh.

## Triển khai từng bước và quay lui

| Mốc | Cách chuyển | Cách quay lui |
|---|---|---|
| Lõi và SDK | Mỗi mốc là thay đổi tách biệt có test, giữ call site cũ trong thời gian chuyển | Khôi phục import, phiên bản và lockfile đã kiểm tra. Build lại từ checkout sạch |
| Backend | Thử bộ client và server cùng phiên bản trên một lớp riêng. Khi chuyển hợp đồng quyền, triển khai và quay lui theo PERM-06 | Khôi phục image và cấu hình tương thích với app đang lưu hành. Giữ DB, Redis, outbox, job và khóa. Đối soát theo externalId trước khi gửi lại |
| Android | Phát hành nội bộ Standalone rồi LMS, kiểm tra nâng cấp tại chỗ trước khi mở rộng | Dùng mã nguồn bản tốt đã biết, build với versionCode cao hơn và cùng chứng thư. Không gỡ app, xóa dữ liệu hay chỉ cập nhật JS khi native đã đổi |
| Bàn giao | Ghim bản SDK, app và dịch vụ đã qua cùng ma trận. Lưu hướng dẫn phục hồi | Ngừng mở rộng, quay về tổ hợp đã thử tương thích. Kiểm tra lại đăng nhập, fingerprint, một phiên mới và các bản ghi cũ |

**Hoàn thành khi** có tệp cài độc lập, dịch vụ tương thích, ví dụ tích hợp, ma trận đã đối chiếu và một lần quay lui thành công. Bản đầu chưa cam kết iOS, Flutter, UI nhúng trọn màn hình hoặc đưa toàn bộ NestJS vào npm.
