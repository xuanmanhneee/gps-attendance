# LMS-03 · Demo tích hợp Attendance

Cập nhật 18/12/2026 trên `integration/lms`. Standalone là sản phẩm chính. Phần LMS dành khoảng 3–5 phút để chứng minh một hệ thống bên ngoài dùng được Attendance từ tài khoản sẵn có và sử dụng kết quả thật để tính chuyên cần.

## Kịch bản báo cáo

| Thời lượng dự kiến | Thao tác | Điều cần thấy |
|---|---|---|
| 30 giây | Mở lớp INT101 bằng `gv001` | Giảng viên chỉ thấy lớp mình phụ trách. Lớp đã có sinh viên `sv001`. |
| 1 phút | Tạo một phiên từ lớp, chọn tòa nhà tại nơi demo và số tiết | Phiên có externalId, đồng bộ thành công, đúng sĩ số. Không nhập lại danh sách ở Attendance. |
| 1 phút | Dùng tài khoản LMS `sv001` trên Android, mở đúng phiên và điểm danh trong vùng | Attendance trả `VALID`. Tải lại báo cáo lớp, mở chi tiết sinh viên và kiểm tra trạng thái có mặt hoặc muộn của chính buổi đó. |
| 1 phút | Mở buổi đã chốt từ trước của cùng lớp, đối chiếu web và mobile | Thấy trạng thái từng buổi, số buổi hợp lệ, tỷ lệ và điểm đề xuất. Buổi đang mở chưa tác động điểm. |

Nếu cần giải thích kiến trúc, chỉ đường đi **LMS → adapter → Attendance → báo cáo LMS**. LMS giữ dữ liệu học vụ và phiên đăng nhập. Attendance xử lý điểm danh. Chỉ backend LMS giữ API key. Không cần tài khoản Attendance thứ hai, truy cập chéo DB hay mở màn quản trị khi trình diễn.

## Phần còn lại, theo thứ tự ưu tiên

### D1 · Xác nhận một lượt điểm danh thật trên điện thoại

- [x] Dùng bản Android native có AttendanceKey. Đặt `EXPO_PUBLIC_API_URL` trỏ tới LMS API, kiểm tra đăng nhập, danh sách phiên, challenge, chữ ký và kết quả A09–A11. Expo Go thiếu module ký. Kiểm tra thiết bị trước ngày báo cáo và ghi lại chế độ Integrity thực tế.
- [x] Dùng tòa nhà có tọa độ đúng nơi trình diễn. Kiểm tra quyền vị trí và chính sách thiết bị. Nếu trả `ACTION_REQUIRED`, ghi lại nguyên nhân và chỉ bổ sung bước bắt buộc còn thiếu để có một lượt hợp lệ. [Home mobile](../demo/lms/mobile-client/src/app/%28tabs%29/home.tsx) hiện chưa truyền QR khi check-in. Không giả thành công hay hạ chính sách để qua demo.
- [x] Dùng báo cáo lớp hiện có để kiểm tra kết quả sau khi tải lại. Nếu web chưa thấy đúng trạng thái, sửa đường đọc live trước khi làm thêm giao diện. Không yêu cầu realtime.

Đã thử ngày 18/12/2026 trên Android thật qua ADB với LMS và Attendance chạy riêng ở localhost, `INTEGRITY_MODE=off`. Phiên INT101 đồng bộ 6 sinh viên. SV001 lấy challenge, ký bằng AttendanceKey và nhận `VALID`. Sau khi tải lại, điện thoại hiện đã điểm danh và API báo cáo qua web của GV001 trả `present`. Điểm chuyên cần vẫn là `null` khi phiên chưa chốt. Trước buổi báo cáo cần chọn lại vị trí tại địa điểm trình diễn.

### D2 · Chuẩn bị kết quả đã chốt

- [x] Chuẩn bị một buổi thật từ trước, có ít nhất một người điểm danh và một người vắng. Dùng DB demo riêng. Không dùng fixture test, chỉnh giờ hệ thống hoặc ghi trực tiếp bảng điểm danh.
- [x] Sau khi đóng, chờ hết [cửa sổ duyệt 10 phút](../packages/shared/src/types/attendance/attendance-record.types.ts) và xử lý lưu kết quả. Xác nhận trạng thái đã chốt ở A05, A06 và B01 trước giờ demo. [Chi tiết phiên](../server/src/integration/integration.service.ts) đọc `finalizedAt`, [Analytics](../server/src/integration/integration-analytics.service.ts) xét thời hạn và `flushedAt`. Nếu chúng lệch nhau sau khi xử lý xong, phải đối soát trước khi dùng số liệu.
- [x] Đối chiếu cùng sinh viên trên web và mobile. Tỷ lệ bằng số buổi có mặt hoặc muộn chia cho số buổi đã chốt thuộc danh sách của sinh viên sau khi trừ buổi có phép. Để trống khi mẫu số bằng 0. Chọn sinh viên chưa nhập điểm tay để thấy điểm đề xuất.

