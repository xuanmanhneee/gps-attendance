# Fast Check-in cho máy sạch

**Trạng thái** — Đã đo trên Android ngày 16/12/2026. Ở trang chủ, tỷ lệ phản hồi trong một giây tăng từ 40% lên 67%. Chưa đủ bằng chứng p95 giảm ổn định.

Android mặc định chuẩn bị ở trang chủ khi có đúng một phiên phù hợp và đã cấp quyền vị trí. Nếu có nhiều phiên, chọn phiên để chuẩn bị. Đặt `EXPO_PUBLIC_CHECK_IN_PREFETCH=false` để tắt. App chỉ ký và gửi điểm danh sau thao tác của người dùng. GPS yếu ưu tiên QR theo [điều kiện API](../docs/api.md), duyệt trực tiếp là bước cuối.

### Trang chủ Android ngày 16/12/2026

| Chỉ số | Tắt chuẩn bị | Bật chuẩn bị |
|---|---:|---:|
| Số lượt sau làm nóng | 100 | 100 |
| P95 từ bấm đến phản hồi đầu tiên | 8.446,6 ms | 8.263,9 ms |
| P95 từ chọn phiên đến phản hồi | 9.964,3 ms | 9.781,9 ms |
| P50 từ bấm đến phản hồi | 2.687,9 ms | 168,0 ms |
| Phản hồi trong một giây từ bấm | 40% | 67% |
| P95 thời lượng lấy GPS | 8.102,2 ms | 9.465,9 ms |
| P95 thời lượng xin challenge | 32,5 ms | 32,5 ms |
| P95 ký bằng khóa máy | 28,1 ms | 25,3 ms |
| P95 lấy token Play Integrity | 26,3 ms | 25,9 ms |
| P95 API điểm danh | 360,4 ms | 341,7 ms |
| VALID / ACTION_REQUIRED / REVIEW / REJECTED | 93 / 7 / 0 / 0 | 95 / 5 / 0 / 0 |

P95 sau bấm giảm 182,6 ms (2,16%). Khoảng 95% cho chênh lệch bật trừ tắt là −1.402 đến +34 ms khi lấy mẫu lại 10.000 lần theo 50 khối ABBA, vẫn bao gồm 0. Thời gian chờ GPS biến động rõ theo thời điểm. Trong 50 lượt đầu mỗi nhóm, số phản hồi trong một giây là 17 khi tắt và 22 khi bật. Trong 50 lượt sau, các con số tương ứng là 23 và 45. Không suy rộng kết quả từ một điện thoại sang cả lớp.

[Dữ liệu 204 lượt trên Android](./fast-check-in-home-2026-12-16.csv) gồm 4 lượt làm nóng và 50 khối tắt–bật–bật–tắt. Bỏ lượt làm nóng rồi lấy giá trị thứ 95 của mỗi nhóm sau khi sắp tăng dần. Bản đo riêng dùng SDK với nguồn `home`, GPS thật và Play Integrity thật qua USB tới NestJS, PostgreSQL và Redis cục bộ. Mỗi lượt một phiên mới, một lần lấy GPS, một challenge, chờ khoảng 1.518 ms sau khi chọn phiên trước khi tự bấm. Cả 200 lượt đều có bằng chứng hợp lệ. Cả 12 lượt cần xác minh thêm đều do GPS yếu. Thời gian kết thúc ở phản hồi đầu tiên, chưa bao gồm khởi động app, tải danh sách, quét QR hay gặp giảng viên.

### Kiểm thử GPS → QR → gặp giảng viên trên Android

Bản chính được cập nhật tại chỗ và kiểm tra SHA-256 với APK đã build. Luồng dưới đây chạy trên bản thử riêng kết nối API cục bộ qua USB. Tọa độ lấy từ thiết bị, chỉ thay đổi giá trị sai số trước khi ký để tái hiện GPS yếu. Các lượt này không tính vào p95.

| Trường hợp | Kết quả quan sát |
|---|---|
| Sai số 65 m, toàn bộ vùng sai số nằm trong phiên | Server yêu cầu QR. SDK gửi mã hợp lệ do server cấp và nhận `VALID`. Không có yêu cầu duyệt. |
| Sai số 90 m, quét QR bằng camera thật từ màn hình Home | Sau khi bấm điểm danh, app đề nghị quét QR. Quét mã hợp lệ xong, app hướng dẫn gặp giảng viên. Hàng chờ vẫn trống. |
| Sinh viên bấm gửi yêu cầu trong hộp thoại xác nhận | App hiển thị “Chờ duyệt”. Hàng chờ có đúng một yêu cầu. |
| Tài khoản giảng viên thử nghiệm duyệt qua API | Thiếu `confirmedInPerson` bị từ chối HTTP 400. Sau khi gửi xác nhận, hàng chờ về 0 và điện thoại hiển thị “Đã điểm danh” khi kéo làm mới. |

