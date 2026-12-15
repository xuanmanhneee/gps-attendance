# Kế hoạch triển khai GPS Attendance trên standalone

Ngày lập 15/12/2026. Mốc đối chiếu là `standalone` cục bộ ở `636c282` và `main` ở `ba50973`. [Lộ trình cũ](README.md) dùng để tra cứu. Các đầu việc dưới đây tính từ những gì `standalone` đã có.

## Phạm vi đã chốt

- Phát triển từ `standalone`. Tạo từng nhánh `feature/...` từ bản nền đã nhận các thay đổi trước đó. Chỉ lấy thuật toán, thành phần giao diện và kiểm thử phù hợp từ `main`.
- Giữ NestJS/Express, Prisma, PostgreSQL, Redis, Lua, bộ lập lịch và cơ chế ghi kết quả từ Redis về PostgreSQL (flush). Giữ `packages/attendance-client`, dashboard và ứng dụng Expo hiện có.
- Mỗi phiên có một tâm GPS, bán kính, thời gian, người tổ chức và danh sách người tham gia. `Unit` biểu diễn phân cấp như khoa → lớp hành chính. `Tag` biểu diễn nhóm giao nhau như các lớp học phần. Giữ bộ lọc `ParticipantCriteria` và quy tắc thêm, loại theo mã người dùng.
- Có QR động. Cách kết hợp QR với GPS ở đợt 2 là **đề xuất để thử nghiệm**. Demo LMS độc lập với luồng điểm danh chính.
- Để ngoài phạm vi đợt này các phần quản lý tòa nhà, phòng, thời khóa biểu, đăng ký học phần, Dual Anchor, Device Trust, Fastify, hàng đợi ghi từng lần thử, phân mảnh Redis và cụm giám sát riêng.

## Thứ tự bàn giao

| Đợt | Kết quả kiểm tra được | Phụ thuộc | Ước lượng |
| --- | --- | --- | --- |
| 1 | Phiên và danh sách đúng khi hủy, đổi lịch, gặp lỗi Redis | Bản nền | 2–3 ngày |
| 2 | Chạy hết luồng GPS, QR động và duyệt tay trên điện thoại thật | 1 | 3–5 ngày |
| 3 | Giảng viên chốt phiên, đối soát và xuất kết quả. Sinh viên xem lịch sử | 2 | 3–4 ngày |
| 4 | Kiểm thử tích hợp và đo tải theo giờ vào lớp | 1–3 | 1–2 ngày |
| 5 | Demo một hệ thống ngoài tạo phiên và lấy kết quả | API ổn định sau 3 | 1–2 ngày |

Ước lượng sơ bộ cho một người đã quen repo, tính theo ngày công. Có thể trình diễn luồng chính ngay sau đợt 2. Dự kiến 9–14 ngày cho bản độc lập qua kiểm thử và thêm 1–2 ngày cho demo LMS. Nếu thiếu thời gian, hoãn sửa kết quả sau flush, xuất Excel và demo LMS trước khi cắt kiểm thử tính đúng đắn.

## Đợt 1 · Ổn định phiên và danh sách

### 1A · Vòng đời phiên — `feature/session-lifecycle`

Bắt đầu ở `server/test/sessions/sessions.service.spec.ts`. Viết lại ba tình huống đã phát hiện khi rà soát, xác nhận chúng tái hiện được trên bản nền rồi sửa `SessionsService`.

- [ ] Tạo phiên mở ngay hoặc trong 5 phút, PostgreSQL đã ghi nhưng khởi tạo Redis thất bại. Bảo đảm còn đủ tiêu chí và lịch để thử lại, hoặc hoàn tác tạo phiên nếu không lưu được thông tin phục hồi. Không trả thành công cho phiên mất danh sách.
- [ ] Hủy trước giờ mở 2 phút khi danh sách đã khởi tạo. Dọn bộ đệm, chỉ mục `open-buffers`, tiêu chí, cờ khởi tạo, yêu cầu duyệt và tác vụ liên quan. Kiểm tra cả trường hợp tác vụ khởi tạo đang chạy khi hủy.
- [ ] Dời giờ mở từ còn 2 phút sang còn 20 phút. Nếu danh sách đã chốt, khóa sửa tiêu chí trên API và dashboard dù thời gian mới nằm ngoài cửa sổ 5 phút.
- [ ] Chạy lại tác vụ khởi tạo và flush trên Redis/PostgreSQL thử nghiệm. Lần chạy lại giữ nguyên người đã điểm danh. Khi PostgreSQL lỗi, giữ bộ đệm cho lần thử tiếp theo và chỉ dọn khi ghi thành công.

