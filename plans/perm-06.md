# PERM-06 · Biên bản nghiệm thu ngày 18–19/12/2026

**Phạm vi nghiệm thu là localhost.** Dùng bản mới nhất trong workspace, gồm thay đổi chưa commit. SHA Git dưới đây là mốc gốc. Không có môi trường production.

| Thành phần | Mốc và kết quả |
|---|---|
| Standalone | `620d42588d85471132cfbaaa4f58becc136461b5` cộng thay đổi tại workspace |
| LMS Deno | `dfaaeb79912f7be876608ddef3a6b56a4cbaaea2` dùng làm fixture độc lập |
| SDK | `@gps-attendance/sdk@0.1.0-alpha.1`, SHA-256 `23292cceccdfc2bcd60e4cbfa1c1ef862a1a8b84079455880e80b4b82071f665` |
| Môi trường | Node 24.18.0, Deno 2.9.8, PostgreSQL 16 Alpine, Redis 7.4 Alpine. 20 migration trên DB mới. Integrity tắt trong E2E |
| Build và kiểu dữ liệu | `pnpm build`, tsc server/test, mobile, SDK đạt. Vite cảnh báo chunk trên 500 kB |
| Test | 333 Jest trong 51 suite, gồm 9 ca PostgreSQL, 4 E2E, 131 dashboard, 1 mobile, 23 SDK. Cùng 23 test SDK chạy lại từ tệp cài độc lập |
| Hợp đồng | 84 method và path tại PERM-00 được so với Swagger sau chuyển prefix. Thêm catalog, access và 6 route quản lý nhóm. 12 thao tác tích hợp khớp permission trong OpenAPI. Đã so sánh 39 schema cũ và 84 operation bằng Swagger của các bản biên dịch |

## Cập nhật sau khi tách adapter · 19/12/2026

Kết quả Android và tải ở dưới thuộc bản trước khi tách. [Adapter quản lý quyền](../adapters/access/README.md) hiện chạy ngoài NestJS. Server còn 86 route, không có API nhóm. Đã kiểm tra DB mới và nâng cấp 14 tài khoản. Gỡ nhóm cuối trả 401 với cùng JWT, gán lại cho phép đọc hồ sơ và quyền điểm danh. Đã kiểm tra proxy Vite, dashboard vẫn tải được hồ sơ và ẩn quản lý nhóm khi adapter ngừng chạy. Đã chạy lại build, 331 test server, 4 E2E, 3 test adapter và 131 test dashboard trên localhost.

## Bằng chứng

- [Kiểm thử quyền trực tiếp](../server/test/attendance.e2e-spec.ts) và [kiểm thử adapter](../adapters/access/app.test.ts) kiểm tra nhóm mặc định, nhóm chỉ đọc, đổi tên, gỡ nhóm, tài khoản khóa, JWT cũ và hai lần thêm thành viên đồng thời.
- [Kiểm thử tích hợp](../server/test/integration.e2e-spec.ts) tạo hai nguồn trùng mã D, O và S. Khóa B bị từ chối tại A. ID phiên B không lấy được challenge. A ký P-256, ghi present, dịch thời gian đóng của fixture qua cửa sổ duyệt rồi flush vào PostgreSQL và đọc finalized. Gỡ phân công trả 404. Trợ giảng hủy phiên trả 403. Thu hồi khóa A trả 401. Phiên B vẫn nguyên trạng.
- Deno khởi tạo SQLite trong bộ nhớ bằng seed LMS, đồng bộ đơn vị, người và lớp, tạo phiên theo roster thật của lớp mẫu, đọc lại, chặn người tạo lớp khác bằng 404 và hủy phiên. Branch LMS gốc giữ nguyên. Luồng router, outbox và ứng dụng mobile LMS đang chạy chưa được thay thế.
- [Kiểm tra gói](../packages/attendance-client/sdk/check-package.mjs) cài offline ngoài workspace, kiểm tra kiểu mobile với đường dẫn trỏ vào gói đã cài. [E2E SDK](../server/test/integration-consumers.ts) dùng cùng archive trên Node và Deno, chuyển HTTP tới NestJS trên loopback. Đây là proxy kiểm thử, chưa xác minh TLS ngoài môi trường thật.
- Chạy lại theo [CI](../.github/workflows/attendance.yml) trên DB và Redis trống dành riêng cho test. Đặt `SDK_TEST_DENO=1` trước `pnpm test:sdk`. Đặt `SDK_LMS_DIR` trỏ tới đường dẫn tuyệt đối của `demo/lms` ở SHA trên khi chạy E2E. Không đặt biến DB kiểm thử trỏ tới môi trường vận hành.

## Đối chiếu bản chạy thử

