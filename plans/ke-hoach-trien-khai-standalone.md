# Kế hoạch triển khai GPS Attendance trên standalone

Cập nhật ngày 16/12/2026. Bản nền là `standalone` tại `e8dfe2c`. Tham khảo từng phần mã nguồn và kiểm thử phù hợp từ `main` tại `ba50973`. [Lộ trình cũ](README.md) chỉ dùng để tra cứu.

**Mục tiêu phát hành Android** là hoàn thành đợt 0–7. Đợt 0 xử lý sáu vấn đề về toàn vẹn dữ liệu trước khi mở rộng tính năng. Giữ nguyên số 1–21 của kế hoạch ban đầu. Sau đợt 7, triển khai lần lượt 12 hạng mục bổ sung (22–33) trong các đợt 7A–7D. Đợt 8 và 9 độc lập với nhau, chỉ triển khai khi có nhu cầu.

**Ranh giới với LMS.** Standalone quản lý người tham gia, vùng GPS, lịch điểm danh và kết quả từng phiên. LMS quản lý đào tạo và quy đổi kết quả thành điểm chuyên cần. Khi tích hợp ở đợt 9, LMS chuyển dữ liệu thành yêu cầu tạo phiên và nhận lại kết quả theo mã người dùng. Cả bốn đợt 7A–7D đều phải hoạt động khi không kết nối LMS.

**Định hướng.** Phát triển standalone thành một ứng dụng độc lập, chia theo module và triển khai chung (modular monolith). Từ `main`, chọn quy tắc nghiệp vụ, kiểm soát bảo mật và ca kiểm thử còn thiếu. Ưu tiên tính đúng đắn, khả năng phục hồi và chi phí bảo trì. Chỉ bổ sung hạ tầng khi có vấn đề vận hành cụ thể và số đo chứng minh lợi ích.

| Đợt | Nhánh | Kết quả bàn giao | Hạng mục |
| --- | --- | --- | --- |
| 0 | `feature/attendance-data-integrity` | Đối soát kết quả, khôi phục lịch sử duyệt và lịch tác vụ khi xảy ra lỗi | 0.1–0.6 |
| 1 | `feature/unit-tree-fix` | Cây đơn vị giữ đúng cấp sau khi chuyển nhánh | 12 |
| 2 | `feature/dynamic-qr` | Organizer hiển thị QR động, participant quét trên Android | 1–2 |
| 3 | `feature/session-finalization` | Đóng phiên, hiệu chỉnh và xuất Excel | 3–5 |
| 4 | `feature/mobile-attendance` | Chi tiết phiên, lịch sử và lịch ngày/tuần | 7–9 |
| 5 | `feature/attendance-analytics` | Báo cáo theo thời gian, phiên và người dùng | 6 |
| 6 | `feature/mobile-profile` | Sửa hồ sơ và ghi nhớ đăng nhập | 10–11 |
| 7 | `feature/testing-deployment` | Kiểm chứng cache thiết bị, tải hỗn hợp, phục hồi, CI và bản APK | 14–17 |
| 7A | Chung nhánh Android | Độ tin cậy và giám sát vận hành | 22–24 |
| 7B | Chung nhánh Android | Trải nghiệm organizer khi tạo, điều hành và đối soát phiên | 25–27 |
| 7C | Chung nhánh Android | Thông báo, thống kê và kiểm tra điều kiện trên mobile | 28–30 |
| 7D | Chung nhánh Android | Quản lý danh sách, lịch lặp và theo dõi vắng mặt ở quy mô lớn | 31–33 |
| 8 | `feature/apple-app-attest` | Xác thực ứng dụng khi hỗ trợ iOS | 13 |
| 9 | `feature/external-integration` | API cho hệ thống ngoài khi có bên tích hợp | 18–21 |

## Tiến độ triển khai ngày 16/12/2026

Theo lựa chọn của người dùng, các đợt Android dùng chung nhánh `feature/attendance-data-integrity`. Bảng trên giữ phương án chia nhánh ban đầu. Dấu tích ghi nhận phần đã triển khai và kiểm tra cục bộ. Nghiệm thu phát hành vẫn cần thiết bị thật và chạy CI trên GitHub.