### 1B · Quyền truy cập và bộ lọc — `feature/session-access`

- [ ] Rà `GET /v0/attendance-sessions` và các đường đọc chi tiết. Admin xem toàn bộ, organizer quản lý phiên của mình, participant xem phiên của mình qua `/me` với dữ liệu đã ẩn tọa độ đích. Kiểm tra quyền sở hữu tag cả khi đọc lẫn khi dùng để lọc.
- [ ] Tham khảo xử lý cây `Unit` từ `main`. Khi chuyển nhánh, cập nhật cấp của toàn bộ cây con trong cùng giao dịch. Kiểm tra người ở nút cha, nút trung gian và nút lá, người có nhiều tag, mã thêm và mã loại. Giữ khả năng chọn người tham gia độc lập với vai trò tài khoản.
- [ ] Dùng hai organizer và một participant để kiểm tra chéo quyền. So sánh danh sách xem trước với danh sách khởi tạo trên cùng dữ liệu, mỗi người chỉ xuất hiện một lần.

## Đợt 2 · GPS và QR động

### 2A · Quy tắc quyết định — `feature/gps-boundary`

Lấy hàm phân vùng và ca kiểm thử từ `main` trong `attendance-validation/checks/location.check.ts` và file spec tương ứng. Trên nhánh hiện tại, cập nhật `check-in-validation/checks/location.check.ts` và file spec tương ứng. Đặt `d` là khoảng cách đến tâm, `R` là bán kính và `a` là sai số GPS, cùng tính bằng mét. Áp dụng bảng khi sai số hợp lệ trong ngưỡng hiện hành và các kiểm tra khác đều đạt.

| Điều kiện | Kết quả lần đầu | Khi có QR hợp lệ |
| --- | --- | --- |
| `d + a ≤ R` | `VALID` | Giữ `VALID` |
| `d - a > R` | `REJECTED` | Giữ `REJECTED` |
| Các trường hợp còn lại | `REVIEW` với `UNCERTAIN_BOUNDARY` | Có thể chuyển thành `VALID` |

- [ ] Chỉ cho QR giải quyết trường hợp **duy nhất một lý do là nằm sát biên**. Giữ kiểm tra vị trí giả, mẫu quá cũ, sai phiên, thiết bị, giới hạn lượt và khóa quyết định của organizer. Không dùng QR để bỏ qua `LOW_ACCURACY`, `DEVICE_SHARED` hoặc `INTEGRITY_UNAVAILABLE`.
- [ ] Với sai số thiếu, bằng 0 hoặc vượt ngưỡng, giữ cách xử lý dữ liệu kém của bản nền. Không dùng sai số rất lớn để biến một điểm ở xa thành trường hợp được quét QR. Kiểm thử đúng hai dấu bằng trong bảng và trường hợp nhiều lý do cùng lúc.
- [ ] Cập nhật kiểu dùng chung, mã lý do, bộ lọc lịch sử duyệt và bản dịch ở cả hai client. Giữ ba kết quả hiện có. `REVIEW` là đang chờ xử lý, chưa tính có mặt.

### 2B · Cấp và xác minh QR — `feature/dynamic-qr-api`