Image API và worker dùng chung tiến trình, build bằng `server/Dockerfile.perf`. Digest local `sha256:7cd2c647ea922c90e632d4c2340e7f7b4d784f8e35d161265c3572186558b8f6`. Đã chạy migration và seed trong mạng Docker nội bộ với database stage06 và Redis riêng. Health trả 200, đăng nhập được, hồ sơ có attendance.checkin và không có role. Truy cập API nhóm bằng tài khoản đó trả 403. Không mở cổng ra ngoài, không đẩy image lên registry. Đây là image đo thử, không dùng seed demo ở môi trường thật.

[So sánh hợp đồng](../docs/benchmark-20261216/compare-openapi.cjs) nhận ba file Swagger JSON theo thứ tự Standalone gốc, ứng viên và LMS. Chạy bằng Node ở gốc repo. So sánh object và sắp xếp enum, required. Giữ operationId của 12 endpoint tích hợp và kiểu mảng của hai route duyệt. Ngoại lệ v2 gồm prefix, groupId khi lập tài khoản, bỏ role của người đồng bộ và organizerCode của phiên, báo cáo, kiểm tra chuỗi, bán kính, tham số lọc lịch, nhóm tài liệu và mô tả response. Rà các ngoại lệ này khi duyệt bản phát hành. Swagger chỉ phản ánh các kiểu có metadata, đối chiếu body thực tế bằng E2E.

## Tải đối chứng

Dùng cùng [driver](../docs/benchmark-20261216/permissions.cjs) cho hai bản local. PostgreSQL 16 giới hạn 2 CPU, 2 GiB và Redis 7.4 giới hạn 1 CPU, 512 MiB cho mỗi bản. Node chạy chung máy Windows với driver, không ghim CPU. Pool 15. Mỗi lượt làm nóng 20 người rồi phát 200 lượt mới cách nhau 20 ms. Một lượt gồm challenge, ký P-256 và submit. Integrity tắt, vị trí fixture. Kiểm tra danh sách present trong Redis khớp đúng 220 người sau mỗi lượt.

| Thứ tự | API | p50 ms | p95 ms | Lỗi | SELECT / UPDATE / INSERT | CPU Node ms | RSS đỉnh KiB |
|---|---|---:|---:|---:|---|---:|---:|
| 1 | /v2 | 109.44 | 278.9 | 0/200 | 1176 / 400 / 400 | 3265 | 241228 |
| 2 | /v0 | 21.86 | 29.16 | 0/200 | 1200 / 400 / 200 | 1985 | 257064 |
| 3 | /v0 | 30.52 | 42.66 | 0/200 | 1198 / 400 / 200 | 2562 | 256400 |
| 4 | /v2 | 34.96 | 50.07 | 0/200 | 1200 / 400 / 400 | 3359 | 236020 |
| 5 | /v2 | 31.93 | 45.39 | 0/200 | 1194 / 400 / 400 | 3187 | 257568 |
| 6 | /v0 | 23.81 | 79.16 | 0/200 | 1192 / 400 / 200 | 2421 | 257788 |

Không loại lượt chậm. Trung vị p95 tăng từ 42,66 lên 50,07 ms (+17,4%). Một lượt v2 đạt 278,90 ms. Số lệnh PostgreSQL trung bình tăng từ 8,98 lên 9,95 mỗi lượt tính cả audit và job nền trong cửa sổ đo. Số SELECT thay đổi theo lô xác thực. Đã thay tổng hợp toàn bộ dòng role bằng ba trường cần dùng, gộp kết quả và sự kiện quyền cùng request khi không có cờ rủi ro. Trước tối ưu mỗi 200 lượt v2 có 600 INSERT, sau tối ưu còn 400, trong đó 200 là audit khi xin challenge. Giữ audit và kiểm tra thu hồi từng request. Đối soát sau cả sáu lượt mỗi bản, gồm chạy thử và làm nóng, cho thấy cả hai đều có 1.320 CHECK_IN_VALID. V2 có đủ 2.640 sự kiện attendance.checkin cho challenge và submit. Độ trễ còn dao động, cần đo lại trên runner ổn định trước phát hành. Không so sánh số này với bài dồn 10.000 người hay thời gian GPS trên Android.

Để chạy lại, build từng SHA trong thư mục tách biệt, tạo riêng DB trống tên verified trên loopback, bật pg_stat_statements rồi migrate. Đặt DATABASE_URL, REDIS_HOST=127.0.0.1, REDIS_PORT riêng, JWT_SECRET và ATTENDANCE_QR_SECRET thử, ATTENDANCE_SOURCE_ID=1, DB_POOL_MAX=15, NODE_ENV=test, INTEGRITY_MODE=off. Từ thư mục server mỗi bản chạy Node với đường dẫn tuyệt đối đến driver trên nhánh v2. Đặt SPEC_OUT để lưu Swagger. Thêm --health để chạy smoke không tạo tài khoản. Đã khởi động theo thứ tự cũ → mới → cũ với kết nối riêng, health 200 cả ba lần. Đây là diễn tập trước khi mở ghi, chưa thử khôi phục khi có dữ liệu mới ở production.