Đã thử trên phiên D1 - INT101 ngày 18/12/2026. Phiên tự đóng lúc 19:53:35. Trong 10 phút duyệt, tỷ lệ và điểm đều trống. Lúc 20:03:58, A05 và A06 cùng trả `finalized=true`, B01 có 1 buổi đã chốt và 0 buổi chờ. Web và API mobile khớp 6/6, không có điểm tay. SV001 có mặt (100%, 10 điểm), SV002–SV006 vắng (0%, 0 điểm). Đã kiểm tra trên giao diện giảng viên và điện thoại SV001.

- [x] Đã chuẩn bị buổi thật `D3 - INT101` trên bộ volume riêng `gps-lms-private`. Giữ nguyên cả ba volume khi chạy lại theo [hướng dẫn](../demo/lms/README.md). Buổi D1 chỉ nằm trong môi trường tạm.

### D3 · Chạy thử và bàn giao

- [x] Chạy kịch bản trên Android qua USB và web cục bộ. Kiểm tra quyền, hàng đợi, kết quả trực tiếp và đã chốt. Chỉ kiểm tra tải trang đăng nhập và từ chối API ẩn danh trên tunnel.
- [ ] Nếu trình diễn qua Internet, giới hạn truy cập cả web và API trước khi dùng tài khoản mẫu. Không đưa bộ dữ liệu GPS riêng lên tunnel.
- [x] Ghi lại bản chạy, cấu hình không chứa bí mật, cách khởi động lại và video ngắn của lượt thành công. Nếu mất mạng hoặc thiếu điện thoại, dùng video cùng báo cáo đã chốt và nói rõ đây là lượt đã ghi trước. Nếu chưa từng chạy thành công, chỉ công bố phần đã kiểm chứng.

Ngày 18/12/2026, bản thử `integration/lms` trên nền `77f488e` có thay đổi chưa commit. Trên môi trường tạm, GV001 tạo phiên mới từ web, SV001 điểm danh trên máy thật. Khi buổi mới còn mở, tỷ lệ vẫn là 100% trên một buổi đã chốt. Trên bộ dữ liệu lâu dài, đã tạo buổi mới qua API LMS, quay lượt điểm danh Android và kết quả sau chốt vào `LMS-D3-INT101.mp4` lưu ngoài Git. Hệ thống tự chốt sau khi tạo lại cả bốn container trong thời gian duyệt. Sau lần khởi động lại tiếp theo, A05, A06, B01 và điểm web/mobile vẫn khớp 6/6. SV001 có mặt và được 10 điểm, SV002–SV006 vắng và được 0 điểm. GV002 nhận 403 trên cả danh sách phiên lẫn báo cáo, hàng đợi trống, email mô phỏng, Integrity tắt. Khi đổi nơi báo cáo, chọn tòa nhà tại địa điểm mới cho phiên trực tiếp.

**Điều kiện dừng.** D1–D3 đạt thì đóng phạm vi LMS cho báo cáo. Chỉ sửa lỗi làm sai dữ liệu, sai quyền hoặc cản trở kịch bản. Không cần triển khai trọn M3–M6.

## Phần để sau

- **M3** giữ tạo phiên từ lớp và xem kết quả. Hoãn xếp lịch phức tạp, đổi phòng, bản đồ, thay roster phiên hẹn, đóng sớm và hiệu chỉnh.
- **M4** giữ đăng nhập, xem phiên, GPS và check-in. Trình diễn QR, duyệt, quản lý thiết bị và xử lý rủi ro ở Standalone. Chỉ nối thêm nếu D1 chứng minh đó là phụ thuộc bắt buộc.
- **M5** giữ điểm đề xuất và chi tiết từng buổi. Hoãn quy trình công bố, khóa điểm, phúc khảo, cấm thi, gửi thư và đính chính. Không cần trình diễn CSV, điểm danh chung hoặc quản trị học vụ.
- **M6** thu gọn thành D3. Hoãn kiểm thử toàn ma trận, chuyển nền tảng và mở thêm API B02–B05. Các tính năng đã có vẫn giữ nguyên.