Bước giảng viên được mô phỏng bằng API, chưa kiểm thử giao diện web của giảng viên hoặc triển khai server công khai trong đợt này.

### Mở chi tiết Android ngày 16/12/2026, trước thay đổi luồng QR

| Chỉ số | Tắt chuẩn bị | Bật chuẩn bị |
|---|---:|---:|
| Số lượt sau làm nóng | 100 | 100 |
| P95 từ bấm đến kết quả | 8.478,4 ms | 8.562,5 ms |
| P95 từ mở chi tiết đến kết quả | 9.997,5 ms | 10.080,2 ms |
| P50 từ bấm đến kết quả | 6.609,0 ms | 6.526,5 ms |
| Có kết quả trong 1 giây từ bấm | 29% | 38% |
| P95 thời lượng lấy GPS | 8.116,8 ms | 9.700,8 ms |
| P95 thời lượng xin challenge | 32,5 ms | 30,9 ms |
| P95 ký bằng khóa máy | 26,8 ms | 26,6 ms |
| P95 lấy token Play Integrity | 26,8 ms | 26,3 ms |
| P95 API điểm danh, gồm giải mã token | 376,0 ms | 364,0 ms |
| VALID / REVIEW / REJECTED | 91 / 9 / 0 | 95 / 5 / 0 |

P95 sau bấm tăng 84,1 ms (+0,99%). Chưa có bằng chứng chuẩn bị trước làm giảm p95 hoặc gây chậm một cách ổn định. Khoảng 95% ước tính cho chênh lệch p95 bật trừ tắt từ −147 đến +3.039 ms khi lấy mẫu lại 10.000 lần theo 50 khối ABBA. Chỉ nên dùng khoảng này để thấy mức biến động trong lần chạy.

Trong 100 lượt bật, 38 lượt lấy GPS trong 8–14 ms và đều trả kết quả trong 1 giây. P95 sau bấm của riêng nhóm này là 169 ms. 62 lượt còn lại lấy GPS ít nhất 2,88 giây, lâu hơn khoảng chuẩn bị. Cờ `reused` tính cả tác vụ đang chạy. Nhánh tắt cũng có 29 lượt GPS nhanh. Tần suất lấy được mẫu nhanh có thể phụ thuộc bộ nhớ đệm của hệ điều hành. Chưa thể quy toàn bộ chênh lệch 9 điểm phần trăm cho tính năng.

**Phương pháp.** [Dữ liệu 204 lượt](./fast-check-in-2026-12-16.csv) gồm 4 lượt làm nóng và 50 khối tắt–bật–bật–tắt. Lọc `warmup=false`, chia theo `enabled`, sắp xếp tăng dần từng chỉ số và lấy giá trị thứ 95 của mỗi nhóm. Tính cả REVIEW. Các bước có thể chồng lấn. Mỗi lượt dùng một phiên thử riêng, một mẫu GPS, một challenge. Tất cả 200 lượt có Play Integrity được xác minh hợp lệ. Cả 14 lượt REVIEW đều do LOW_ACCURACY. Không bật ưu tiên GPS.

**Phạm vi.** Một điện thoại Android, bản đo release arm64 cài riêng, ứng dụng đã chạy và đã cấp vị trí chính xác. Dùng attendance-client và các dịch vụ GPS, ký khóa, Play Integrity thật, gọi API NestJS qua USB tới PostgreSQL và Redis tạm. Bản đo tự gọi thao tác sau 1.500 ms từ mở chi tiết (thực tế khoảng 1.518 ms), đo đến lúc client nhận phản hồi, không đo thời gian vẽ giao diện. Đã sửa lỗi xin lại quyền đã cấp khiến Android tạm ẩn app và hủy lượt ở cả hai nhánh trước khi đo. Chưa phân tách trong lớp và ngoài trời, chưa đo bấm từ danh sách, QR, máy mượn, khởi động nguội, pin hoặc mạng triển khai thực tế.