- [ ] Chuyển `dynamic-qr.service.ts` và các kiểm thử liên quan từ `main`. Ký HMAC theo mã phiên và thời hạn 30 giây bằng `ATTENDANCE_QR_SECRET` riêng, tối thiểu 32 byte. Kiểm tra hạn bằng giờ máy chủ. Không ghi token vào log.
- [ ] Thêm `GET /v0/attendance-sessions/:id/dynamic-qr` cho người tạo phiên đang mở. Trả thời điểm hết hạn và `Cache-Control: no-store`. Chặn cấp và sử dụng khi phiên đã đóng hoặc hủy.
- [ ] Thêm `qrToken` tùy chọn vào yêu cầu điểm danh hiện có. Máy chủ đánh giá lại vị trí mới, quyền và mọi lý do trước khi ghi qua Lua. Một mã dùng được cho nhiều sinh viên trong cùng khoảng hiệu lực. Mỗi sinh viên chỉ được ghi nhận một lần trong phiên.
- [ ] Kiểm thử mã sai phiên, hết hạn, bị sửa, gửi lặp, hai sinh viên dùng chung mã và quét đồng thời với quyết định duyệt tay. Khi mã không hợp lệ, không nâng kết quả nhờ QR và không làm mất yêu cầu đang chờ. Khi ghi thành công, dọn yêu cầu cũ. Kết quả đã khóa phải được giữ nguyên.

### 2C · Trình chiếu và quét — `feature/dynamic-qr-clients`

- [ ] Dashboard hiển thị QR trong trang phiên của organizer. Bỏ qua cache GET của client, làm mới theo `expiresAt`, ẩn mã hết hạn khi mất mạng. Dùng độ lệch giờ máy chủ để đếm ngược, giữ nguyên thời điểm lấy mẫu GPS.
- [ ] Mobile hiện “Đang chờ duyệt” và chỉ gợi ý quét khi đủ điều kiện. Quét một lần bằng `expo-camera`, lấy mẫu GPS mới và gửi qua `packages/attendance-client`. Xin challenge mới nếu chế độ hiện hành yêu cầu. Mỗi lần gửi tính vào giới hạn 3 lượt trong 2 phút. Không tự gửi lặp.
- [ ] Thử trên điện thoại thật khi từ chối camera, hết lượt, mất mạng hoặc mã đổi giữa lúc quét. Người dùng vẫn có thể chờ duyệt. Client cũ không gửi QR vẫn điểm danh được.

**Nghiệm thu tại lớp.** Một người trong vùng được ghi nhận ngay, một người sát biên quét thành công, một người sát biên chờ giảng viên duyệt, một người ngoài vùng bị từ chối dù có mã. Đối chiếu kết quả trên hai client và PostgreSQL sau flush. QR ngắn hạn vẫn có thể bị chuyển tiếp khi còn hiệu lực.

## Đợt 3 · Chốt buổi và trả kết quả

- [ ] **Đóng sớm.** Chỉ áp dụng cho phiên đang mở. Ngừng nhận điểm danh và QR ngay, giữ kết quả, tính lại hạn duyệt và lịch flush theo giờ đóng mới cộng 10 phút. Kiểm tra tác vụ cũ chạy trễ. Tách nút đóng sớm khỏi hủy phiên.
- [ ] **Hiệu chỉnh có lý do.** Giữ luồng duyệt hiện có. Khi sửa thủ công, lưu người sửa, thời điểm, lý do và trạng thái trước/sau. Trước flush, cập nhật bộ đệm có kiểm tra khóa. Sau flush, cập nhật PostgreSQL cùng nhật ký trong một giao dịch. Thử lỗi ghi nhật ký và sửa đúng lúc flush để bảo đảm không mất thay đổi. Nếu cần rút gọn, chỉ cho sửa trước khi chốt và khóa chức năng sau đó.
- [ ] **Lịch sử cá nhân.** Tận dụng truy vấn `/me` đọc cả Redis lẫn PostgreSQL. Hiển thị riêng đang chờ, đã duyệt, bị từ chối và hết hạn duyệt. Mở lại ứng dụng hoặc chuyển sang dữ liệu đã flush vẫn thấy kết quả đúng.
- [ ] **Tổng hợp và Excel.** Tham khảo `client/admin-dashboard/src/utils/export-session-records-to-excel.ts` của `main`. Xuất theo phiên với hai trang tổng hợp và danh sách. Tách chờ duyệt khỏi vắng mặt, đánh dấu số liệu tạm khi chưa chốt, bỏ GPS thô và mã thiết bị. Tổng các nhóm phải khớp danh sách, kể cả sau hiệu chỉnh.