## Kết quả triển khai M0–M2

- Kiểm thử bằng [Deno](../demo/lms/src/http/lms-router.test.ts) và [Jest](../server/test/integration/integration-analytics.spec.ts). Đã chạy HTTP với Attendance, PostgreSQL, Redis và SQLite cho 12 người, gồm đối soát sau khi mô phỏng thời gian chốt.
- B01 đã có trong [OpenAPI](../docs/integration/integration-openapi.yaml). Demo dùng một API key và một tiến trình LMS. Danh sách phiên được chụp khi gửi lệnh tạo, kể cả phiên hẹn trước. Không đổi danh sách giữa lúc trình diễn.
- Kiểm thử phục hồi mất phản hồi sử dụng gateway giả lập và SQLite thật. Đã thử đăng nhập web và đọc dữ liệu qua API mobile. Chưa xác nhận check-in bằng thiết bị thật.


<details>
<summary>Tham khảo kỹ thuật · ma trận đầy đủ và lịch sử M0–M2, ngoài checklist D1–D3</summary>

## Ma trận API tham khảo

Theo [ranh giới tích hợp](../docs/conventions/integration-boundary.md), LMS web/mobile đăng nhập LMS. Adapter server gọi các đường dẫn dưới `/v1/integration` bằng service key. LMS kiểm tra quyền và tự xác định actor từ session. Attendance kiểm tra service, external reference, actor phù hợp và trạng thái nghiệp vụ. Không chuyển JWT LMS, không yêu cầu nhập JWT Attendance, không đọc chéo DB. Các đường dẫn dưới đây đều tính từ tiền tố trên trừ khi ghi rõ `/v0`.

### 11 thao tác A01–A11 ngoài Analytics B01 đã có trong [OpenAPI](../docs/integration/integration-openapi.yaml)

“Có” nghĩa là đã thấy đường gọi trong code. Nghiệm thu từng hàng với gateway thật và cả tình huống thất bại.

| Mã | API có sẵn | Nơi dùng và điều kiện đạt |
|---|---|---|
| A01 | PUT /units | Admin sửa cây đơn vị. Cha trước con, đổi tên giữ mã, thiếu cha báo lỗi riêng, gửi lại không nhân đôi. |
| A02 | PUT /users | Đồng bộ hồ sơ, chuyển đơn vị. lecturer → organizer, student → participant, bỏ admin. Khóa tài khoản phải chặn ngay tại LMS. |
| A03 | PUT /tags | Mỗi lớp học phần một mã tag ổn định. Thêm/bớt đúng người, phân công lại có quy tắc và giữ nguyên lịch sử phiên cũ. |
| A04 | POST /sessions | Tạo theo lớp, theo lịch và phiên tự chọn. Snapshot người, giờ, GPS, bán kính. Cùng externalId và payload tạo đúng một phiên, payload khác trả conflict. |
| A05 | GET /sessions/{externalId} | Đối chiếu trạng thái, số người và cờ finalized sau tạo, sau timeout, sau đóng. |
| A06 | GET /sessions/{externalId}/records | Đối chiếu roster và chi tiết từng người, CSV. Chỉ dùng kết quả đã chốt cho học vụ. Thiếu dữ liệu phải báo cần đối soát. |
| A07 | POST /sessions/{externalId}/cancel | Hủy đúng quyền, lặp an toàn, chờ xác nhận trước khi cập nhật LMS, loại buổi hủy khỏi điểm và thông báo. |
| A08 | GET /mobile/users/me | Kiểm tra ánh xạ sinh viên bằng mã từ session. Hồ sơ học vụ do LMS quản lý. |
| A09 | GET /mobile/attendance-sessions/me | Hiện có danh sách cơ bản. Bổ sung truyền và kiểm tra scope current/history/calendar/report, khoảng ngày và phân trang. |
| A10 | POST /mobile/attendance/challenge | Lấy đúng userId và nonce theo phiên trước khi ký. Nonce cũ, sai người hoặc sai phiên bị từ chối. |
| A11 | POST /mobile/attendance/check-in | GPS, độ chính xác, chữ ký thiết bị, integrity, QR, requestReview. Hiện đúng VALID, ACTION_REQUIRED, REVIEW, REJECTED và xử lý mất mạng sau gửi. |

### Năng lực cần bổ sung hoặc quyết định nơi vận hành