### Cách chạy thử

- Dùng bản mobile đối chứng với `EXPO_PUBLIC_CHECK_IN_METRICS=true` và `EXPO_PUBLIC_CHECK_IN_PREFETCH=false`. Bản thử nghiệm chỉ đổi `EXPO_PUBLIC_CHECK_IN_PREFETCH=true`. Nạp lại bundle Expo sau khi đổi biến. Giữ cùng cấu hình Play Integrity, mạng và điện thoại.
- Mỗi dòng `attendance.performance` chứa số liệu của một lượt hoặc một lần hủy. Các mốc `*At` và thời lượng `*Ms` dùng mili giây. Tính thời gian từ thao tác bằng `resultAt - actionAt`, từ chi tiết bằng `resultAt - detailAt` nếu có. Các bước song song không cộng dồn. Tách nhóm theo `qr`, `prefetchEnabled`, `reused` và trạng thái hết hạn. Ghi riêng từng đợt trong lớp, ngoài trời, máy mượn, app mới mở và app đã chạy.
- Báo cáo riêng `outcome=cancelled` và `error`. Đếm GPS bỏ phí từ lượt hủy đã có `gpsReads`, theo dõi số lượt lấy lại, `preparationErrors`, `challenges` và tỷ lệ phản hồi trong 1.000 ms. Mỗi nhánh cần ít nhất 100 kết quả trước khi so sánh p95.
- Trên server, đặt `ATTENDANCE_GPS_EXPERIMENT=shadow` để đếm số dòng `attendance.gps.low_accuracy_candidate`. Đây là số lượt có thể tránh chờ duyệt, chưa phải số người hay số lượt đã được miễn duyệt. Đặt lại `off` để dừng. Không có chế độ tự động duyệt theo ngưỡng 75 m.

## 1. Phạm vi và điều kiện

[Luồng hiện tại](../docs/device-trust-refactor-plan.md) đã lấy GPS, thông tin máy và challenge song song sau khi bấm. Mobile cũng đã chuẩn bị Play Integrity provider và chạy ký song song với lấy token. Cache server chỉ giảm khoảng 2,5 ms ở p95 của bước đăng ký trên localhost. Chưa có số đo toàn trình trên điện thoại.

Server xác định máy sạch cho từng lượt sau khi xác minh chữ ký. Dùng chung điều kiện cho cache và thử nghiệm GPS trong [CheckInSignalsService](../server/src/check-in/signals/check-in-signals.service.ts).

- Đúng chủ, đúng liên kết đang hoạt động, khớp fingerprint, public key và deviceId. Trạng thái TRUSTED và approved sau 3 phiên hợp lệ riêng biệt hoặc được admin duyệt yêu cầu. Loại máy đang chờ đổi, đã reset hoặc bị chặn.
- Risk Score dưới 20 và máy không trong 14 ngày tạm dừng do DUPLICATE_DEVICE. Kiểm tra lại khi gửi, kể cả khi mobile đã chuẩn bị xong. Nếu không xác định được quyền ưu tiên, dùng quy tắc thường. Thiếu kiểm tra bắt buộc thì không tự chấp nhận.
- Cache chỉ tối ưu đọc và ghi. Kết quả xác định máy sạch phải giống nhau khi cache trúng, trượt hoặc tắt. Không nhận quyền ưu tiên từ payload mobile.
- Đăng nhập phụ và mượn máy để điểm danh một lượt hợp lệ không tạo cờ, không hưởng ưu tiên và không làm mất quyền của chủ máy. Giữ nguyên liên kết 1–1, giới hạn một lượt thành công cho mỗi tài khoản và mỗi fingerprint trong phiên, kể cả duyệt thủ công.

## 2. Thứ tự triển khai

### Đợt 1 — Đo trên thiết bị thật

- [x] Ghi thời điểm mở chi tiết, mở camera QR, bấm điểm danh hoặc quét QR thành công, bắt đầu gửi và nhận kết quả. Đo bằng đồng hồ đơn điệu. Tách thời gian chờ GPS, challenge, chữ ký, Play Integrity và API. Các tác vụ chạy song song có thời gian chồng lấn.
- [x] Đo cả từ lúc mở chi tiết đến kết quả để nhận biết trường hợp chỉ chuyển thời gian chờ sang trước lúc bấm. Ghi tỷ lệ dùng được mẫu chuẩn bị, phải lấy lại, hết hạn, lỗi và số challenge phát sinh trên mỗi lượt.
- [ ] So sánh trên cùng điện thoại, cùng cấu hình integrity và điều kiện mạng. Tách trong lớp và ngoài trời, QR và bấm trực tiếp, mở app lần đầu và app đã chạy. Không ghi tọa độ, nonce, token, khóa hoặc định danh cá nhân vào số liệu hiệu năng.