- Đã có [hợp đồng API](../docs/api.md#standalone-android), [quy trình phục hồi và nâng cấp](../docs/standalone-recovery.md) và [kết quả kiểm thử tải](../server/perf/RESULTS-2026-12-16.md).
- Kiểm tra cục bộ đạt 298 test server, 2 e2e HTTP, 129 test dashboard, 6 test SDK và 1 test lưu phiên mobile với kho giả lập. E2E dùng PostgreSQL, Redis và chữ ký ECDSA, không gọi Google.
- 14b và 14c có kiểm thử thu hồi, ghi bù và tải. Giữ cache tắt mặc định trong khi đánh giá tải dồn và thu hồi trên môi trường đích.
- 16 đã có workflow, kiểm tra cục bộ. 17 có cấu hình EAS preview và APK arm64 build bằng Gradle với khóa debug. Chưa phát hành, chưa nghiệm thu Play Integrity, camera và GPS trên thiết bị thật.

### Bổ sung Android 7A–7D

Đã triển khai mã nguồn mục 22–33. Dấu tích ở các mục này ghi nhận build, kiểm tra kiểu và kiểm thử cục bộ. Các bước nghiệm thu giao diện, hiệu năng và thiết bị thật vẫn cần thực hiện.

- 14b đã chạy các ca nạp và thu hồi đồng thời bằng mock. PostgreSQL và Redis riêng đã kiểm chứng hai phiên dùng chung máy, mất ACK, thay máy, chặn và reset. Cache vẫn tắt mặc định.
- 7A kiểm thử mất lịch sau ACK, giữ backoff khi thiếu bản ghi và dọn cảnh báo sau phục hồi. Test đồng hồ mô phỏng nhanh và chậm một giờ. Bộ đếm vận hành tính theo tiến trình.
- 7B kiểm thử cách ly địa điểm, mã phiên bản dữ liệu trực tiếp, lịch sử QR lỗi và duyệt theo người. API live giảm dữ liệu truyền khi phiên không đổi nhưng vẫn dựng chi tiết phía server. Chưa đo lại tải với nhịp 5 giây.
- 7C thông báo trong ứng dụng giữ diễn biến mới nhất mỗi phiên, tìm lịch 7 ngày tới và quyết định 30 ngày gần nhất. Chỉ báo hủy nếu từng đồng bộ phiên đó. Kiểm thử tách người đọc, đổi lịch, hủy và hiệu chỉnh. Chưa nghiệm thu camera, GPS, mất mạng và quyền Android.
- 7D đã thử phân loại lỗi nhập, chuyển đơn vị sau khi chốt, lịch qua năm mới, gửi lại cùng lần lặp và báo cáo vắng sau hiệu chỉnh. Nhập danh sách và thay đổi chuỗi thực hiện lần lượt. Nếu dừng giữa chừng, đối chiếu các dòng hoặc phiên thành công trước khi tiếp tục.
- Cần áp dụng hai migration mới theo [hướng dẫn nâng cấp](../docs/standalone-recovery.md#nâng-cấp-7a7d). Đã thử trên PostgreSQL 16 và Redis 7.4 tạm. APK Gradle arm64 tắt mock, chữ ký Android Debug v2 đã được xác minh. Mục 16 và 17 vẫn chờ GitHub Actions, EAS và thiết bị thật.

## Nền tảng giữ nguyên

- Giữ NestJS/Express, Prisma, PostgreSQL, Redis, Lua, bộ lập lịch và cơ chế ghi kết quả từ Redis về PostgreSQL (flush). Dùng lại `packages/attendance-client`, dashboard và ứng dụng Expo.
- Giữ vòng đời phiên, danh sách khởi tạo trước giờ mở, bộ lọc `ParticipantCriteria`, `Unit` và `Tag`. Tận dụng bảng kết quả, bộ lọc, tự làm mới, duyệt thủ công và lịch sử duyệt trong dashboard.
- Giữ Device Trust, Play Integrity, chấm điểm rủi ro, cảnh báo dùng chung thiết bị, giải trình và nhật ký hoạt động. Mọi luồng điểm danh mới phải đi qua các kiểm tra hiện hành.
- Mỗi phiên dùng một tâm GPS cố định và bán kính cho khu vực tổ chức. GPS không đủ để phân biệt phòng hoặc tầng. Organizer có thể quản lý phiên mà không cần cấp quyền vị trí.

### Phân công trách nhiệm

- Client thu thập tín hiệu, ký yêu cầu và hiển thị kết quả. Controller kiểm tra DTO, guard xác thực và kiểm tra vai trò. Service kiểm tra quyền trên từng tài nguyên và điều phối nghiệp vụ.
- Đặt quy tắc quyết định có mặt, chờ duyệt, từ chối và chốt kết quả trong module nghiệp vụ. Dùng lại cùng quy tắc cho GPS, QR và duyệt thủ công ở những bước áp dụng chung.
- Repository quản lý truy xuất và giao dịch. PostgreSQL lưu dữ liệu bền vững. Redis giữ challenge, cache và bộ đệm phiên. Giới hạn Lua ở thao tác cần tính nguyên tử. Bộ lập lịch gọi lại service để xử lý tác vụ đến hạn.

## Kết quả benchmark 10.000 người và lựa chọn triển khai

Mỗi cấu hình chạy một phiên với 10.000 người dùng riêng biệt, 100 lượt/giây trong 100 giây, cấp trước 150 VU sau khi làm nóng. Mỗi lượt lấy challenge, ký ECDSA P-256 và gửi check-in. Máy chủ kiểm tra chữ ký và nonce một lần. Không gọi Google Play Integrity. Mỗi cấu hình có một API 2 CPU / 1 GiB, PostgreSQL 1,5 CPU / 1 GiB, Redis 0,5 CPU / 512 MiB và pool 15 kết nối.

**Cả bốn cấu hình đều đạt 10.000/10.000 lượt hợp lệ**, 20.000 yêu cầu HTTP, không lỗi HTTP, không bỏ lượt và đủ 10.000 người duy nhất có mặt trong PostgreSQL sau flush.

| Cấu hình | Check-in p95 | Check-in p99 | Toàn lượt p95 | Tổng ghi cuối phiên | CPU API | RAM API |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Standalone sau hai bản sửa | 14,02 ms | 34,15 ms | 18,87 ms | 697 ms | 45,17% | 158,3 MiB |
| Standalone thử cache thiết bị và ghi gộp `lastSeenAt` | 4,82 ms | 11,22 ms | 8,60 ms | 878 ms | 41,89% | 143,1 MiB |
| Standalone thử cache thêm tài khoản, điểm rủi ro và ghi gộp audit | 3,31 ms | 6,95 ms | 6,17 ms | 1.734 ms | 34,38% | 139,7 MiB |
| Main có bổ sung xác minh chữ ký, dùng để tham chiếu | 6,00 ms | 9,98 ms | 9,65 ms | 6.493 ms | 39,98% | 280,6 MiB |

CPU là trung bình các mẫu Docker trong lúc phát tải, 100% tương ứng một lõi. RAM là mức cao nhất trong các mẫu cùng giai đoạn.

Ba bản standalone cùng dùng `updateManyAndReturn` cho thiết bị đã liên kết và bulk upsert kết quả bằng `jsonb_to_recordset`. Trong thời gian phát tải, `pg_stat_statements` ghi nhận lần lượt 50.000, 40.000 và 0 câu lệnh SQL nghiệp vụ. Thời gian nạp phiên và cache tương ứng là 38, 213 và 298 ms, đo riêng trước khi phát tải. Tổng ghi cuối phiên gồm cả phần ghi gộp đã chuyển ra khỏi lượt điểm danh. Cả ba bản đều ghi đủ 10.000 nhật ký thành công và cập nhật đủ 10.000 thiết bị.

**Phạm vi so sánh.** Mỗi cấu hình đo một lần với thiết bị tin cậy và cache đã nạp. Bản `main` đo ở lượt riêng, có nâng hạn mức challenge cho IP máy phát tải, chạy worker chung hạn mức API và thực hiện thêm việc chốt phiên, tạo bản ghi gửi webhook. Dùng ba bản standalone để đánh giá tác động của cache. Chưa thể kết luận về trần tải, 10.000 người đồng thời hay ưu thế của framework.

**Chọn cache thiết bị và ghi gộp `lastSeenAt` để triển khai thử ở mục 14.** P95 toàn lượt giảm 54,4%. Phương án đầy đủ chỉ giảm thêm 2,43 ms và tăng thời gian ghi cuối phiên từ 878 lên 1.734 ms. Giữ kiểm tra trạng thái tài khoản, tính điểm rủi ro và ghi audit như hiện tại. Hai phương án cache mới chỉ có trong bản thử nghiệm.

## Đợt 0 · Toàn vẹn dữ liệu và phục hồi

Ưu tiên 0.1–0.4 trước. Giữ Redis làm nguồn kết quả trước flush và PostgreSQL sau flush. Chỉ dọn bộ đệm khi đã xác nhận ghi thành công hoặc đã hủy phiên.

- [x] **0.1. Phân biệt bộ đệm rỗng và mất dữ liệu.** Đối chiếu số người trong danh sách đã chốt với số bản ghi và trạng thái hoàn tất lưu bền vững. Chấp nhận phiên thực sự rỗng hoặc tác vụ chạy lại sau khi đã ghi đủ. Nếu thiếu bản ghi hoặc chưa đủ bằng chứng, báo lỗi, giữ dữ liệu còn lại và không trả `persisted`.
- [x] **0.2. Phục hồi lịch sử duyệt.** Lưu thông tin quyết định cùng lần cập nhật kết quả trong Redis. Nếu PostgreSQL lỗi, giữ thông tin để ghi lại khi phục hồi. Thử duyệt và từ chối, kể cả lỗi sau khi DB đã commit. Mỗi quyết định chỉ có một mục lịch sử với đúng người duyệt, thời điểm, lý do và trạng thái trước/sau.
- [x] **0.3. Phục hồi khi mất Redis.** Kiểm thử riêng việc khởi động lại từ AOF và mất toàn bộ dữ liệu Redis trên môi trường cô lập. Chốt mức mất dữ liệu chấp nhận được, xác định nguồn khôi phục cho tiêu chí, danh sách, kết quả, yêu cầu duyệt và lịch tác vụ. Ghi rõ phần nào cần đối soát thủ công nếu không thể phục hồi. Không tự tính vắng khi mất kết quả.
- [x] **0.4. Khôi phục lịch tác vụ.** Mô phỏng lỗi sau khi lưu giờ mở/đóng vào PostgreSQL nhưng trước khi đặt lại lịch khởi tạo, flush hoặc hạn duyệt. Thử dời sớm, dời muộn và hủy khi tác vụ cũ đang chạy. Sau phục hồi, lịch phải khớp phiên đã lưu, không khởi tạo lại danh sách đã chốt hay flush sớm.
- [x] **0.5. Dọn cờ khởi tạo.** Dọn `roster-initialized` sau khi hủy hoặc flush thành công. Kiểm tra tác vụ trễ và chạy lặp để bảo đảm không tạo lại danh sách hoặc mất khóa khi vẫn cần thử lại.
- [x] **0.6. Kiểm tra cache cũ.** Mô phỏng lỗi cả ghi lẫn xóa cache sau khi đổi lịch hoặc hủy phiên. Kiểm tra API đọc phiên và điểm danh ngay khi Redis kết nối lại, trước khi hết TTL. Dữ liệu cũ không được khiến hệ thống nhận điểm danh ngoài thời gian mới hoặc sau khi hủy.

**Nghiệm thu.** Chạy các ca lỗi trên Redis và PostgreSQL riêng với danh sách và kết quả dự kiến biết trước. Đối chiếu từng người, lịch sử duyệt và lịch tác vụ sau phục hồi, rồi chạy lại lần hai để kiểm tra trùng lặp. Ghi lại cách phát hiện và xử lý phiên không thể khôi phục đầy đủ. Dùng lại các ca này ở đợt 7.

## Đợt 1 · Sửa cây đơn vị

- [x] **12. Cập nhật cấp của cây con.** Khi đổi đơn vị cha hoặc chuyển một nhánh về gốc, cập nhật `level` của nút và toàn bộ hậu duệ trong cùng giao dịch. Giữ kiểm tra chu trình trong `server/src/units/units.service.ts`.

**Nghiệm thu.** Chuyển nhánh nhiều cấp lên và xuống, thử gán cha là hậu duệ và mô phỏng lỗi giữa giao dịch. Kiểm tra cây, danh sách lọc theo đơn vị và tag, bảo đảm không trùng người hoặc thay đổi danh sách phiên đã chốt.

## Đợt 2 · QR động trên dashboard và Android

- [x] **1. Cấp và hiển thị QR.** Tham khảo `dynamic-qr.service.ts` và kiểm thử trên `main`. Chỉ cho chủ phiên đang mở lấy mã. Ký HMAC theo phiên và thời hạn 30 giây bằng `ATTENDANCE_QR_SECRET` riêng, tối thiểu 32 byte. Kiểm tra hạn theo giờ máy chủ, trả `Cache-Control: no-store`, không ghi token vào log. Dashboard tự đổi mã và dừng khi đóng hoặc hủy phiên.
- [x] **2. Quét QR.** Mobile gửi `qrToken` tùy chọn cùng mẫu GPS mới qua API điểm danh hiện có. Một mã dùng được cho nhiều participant. Mỗi người chỉ được ghi nhận một lần trong phiên. Giữ luồng GPS và duyệt tay cho client cũ hoặc khi camera không khả dụng.

**Đề xuất thử nghiệm cho vùng biên.** Gọi `d` là khoảng cách tới tâm, `a` là sai số GPS hợp lệ và `R` là bán kính, cùng tính bằng mét. Bảng chỉ áp dụng khi các kiểm tra khác đều đạt.

| Vị trí | Không có QR | Có QR hợp lệ |
| --- | --- | --- |
| `d + a ≤ R` | Có mặt | Có mặt |
| `d - a > R` | Từ chối | Từ chối |
| Còn lại, chỉ vướng `UNCERTAIN_BOUNDARY` | Chờ duyệt | Thử nghiệm cho phép ghi nhận |

QR có thể bị chuyển tiếp trong thời gian còn hiệu lực. Giữ nguyên xử lý GPS yếu, dữ liệu cũ, vị trí giả, rủi ro thiết bị và quyết định đã khóa. Khi tín hiệu yếu, cho phép lấy lại vị trí hoặc gửi yêu cầu duyệt theo quy tắc hiện hành.

**Nghiệm thu.** Thử hai mốc bằng nhau trong bảng, mã sai phiên, hết hạn, bị sửa, mất mạng, quét lặp, hai người dùng chung mã và quét đồng thời với duyệt tay. Mã lỗi phải giữ yêu cầu đang chờ. Đối chiếu kết quả trên điện thoại thật, dashboard và PostgreSQL sau flush.

## Đợt 3 · Chốt phiên và đối soát

- [x] **3. Đóng ngay.** Chủ phiên có thể đóng phiên đang mở và giữ kết quả. Tách thao tác này khỏi hủy phiên. Ngừng nhận điểm danh và QR ngay, tính lại hạn duyệt và lịch flush theo giờ đóng mới cộng 10 phút. Kiểm tra lịch cũ chạy trễ.
- [x] **4. Hiệu chỉnh trước và sau flush.** Kiểm tra quyền trên phiên, lưu người sửa, thời điểm, lý do và trạng thái trước/sau. Trước flush, kiểm tra khóa khi sửa bộ đệm. Sau flush, cập nhật PostgreSQL và nhật ký trong cùng giao dịch. Giữ riêng luồng duyệt yêu cầu hiện có.
- [x] **5. Xuất Excel theo phiên.** Tham khảo `client/admin-dashboard/src/utils/export-session-records-to-excel.ts` trên `main`. Xuất hai trang tổng hợp và danh sách, đánh dấu số liệu tạm, tách chờ duyệt khỏi vắng mặt. Loại GPS thô và mã thiết bị.

**Nghiệm thu.** Thử đóng khi đang có lượt điểm danh, sửa đúng lúc flush và mô phỏng lỗi ghi nhật ký. Kiểm tra quyền giữa hai organizer. API chi tiết, bộ lọc, bảng tổng hợp và Excel phải phân biệt người chưa điểm danh, người đang chờ duyệt và người đã chốt vắng. Đối chiếu từng người và tổng số sau khi duyệt, từ chối, hết hạn duyệt và hiệu chỉnh.

## Đợt 4 · Tra cứu trên mobile

- [x] **7. Chi tiết phiên.** Hiển thị thời gian, chất lượng GPS của thiết bị, trạng thái, kết quả và hướng xử lý lỗi. Giữ ẩn tọa độ đích và bán kính với participant.
- [x] **8. Lịch sử cá nhân có phân trang.** Tách truy vấn phiên hiện hành khỏi lịch sử để trang chủ không tải toàn bộ dữ liệu cũ. Tận dụng `GET /v0/attendance-sessions/me` và `myAttendance`, giữ tương thích với client hiện có. Hiển thị thời điểm điểm danh, trạng thái duyệt và kết quả sau hiệu chỉnh. Kiểm tra không thiếu hoặc trùng phiên khi flush giữa hai lần tải trang.
- [x] **9. Lịch ngày và tuần.** Trước khi chốt danh sách, dùng tiêu chí hiện hành để xác định các phiên dự kiến của participant. Cập nhật khi đổi đơn vị, tag hoặc lịch. Sau khi chốt, dùng danh sách thực tế. Không khởi tạo danh sách sớm chỉ để hiển thị lịch.

**Nghiệm thu.** Đối chiếu trang chủ, chi tiết, lịch và lịch sử khi đổi ngày, đổi lịch, hủy, đóng, flush và mở lại ứng dụng. Đăng nhập tài khoản khác không được thấy dữ liệu của người trước.

## Đợt 5 · Thống kê điểm danh

- [x] **6. Báo cáo tổng hợp.** Hoàn thiện `StatisticsPage` với bộ lọc khoảng thời gian, phiên và người dùng theo quyền truy cập. Dùng chung công thức cho API, dashboard và Excel. Chốt tử số, mẫu số và cách xử lý đi muộn, vắng có phép, chờ duyệt, phiên chưa mở hoặc đã hủy. Phân biệt tỷ lệ thực sự tham dự với tỷ lệ hoàn thành nghĩa vụ. Đếm người chờ duyệt theo phiên để nhiều lần thử của một người không làm tăng số người.

**Nghiệm thu.** Dùng cùng bộ dữ liệu với đợt 3 để đối chiếu báo cáo, chi tiết và Excel trước và sau hiệu chỉnh. Thử khoảng thời gian trống và phiên không có người tham gia.

## Đợt 6 · Hồ sơ và đăng nhập

- [x] **10. Sửa hồ sơ cá nhân.** Chỉ cho cập nhật các trường được phép của chính mình. Máy chủ kiểm tra dữ liệu và chặn thay đổi vai trò hoặc quyền qua API hồ sơ.
- [x] **11. Ghi nhớ đăng nhập.** Truyền lựa chọn `rememberMe` từ màn hình đăng nhập vào hàm `login`. Chỉ dùng SecureStore để khôi phục phiên sau khi mở lại ứng dụng nếu đã chọn ghi nhớ và phiên còn hợp lệ. Kiểm tra đăng nhập lại khi bỏ chọn để tránh khôi phục phiên đã lưu trước đó. Không lưu mật khẩu.

**Nghiệm thu.** Thử cả hai lựa chọn sau khi khởi động lại, token hết hạn và đăng xuất. Kiểm tra đăng xuất trên một thiết bị vẫn giữ phiên hợp lệ trên thiết bị khác.

## Đợt 7 · Kiểm chứng và phát hành Android

### 14. Kiểm chứng hiệu năng và cache thiết bị

- [x] **14a. Cache thiết bị và ghi gộp lần sử dụng gần nhất.** Nạp theo danh sách đã chốt, chỉ dùng kết quả `TRUSTED` khi khớp người dùng, thiết bị, fingerprint và khóa công khai sau khi xác minh chữ ký và nonce. Khi thiếu hoặc nghi ngờ cache, kiểm tra lại PostgreSQL. Nếu không xác minh được thì không tự cấp quyền. Giữ đường đăng ký hiện có cho thiết bị mới.
- [x] **14b. Kiểm chứng thu hồi và phục hồi.** Vô hiệu hóa cache khi chặn, đặt lại, thay thế hoặc đổi thiết bị tin cậy. Thử thay đổi đồng thời với nạp cache và điểm danh, kể cả khi Redis lỗi. Không để khóa cũ lấy lại quyền sau thu hồi. Ghi gộp `lastSeenAt` theo thiết bị, giữ thời điểm mới nhất. Thử hủy phiên, nhiều phiên cùng dùng một thiết bị, dừng giữa lần ghi và chạy lại. Không cập nhật nhầm thiết bị đã thay thế.
- [x] **14c. Tải hỗn hợp.** Mở rộng kịch bản trong `server/perf` với đăng nhập, đọc `/me`, điểm danh, quét lại và làm mới dashboard đồng thời. Báo cáo riêng tải HTTP tổng và số lượt điểm danh đầu tiên. Đo p95 của `/me` khi tăng số phiên đang giữ bộ đệm và độ dài lịch sử. Đo thời gian flush, số lần thử lại và lỗi timeout cho phiên 50, 300 và 1.000 người trên cùng cấu hình.

**Nghiệm thu hiệu năng.** Thử tải trải đều nhiều phiên và tải dồn đầu giờ, gồm nhiều người dùng chung IP. Chạy lại đối chứng 10.000 người trên cùng cấu hình, dữ liệu và mức xác thực, cả khi cache nóng và khi phải đọc lại PostgreSQL. Ghi riêng độ trễ toàn lượt, số câu lệnh SQL, thời gian nạp và tổng ghi cuối phiên. Chỉ bật cache khi qua các ca thu hồi, phục hồi và đối soát. Nếu chưa đạt, giữ đường kiểm tra trực tiếp qua PostgreSQL.

### Phục hồi và phát hành

- [x] **15. Phục hồi và đối soát.** Thử lỗi Redis khi khởi tạo, hủy hoặc dời phiên đã khởi tạo, PostgreSQL lỗi khi flush và chạy lại tác vụ. Sau phục hồi, mỗi người trong danh sách phiên đã chốt có đúng một bản ghi. Không mất kết quả, ghi trùng hoặc tính chờ duyệt thành có mặt.
- [ ] **16. GitHub Actions CI.** Chạy build, kiểm tra kiểu, unit test và kiểm thử xuyên suốt với PostgreSQL, Redis riêng. Bảo đảm Jest nạp được Prisma bằng cấu hình của repo với `NODE_ENV=test`. Đặt `REDIS_SCHEDULER_TEST_URL` và `REDIS_BUFFER_TEST_URL` để chạy đủ kiểm thử bộ lập lịch và bộ đệm.
- [ ] **17. EAS Build APK.** Tạo bản Android cài được trên thiết bị thật. Kiểm tra đăng nhập, xác thực thiết bị, GPS, quét QR, duyệt và lịch sử trên bản cài đặt.

**Nghiệm thu Android.** Chạy trọn luồng tạo phiên → điểm danh → duyệt → đóng → flush → hiệu chỉnh → xem lịch sử và xuất Excel. Đối chiếu dữ liệu sau tải và sau phục hồi trước khi phát hành.

## Đợt 7A · Độ tin cậy và giám sát vận hành

- [x] **22. Tự đối soát phiên quá hạn flush.** Định kỳ tìm trong PostgreSQL các phiên đã qua hạn duyệt, chưa hủy và chưa có `flushed_at`, kể cả khi `schedule_pending` đã được xóa. Kiểm tra lại lịch mới nhất trước khi thử lại. Dùng cơ chế khóa và đối chiếu danh sách của đợt 0. Nếu thiếu dữ liệu, giữ phần còn lại và cảnh báo để đối soát thủ công.
- [x] **23. Đồng bộ giờ máy chủ.** Dashboard và mobile ước tính độ lệch đồng hồ từ phản hồi API, cập nhật lại khi kết nối lại hoặc mở lại ứng dụng. Dùng giờ đã hiệu chỉnh để hiển thị giờ mở, đóng và đếm ngược QR. Máy chủ vẫn quyết định hiệu lực của phiên và mã.
- [x] **24. Giám sát hệ thống điểm danh.** Cho quản trị viên theo dõi độ trễ API, tỷ lệ từ chối theo lý do, phiên quá hạn flush, hàng đợi Redis và lỗi tác vụ. Cảnh báo kèm mã phiên và hướng xử lý khi có thể xác định phiên liên quan. Không đưa token, tọa độ hoặc thông tin thiết bị cá nhân vào số liệu giám sát.

**Nghiệm thu.** Xóa tác vụ flush sau khi đã xác nhận đặt lịch trong môi trường thử. Chạy đối soát đồng thời với tác vụ cũ, xác nhận mỗi người chỉ có một bản ghi. Thử thiếu một kết quả, dời giờ đóng và hủy phiên. Kiểm tra cảnh báo xuất hiện rồi hết sau phục hồi. Chỉnh đồng hồ thiết bị nhanh và chậm để kiểm tra thời gian hiển thị và hạn QR.

## Đợt 7B · Trải nghiệm organizer

- [x] **25. Danh mục địa điểm điểm danh.** Lưu tên, tọa độ tâm, bán kính mặc định, địa chỉ, ghi chú và trạng thái sử dụng. Khi tạo phiên, organizer có thể chọn địa điểm có sẵn hoặc chọn trực tiếp trên bản đồ. Lưu riêng tâm và bán kính của từng phiên để thay đổi danh mục không làm đổi phiên đã tạo.
- [x] **26. Theo dõi trực tiếp và trình chiếu QR.** Hiển thị QR lớn, đếm ngược đến lần đổi mã, số người đã điểm danh trên tổng danh sách và số người chờ duyệt. Thử cập nhật mỗi 5 giây khi đang xem phiên mở, chỉ tải lại dữ liệu khi có thay đổi. Giữ danh sách lượt mới nhất trong màn hình riêng của organizer để tránh chiếu thông tin cá nhân.
- [x] **27. Lịch sử từng lần thử trong phiên.** Từ chi tiết phiên, cho organizer xem theo từng người các lần gửi, thời điểm, lý do từ chối, quyết định duyệt và hiệu chỉnh. Tận dụng nhật ký hoạt động hiện có. Phân biệt kết quả từng lần thử với kết quả cuối cùng.

**Nghiệm thu.** Sửa hoặc ngừng sử dụng địa điểm sau khi tạo phiên và đối chiếu vùng GPS cũ. Thử quét sai mã, quét lại thành công rồi hiệu chỉnh. Lịch sử phải đủ diễn biến và tổng số chỉ tính người đó một lần. Kiểm tra quyền giữa hai organizer, mức tải khi phiên không đổi và việc dừng hiển thị QR khi đóng hoặc hủy.

## Đợt 7C · Trải nghiệm participant trên mobile

- [x] **28. Thông báo trong ứng dụng.** Báo phiên mới, sắp mở, thay đổi lịch, hủy phiên, kết quả duyệt hoặc hiệu chỉnh. Cho phép mở đúng phiên từ thông báo và đánh dấu đã đọc theo tài khoản. Cập nhật lời nhắc khi lịch thay đổi.
- [x] **29. Thống kê cá nhân.** Cho participant lọc theo thời gian và trạng thái, xem tổng số phiên, số lần có mặt, đi muộn, vắng, có phép và hai tỷ lệ của mục 6. Tính trên toàn bộ khoảng lọc, tách số liệu tạm và cho phép mở lịch sử tương ứng.
- [x] **30. Kiểm tra điều kiện trước khi điểm danh.** Hiển thị tình trạng kết nối, quyền vị trí, chất lượng GPS và đăng ký thiết bị. Chỉ kiểm tra quyền camera khi chọn quét QR. Hướng dẫn cách khắc phục và kiểm tra lại khi quay về từ cài đặt. Giữ luồng GPS và duyệt tay khi camera không dùng được.

**Nghiệm thu.** Đổi lịch, hủy, duyệt và hiệu chỉnh khi ứng dụng đang đóng. Khi mở lại, kiểm tra thông báo không trùng hoặc nhắc theo lịch cũ. Đổi tài khoản để kiểm tra cách ly dữ liệu. Đối chiếu thống kê nhiều trang với dashboard. Thử mất mạng, tắt GPS và từ chối quyền camera trên Android thật.

## Đợt 7D · Quản lý quy mô lớn

- [x] **31. Nhập Excel/CSV.** Cung cấp tệp mẫu, xem trước và báo lỗi theo dòng khi nhập người dùng, gán đơn vị hoặc tag phục vụ điểm danh. Phân biệt mã trùng, mã chưa tồn tại và dữ liệu ngoài quyền quản lý. Chỉ áp dụng các thay đổi đã xác nhận, giữ nguyên danh sách phiên đã chốt.
- [x] **32. Lịch điểm danh định kỳ.** Tạo chuỗi phiên theo thứ trong tuần, khung giờ, khoảng ngày, địa điểm và tiêu chí người tham gia. Xem trước các ngày và cảnh báo trùng trước khi tạo. Cho phép sửa hoặc hủy một lần hoặc các lần chưa mở, giữ quy tắc khóa danh sách của từng phiên.
- [x] **33. Theo dõi người thường xuyên vắng.** Theo khoảng thời gian và phạm vi phiên được phép xem, hiển thị số lần vắng đã chốt trên tổng số phiên phải tham gia, lọc theo ngưỡng và mở các phiên liên quan. Tách vắng có phép, chờ duyệt và chưa điểm danh. Cập nhật sau hiệu chỉnh, không tự cộng điểm rủi ro gian lận.

**Nghiệm thu.** Nhập lại cùng tệp và gửi lại yêu cầu tạo lịch để kiểm tra không phát sinh người, liên kết hoặc phiên trùng. Đổi thành viên nhóm giữa hai lần điểm danh, sửa riêng một phiên rồi hủy phần còn lại. Đối chiếu báo cáo vắng với từng kết quả đã chốt trước và sau hiệu chỉnh.

## Đợt 8 · Khi hỗ trợ iOS

- [ ] **13. Apple App Attest.** Chuyển phần đăng ký và xác minh ứng dụng iOS phù hợp với luồng xác thực hiện có. Kiểm thử trên thiết bị thật với xác nhận hợp lệ, phát lại, dịch vụ gián đoạn và thiết bị không hỗ trợ. Xác nhận Android vẫn dùng Play Integrity.

## Đợt 9 · Khi có hệ thống ngoài cần tích hợp

- [ ] **18. Tạo phiên.** Hệ thống ngoài ánh xạ dữ liệu sang tiêu chí người tham gia, thời gian và vùng GPS. Tạo phiên theo quyền organizer, tránh tạo trùng khi gửi lại.
- [ ] **19. Tra cứu bằng `externalId`.** Giới hạn truy vấn theo hệ thống tích hợp và quyền trên phiên.
- [ ] **20. Lấy kết quả.** Đối chiếu theo mã người dùng sau flush và đọc lại sau hiệu chỉnh.
- [ ] **21. Hủy phiên.** Áp dụng cùng quyền và quy tắc hủy của standalone. Kiểm tra gửi lặp và từ chối thao tác trên phiên của bên khác.

**Nghiệm thu.** Thử đủ bốn thao tác với dữ liệu mẫu. Khi ngắt hệ thống ngoài, luồng Android vẫn chạy độc lập.

## Ngoài phạm vi

- Loại Dual Anchor GPS, Lecturer Location Verification và định vị theo phòng học khỏi kế hoạch.
- LMS quản lý cơ sở, tòa nhà, phòng học, môn học, tín chỉ, học kỳ, lớp học phần, đăng ký học, phân công giảng dạy, thời khóa biểu và điểm học tập. Danh mục địa điểm và lịch lặp của standalone chỉ phục vụ tạo phiên điểm danh.
- Không chuyển chế độ bỏ qua xác thực thiết bị trên Expo Go hoặc cơ chế nạp chính sách động.
- Chưa chuyển sang Fastify, tách API và worker, triển khai hàng đợi riêng cho từng lượt, mặc định nhiều replica hoặc phân mảnh Redis. Chưa đặt mục tiêu loại bỏ mọi truy vấn PostgreSQL. Khi đề xuất thay đổi, ghi rõ nút thắt, số đo đối chứng, tình huống lỗi mới, cách phục hồi và chi phí vận hành.

## Quy ước triển khai

Các đợt Android đến hết 7D dùng chung nhánh hiện tại. Khi cần tách nhánh cho đợt 8 hoặc 9, tạo từ `standalone` đã nhận các thay đổi cần thiết. Đọc toàn bộ [quy ước repo](../docs/conventions/) trước khi sửa code. Giữ `ApiResponse<T>`, mã lỗi dùng chung và `User.id` khi kiểm tra chủ phiên. Cập nhật `packages/shared`, client liên quan, [tài liệu API](../docs/api.md) và kiểm thử cùng mỗi thay đổi hợp đồng. Nếu cần migration, kèm cách nâng cấp và khôi phục dữ liệu. Triển khai API tương thích trước dashboard và mobile.