Các API `/v0` là đối chiếu nghiệp vụ của Attendance, có guard JWT riêng. Tên dưới đây là đề xuất cho cổng tích hợp, không cho phép proxy tự do. Tái sử dụng domain service, DTO hợp lệ và mã lỗi hiện hành. Cập nhật OpenAPI, adapter, test hợp đồng và màn dùng trong cùng thay đổi.

| Mã | Năng lực gốc | Đường nối dự kiến và kết quả |
|---|---|---|
| B01 | Analytics POST /v0/attendance/analytics/query | Đã có POST /analytics/query. Nhận danh sách externalId có giới hạn, ánh xạ sang sessionId thuộc tích hợp, bắt buộc giới hạn phiên trước tổng hợp. Dùng AnalyticsService và cùng quy tắc validation, phân quyền, phân trang. Trả khóa ngoài để nối đúng buổi. Không cho caller truyền role, creatorId hay mở rộng phạm vi bằng bộ lọc. |
| B02 | Phiên, criteria, live, sửa, close, QR | Bổ sung GET /sessions/{externalId}/live, /criteria, /qr, PATCH phiên và /close. Chi tiết và roster theo quyền. QR không cache, tự làm mới. Sửa lịch tôn trọng khóa roster. Danh sách, lọc theo giảng viên và địa điểm lấy từ LMS rồi đối chiếu trạng thái A05. |
| B03 | Reviews, history, sửa records | GET /sessions/{externalId}/reviews, PATCH /sessions/{externalId}/reviews/{userCode}, GET /reviews/history, PATCH /sessions/{externalId}/records/{userCode}. Kiểm tra actor, thành viên, reviewId, lý do và thời hạn. Giữ audit trước/sau. |
| B04 | Thông báo phiên và lịch sử cá nhân | GET /mobile/attendance-sessions/notices, PATCH thông báo đã đọc theo phiên bản. Gộp với thông báo LMS bằng khóa sự kiện, giữ trạng thái đọc riêng từng sinh viên. |
| B05 | Thiết bị | Ánh xạ các thao tác /v0/devices gồm challenge, register, me, requests, tạo/hủy yêu cầu nếu chính sách thiết bị bật. Kiểm tra đổi máy, máy bị thu hồi, dùng chung, minh chứng không hợp lệ. Quyết định duyệt và trust thuộc quản trị Attendance. |
| B06 | Audit, risk flags, admin devices, operations, health | Trang tích hợp LMS hiển thị tình trạng kết nối và lỗi đồng bộ đã lọc. Điều tra chi tiết, duyệt thiết bị, xử lý cờ và vận hành trên dashboard Attendance có phân quyền. Nếu cần xem trong LMS, thêm quyền đọc giới hạn theo externalId, không cấp admin Attendance cho admin LMS. |
| B07 | Auth, accounts, users, units, tags, places | LMS dùng auth, hồ sơ, danh mục, địa điểm của mình. A01–A03 đồng bộ dữ liệu dùng chung. Không phát tài khoản Attendance song song. Ghi rõ hành vi khi ngừng hoạt động, đổi giảng viên và bỏ sinh viên khỏi lớp. |

**Nếu mở rộng thành sản phẩm.** Lập test đối chiếu method + path của controller integration, OpenAPI và adapter. Mỗi route có ca thành công, sai quyền và lỗi đầu vào. Mỗi năng lực Attendance mới phải có nơi sử dụng hoặc lý do để lại ở Attendance. Không phục hồi GET statistics hay giữ hai đường tổng hợp.

## Các mốc đã triển khai

### M0 · Chặn sai dữ liệu và khóa quyền trước khi mở rộng

- [x] Tách dữ liệu minh họa vào fixture test. Khi nguồn chưa sẵn sàng, hiển thị “Chưa có dữ liệu thật”, chặn tính điểm tự động, kết luận cấm thi và gửi email. Rà những điểm/cảnh báo đã lưu từ mock, đánh dấu cần xác minh, không tự xóa hoặc ghi đè điểm nhập tay.
- [x] Tại router LMS, tra externalId về phiên và lớp hoặc người tạo phiên tự chọn. Kiểm tra quyền trước khi đọc, sửa, hủy, duyệt, xuất file hay retry. Giảng viên chỉ tác động phiên được giao. Admin LMS không mặc nhiên có quyền quyết định thay giảng viên. Sinh viên chỉ đọc bản thân.
- [x] Chuẩn hóa lỗi ApiResponse, hạn phiên đăng nhập, refresh, logout, thu hồi khi khóa/đổi quyền. Ràng buộc API key với phạm vi tích hợp. Không log token, QR, chữ ký hoặc vị trí thô.
- **Đạt khi** hai giảng viên khác lớp và hai sinh viên không xem được dữ liệu của nhau, kể cả qua mã phiên. Tắt Attendance không phát sinh cảnh báo hoặc điểm giả.