### Đợt 2 — Chuẩn bị trước trên mobile

Điểm vào nằm tại [Home](../client/mobile-client/src/app/%28tabs%29/home.tsx), [attendance-client](../packages/attendance-client/src/index.ts) và [adapter mobile](../client/mobile-client/src/api/attendance.api.ts). Ưu tiên đường bấm trực tiếp vì người dùng không bắt buộc mở chi tiết.

| Thời điểm | Việc thực hiện |
|---|---|
| Màn hình chính đang hiển thị phiên có thể điểm danh | Dùng thông tin đăng ký hiện có làm gợi ý. Nếu đúng máy chính đủ lịch sử, chuẩn bị provider và đọc thông tin máy một lần. Không bật GPS hoặc xin challenge cho cả danh sách. |
| Mở chi tiết một phiên đang mở hoặc mở camera QR | Chuẩn bị riêng cho phiên được chọn. Nếu đã có quyền vị trí, hiển thị “Đang chuẩn bị vị trí” và lấy một mẫu GPS song song với challenge. Nếu chưa có quyền, giữ luồng xin quyền khi người dùng chủ động điểm danh. |
| Người dùng bấm kiểm tra GPS trong chi tiết | Dùng chung tác vụ lấy vị trí đang chạy. Cho phép lấy mẫu mới nếu mẫu cũ đã hết hạn. |
| Bấm điểm danh hoặc quét QR thành công | Dùng kết quả còn mới hoặc chờ tác vụ đang chạy. Bấm thẳng từ danh sách vẫn thực hiện ngay theo luồng song song hiện tại. Không thêm bước xác nhận hay API kiểm tra quyền trước khi gửi. |
| Trước khi gửi | Ký đúng mẫu GPS cuối cùng và lấy token cho nonce hiện tại. Chỉ gửi một lần sau thao tác của người dùng. Server kiểm tra lại quyền, thời gian, vị trí, QR, integrity và chống trùng. |

**Giới hạn đề xuất để thử nghiệm**

- [x] Chỉ giữ trong bộ nhớ một bộ dữ liệu cho một phiên, gắn với phiên đăng nhập, user, session và khóa máy. Không lưu GPS xuống đĩa hay lấy vị trí nền.
- [x] Chỉ dùng lại mẫu có tuổi tối đa 10 giây tại lúc ký, tính từ timestamp của mẫu. Nếu cũ, lấy mới. Không thay đổi giới hạn xác thực thời gian hiện hành của server.
- [x] Challenge hiện có hạn 120 giây. Dùng expiresInSec server trả về, giữ biên an toàn 10 giây như client hiện tại. Nếu gần hết hạn thì xin mới và ký lại. Không tái sử dụng nonce, chữ ký, token hoặc QR sau khi gửi.
- [x] Khi người dùng rời phiên, đổi tài khoản, đổi khóa, khóa màn hình hoặc app xuống nền, hủy tác vụ nếu có thể và bỏ kết quả đến muộn. Khi chuyển từ chi tiết sang camera cùng phiên, giữ tác vụ đang chạy. Chống bấm liên tiếp và sự kiện quét QR lặp.
- [x] Lỗi chuẩn bị không chặn nút. Khi bấm, chỉ thực hiện lại phần còn thiếu. Không tự gửi lại sau timeout chưa rõ server đã ghi nhận hay chưa.

### Đợt 3 — Thử nghiệm giảm chờ duyệt vì GPS

Tách riêng khỏi tối ưu tốc độ. Triển khai sau khi có số liệu từ đợt 1 và 2. Mặc định giữ ngưỡng hiện tại. Đầu tiên chỉ đếm số lượt có thể đổi kết quả, chưa thay đổi kết quả trả cho người dùng.