## Android thật qua USB · 19/12/2026

[Ca thử SDK-06](../client/mobile-client/test/perm06/README.md) chạy trên Xiaomi 2312DRA50G, Android 14, arm64-v8a. APK thử dùng SDK đóng gói, cùng tên gói và chứng chỉ với ứng dụng đã cài. SHA-256 của APK thử là `0d7b275ab105e925b716dc71c0ce7f89849a103f78271fc5a376b4400515089b`. API dùng HTTP loopback qua adb reverse, tài khoản mẫu, GPS thật, Android Keystore và Play Integrity với chính sách sideload.

- Một challenge, kết quả VALID. Audit có một CHECK_IN_VALID và hai attendance.checkin. Chứng chỉ và challenge đều khớp.
- Sau khi phiên đóng, tiến đồng hồ riêng của worker thử thêm 11 phút để qua cửa sổ duyệt 10 phút. Hàng đợi từ 1 về 0, không lỗi hay thử lại. PostgreSQL có flushed_at và đúng một bản ghi present có checked_in_at. Buffer Redis trống.
- Đã khôi phục APK trên máy và đối chiếu SHA-256 với bản sao lưu, gỡ chuyển tiếp USB và dọn DB cùng Redis tạm. Build lại APK giao diện chính từ workspace, dùng lại thư viện native arm64 đã biên dịch. SHA-256 `40243e5244de795354f361ba74940dfd7ac0abc9013f2ff650ad69374bafc8b0`. Đã kiểm tra bundle không chứa ca USB. Đã cài APK này lên máy, đối chiếu SHA-256 và mở đến màn hình đăng nhập. Giữ lại bản mới theo yêu cầu.

### Kiểm thử giao diện chính

Cùng mã giao diện chính, build riêng với API localhost qua USB và HTTP cho phép trong bản thử. Đăng nhập participant01, chọn phiên PERM-06 UI Android và bấm **Điểm danh ngay**. Ứng dụng báo thành công, chuyển sang **Đã điểm danh** và giữ kết quả lúc 00:09:19 trong Lịch sử sau khi đóng phiên. Tài khoản hiển thị 1/3 phiên hợp lệ. Audit có một CHECK_IN_VALID với Integrity valid. Sau khi tiến đồng hồ worker thử 11 phút, PostgreSQL ghi đúng một bản ghi present có thời gian, không còn job hoặc buffer. Đã đăng xuất tài khoản thử trước khi cài APK mặc định. Chưa kiểm thử điểm danh qua API HTTPS mặc định.

## Đối soát localhost và giới hạn

Nếu sau này phát hành, cần cố định SHA của ứng viên, kiểm tra lại độ trễ và chạy thêm luồng LMS qua HTTPS với tài khoản trường, đăng nhập lại, mất mạng, thu hồi và chính sách Play Store. Các ca này nằm ngoài bài thử USB.

- [x] Ghi mốc Git, digest image cục bộ, SHA-256 SDK và APK. So sánh hợp đồng OpenAPI.
- [x] Chạy SDK-06 trên Android thật và đối soát sau chốt phiên.
- [x] Đo cùng cấu hình tải trên SHA gốc và bản ứng viên. Ghi p95, số lỗi trên tổng lượt, số truy vấn mỗi check-in, tài nguyên CPU/RAM và cấu hình pool. Xem kết quả và giới hạn phía trên.
- [x] Kiểm tra cách ly nguồn, thu hồi, audit, hàng đợi và kết quả chốt trên dữ liệu thử.

## Tham khảo nếu cần chuyển phiên bản có dữ liệu thật

1. Sao lưu DB và Redis cũ. Dừng tiếp nhận ghi, chờ job đang chạy kết thúc, đối chiếu roster, bản ghi, review, lịch chờ và buffer. Giữ nguyên kho cũ.
2. Tạo DB và Redis mới tách biệt. Chạy migration trên DB chưa có người dùng. Chuẩn bị nguồn, giới hạn, khóa, nhóm và tài khoản đã được duyệt theo [hướng dẫn](../docs/integration/permissions-v2.md). Không dùng tài khoản demo trong production.
3. Khởi động API và worker cùng phiên bản và cùng nguồn, kiểm tra health, audit và job. Thử đăng nhập, tạo phiên, ký, chốt, đọc kết quả, từ chối chéo nguồn và thu hồi. Chỉ mở ghi sau khi đối soát đủ.
4. Nếu chưa mở ghi, dừng bộ mới rồi chuyển đồng bộ client, API, worker và kết nối dữ liệu về bản cũ. Nếu đã có ghi mới, dừng ghi và worker, lưu cả hai DB, Redis và audit để đối soát theo nguồn và mã ngoài trước khi quyết định quay lui. Không reset dữ liệu.