## Đợt 4 · Kiểm chứng bản độc lập

- [ ] Kiểm thử thu hồi phiên làm việc khi đăng xuất trên hai client. Bổ sung thu hồi refresh token phía máy chủ nếu còn thiếu. Đăng xuất một thiết bị không làm mất phiên khác.
- [ ] Đưa kiểm thử vào từng đợt. CI chạy kiểm tra kiểu, unit test và luồng xuyên suốt với PostgreSQL, Redis riêng. Cấu hình `REDIS_SCHEDULER_TEST_URL` để các ca bộ lập lịch thực sự chạy. Dùng dữ liệu giả cho tạo phiên → điểm danh → duyệt → đóng → flush → đọc lịch sử.
- [ ] Đo hai kịch bản trên cùng cấu hình, ghi rõ máy chạy, số phiên, tỷ lệ quét lại, thời gian phản hồi p95, lỗi máy chủ và thời gian flush. Chạy kèm tải đọc `/me` và dashboard. Tách từ chối nghiệp vụ dự kiến khỏi lỗi hệ thống.

| Kịch bản | Dữ liệu thử | Mục tiêu p95 API điểm danh đề xuất |
| --- | --- | --- |
| Trải đều toàn trường | 200 phiên × 50 người trong 15–20 phút, trung bình 8,3–11,1 lượt đầu/giây | Dưới 500 ms |
| Dồn đầu giờ | 1.000 người trong 10 giây, trung bình 100 lượt đầu/giây | Dưới 1 giây |

Đây là mục tiêu thử nghiệm. Số sinh viên toàn trường khác số yêu cầu đồng thời. Đếm thêm các lần quét lại và yêu cầu đọc để báo cáo tổng tải HTTP. Sau flush phải có đúng một bản ghi mỗi người trong danh sách của từng phiên, không mất kết quả hợp lệ, không tự tính có mặt cho yêu cầu chưa duyệt. Nếu trượt mục tiêu, đo riêng truy vấn, Redis và flush trước khi đề xuất thay đổi kiến trúc.

## Đợt 5 · Demo tích hợp LMS

- [ ] Dùng một lớp mẫu, người dùng đã tồn tại và một chương trình gọi API riêng. LMS mẫu ánh xạ mã người dùng, lớp, học phần và phòng sang tiêu chí người tham gia, tọa độ, bán kính và thời gian. Chỉ phía ngoài biết phòng thuộc tòa nhà nào.
- [ ] Tạo phiên qua API với quyền organizer, giữ mã phiên trả về. Sinh viên điểm danh bằng ứng dụng bình thường. Sau khi chốt và flush, lấy kết quả qua API và đối chiếu theo mã người dùng. Thử đọc lại sau một lần hiệu chỉnh nếu đã hỗ trợ.
- [ ] Trình diễn lại đầy đủ luồng độc lập khi tắt chương trình mẫu. Giới hạn demo ở tạo phiên và đọc kết quả, chưa triển khai đồng bộ hai chiều, SSO hay webhook.

## Quy ước khi bắt đầu mỗi phần

Đọc toàn bộ [quy ước repo](../docs/conventions/) trước khi sửa code. Giữ `ApiResponse<T>`, mã lỗi dùng chung và `User.id` khi kiểm tra chủ phiên. Mỗi thay đổi hợp đồng phải đi cùng cập nhật `packages/shared`, client liên quan, [tài liệu API](../docs/api.md) và kiểm thử. Nếu cần migration, kèm cách nâng cấp và khôi phục dữ liệu. Triển khai API tương thích trước, tiếp theo là dashboard và mobile. Khi cần tạm ngừng QR, ẩn chức năng cấp/quét và giữ đường GPS cùng duyệt tay.