- [x] Trong [CheckInValidationService](../server/src/check-in-validation/check-in-validation.service.ts), giữ nguyên [LocationCheck](../server/src/check-in-validation/checks/location.check.ts) và ngưỡng gốc của [AccuracyCheck](../server/src/check-in-validation/checks/accuracy.check.ts) khi xét ngoài vùng hoặc sát biên. Không tăng biến ATTENDANCE_MAX_ACCURACY_M cho toàn hệ thống.
- [x] Chỉ thử bỏ lý do LOW_ACCURACY khi đó là lý do duy nhất, máy sạch, sai số hữu hạn và dương, vượt ngưỡng gốc nhưng không quá 75 m, đồng thời **khoảng cách đến tâm + sai số ≤ bán kính phiên**. Nếu cấu hình gốc đã từ 75 m trở lên, giữ nguyên. Không nới điều kiện ranh giới kể cả khi có QR.
- [x] Giữ nguyên mọi trường hợp từ chối và lý do duyệt khác, gồm integrity không khả dụng, vị trí giả, dữ liệu cũ, ngoài vùng và rủi ro. Với phiên bán kính 50 m trở xuống, ngưỡng 75 m không tạo lợi ích khi ngưỡng gốc là 50 m.
- [x] Hiển thị đúng hướng dẫn GPS ở mobile. Không hứa chắc được duyệt dựa vào trạng thái máy lưu trên client.

Ví dụ với ngưỡng gốc 50 m, bán kính 100 m, không có QR, các kiểm tra khác đều đạt.

| Cách tâm | Sai số | Máy thường hoặc mượn | Máy sạch khi bật thử nghiệm |
|---:|---:|---|---|
| 20 m | 50 m | VALID | VALID |
| 20 m | 65 m | REVIEW | VALID |
| 25 m | 75 m | REVIEW | VALID |
| 26 m | 75 m | REJECTED | REJECTED |
| 10 m | 76 m | REVIEW | REVIEW |
| 95 m | 10 m | REVIEW | REVIEW |

### Đợt 4 — Kiểm thử và mở dần

- [x] Client dùng đồng hồ giả kiểm tra tuổi mẫu 10 giây, nonce sát hạn, bấm trước khi GPS xong, bấm thẳng, hủy camera, đổi phiên, đăng xuất và mất mạng. Xác nhận mỗi thao tác chỉ gửi tối đa một lượt.
- [x] Server kiểm tra mốc 2/3 phiên, điểm 19/20/40, hết hạn đình chỉ, thu hồi sau khi chuẩn bị, cache bật/tắt, sai số 0/50/51/75/76 m và hai phía ranh giới. Test QR hợp lệ lẫn sai, integrity thiếu và sai.
- [x] E2E với PostgreSQL và Redis kiểm tra mượn máy, chủ máy điểm danh ở phiên sau, hai tài khoản tranh cùng máy, retry của cùng người và duyệt thủ công đồng thời. Xác nhận người cho mượn không bị phạt chỉ vì cho mượn.
- [ ] Thử từng thay đổi độc lập trong nhóm nhỏ. So sánh tối thiểu 100 lượt mỗi nhánh chính trước khi kết luận từ p95. Chạy lại với Play Integrity thật và kiểm tra pin, tỷ lệ GPS bị bỏ phí, số challenge, tỷ lệ REVIEW và số lượt bị từ chối.

**Tiêu chí đề xuất trước khi mở rộng**

| Chỉ số | Mục tiêu |
|---|---|
| Thời gian từ bấm hoặc quét xong đến kết quả, khi đã chuẩn bị | p95 giảm ít nhất 30% so với cùng luồng chưa chuẩn bị. Theo dõi thêm tỷ lệ trả kết quả trong 1 giây. |
| Bấm trực tiếp, máy mượn, dữ liệu chuẩn bị hết hạn | p95 không tăng quá 5% so với đường cơ sở. |
| Độ an toàn | Không có ghi nhận trùng, gắn cờ do mượn máy, dùng lại nonce hay chuyển REJECTED thành VALID. |
| Ưu tiên GPS | Chỉ các lượt trong nhóm LOW_ACCURACY đủ điều kiện được thay đổi. Đối chiếu mẫu thực địa trong và ngoài phòng với organizer trước khi áp dụng. |

Nếu có sai lệch nghiệp vụ, tắt riêng ưu tiên GPS hoặc chuẩn bị trước, giữ nguyên luồng điểm danh thông thường. Nếu phần chờ lớn nhất vẫn là Play Integrity hoặc mạng, đo và tối ưu bước đó trước khi cân nhắc mở rộng. Không hạ tiêu chuẩn xác minh để đạt mục tiêu thời gian.