### M1 · Dữ liệu học vụ và đồng bộ đáng tin cậy

- [x] Admin quản lý tài khoản, hoạt động/khóa, đặt lại mật khẩu, đơn vị, học kỳ, môn, tín chỉ, lớp học phần, giảng viên và sức chứa. Phân biệt mã môn với mã lớp theo kỳ. Kiểm tra trùng mã, cây đơn vị có chu trình, sửa/xóa dữ liệu đang được tham chiếu.
- [x] Hoàn thiện thêm, rút, chuyển lớp và nhập roster theo lô. Xem trước thêm/bỏ/trùng/mã sai, xác nhận thay đổi, lưu hiệu lực và lịch sử. Kiểm tra quyền với lớp đã kết thúc. Một sinh viên học nhiều lớp không bị đồng bộ trùng.
- [x] Ghi thay đổi và việc cần đồng bộ trong cùng transaction SQLite theo [thiết kế outbox](../demo/lms/spec/target/06-attendance-integration.md). Xử lý A01 → A02 → A03 → A04 theo quan hệ phụ thuộc. Lưu payload snapshot, externalId, phiên bản, trạng thái, lần thử, lỗi và thời điểm retry. Phân biệt lỗi dữ liệu với timeout/429/5xx. Khi mất phản hồi tạo phiên, đối soát A05 trước khi thử lại.
- [x] Trang tích hợp cho admin xem việc chờ/lỗi, lọc và thử lại. Giảng viên thấy trạng thái phiên của mình. Tránh đồng bộ lại toàn bộ sinh viên mỗi lần mở buổi.
- **Đạt khi** ngắt Attendance giữa lúc nhập lớp, khởi động lại LMS, khôi phục kết nối. Dữ liệu vẫn còn, xử lý hết hàng chờ và không tạo trùng tag hoặc phiên.

### M2 · Báo cáo thật trước khi mở lại điểm và cảnh báo

- [x] Triển khai B01 cho báo cáo lớp, dùng A05–A06 làm chi tiết và đối soát. LMS tự chọn externalId từ buổi thuộc lớp, kiểm tra cả phiên thiếu liên kết và chưa đồng bộ. Một lớp trống không được biến thành truy vấn toàn hệ thống. Phiên tự chọn ngoài lớp không vào bảng điểm.
- [x] Dùng scope all cho theo dõi, finalized cho học vụ. Chia theo giới hạn 100 mã mỗi bộ lọc in, đọc đến hết hasMore, tối đa 500 dòng/trang, tôn trọng giới hạn live. Nhóm theo phiên và mã người, cộng số đếm rồi tính tỷ lệ. Không lấy trung bình các tỷ lệ trang. Giữ mốc asOf và phát hiện kết quả thiếu hoặc bị thay đổi giữa các lần đọc.
- [x] Theo [đặc tả báo cáo LMS](../demo/lms/spec/target/07-reporting.md), chỉ tính buổi sinh viên thuộc roster khi mở. Số buổi hợp lệ = số buổi đã chốt phải tham gia − số buổi có phép. Tỷ lệ LMS = 100 × (có mặt + muộn) / số buổi hợp lệ. Mẫu số 0 trả null. Tỷ lệ Attendance gốc vẫn dùng tổng lượt. Không thay công thức chung của Attendance.
- [x] Màn lớp, chi tiết sinh viên, lịch sử mobile, CSV và bảng điểm dùng cùng dữ liệu. Cho mở từ con số đến buổi và trạng thái. Hiện rõ chưa chốt, chưa có buổi, thiếu dữ liệu, lỗi đồng bộ và thời điểm cập nhật. Không quy thiếu record thành vắng.
- **Đạt khi** một sinh viên có 8 buổi có mặt, 2 muộn, 1 vắng, 1 có phép trả tỷ lệ LMS 90,9% và tỷ lệ Attendance 83,3%. Ca bổ sung gồm vào lớp muộn, toàn bộ có phép, >100 phiên, >500 dòng và thiếu một record.

</details>
