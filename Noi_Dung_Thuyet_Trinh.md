# Nội dung thuyết trình bảo vệ đồ án – 24 slide

**Thời lượng:** 15 phút | **Phong cách:** Tech Architecture – Dark Blue

**Mức độ hoàn thiện nội dung thuyết trình:** **100%** theo khung 24 slide đã xác định.

**Phân biệt rõ:** Con số này là mức hoàn thành nội dung trình bày; không đồng nghĩa toàn bộ BLE/Attestation/Redis Sentinel đã được nghiệm thu trên thiết bị và hạ tầng production.

**Cách sử dụng:** Mỗi slide gồm **Thông điệp cần nói**, **Nội dung chính** và **Sơ đồ minh họa**. Sơ đồ là phương tiện trực quan, không thay thế phần giải thích của người thuyết trình.

---

# Lời thuyết trình đề xuất — 15 phút

Phần này là kịch bản dùng trực tiếp, với mỗi slide khoảng 35–45 giây. Khi nói, người thuyết trình có thể thay các câu con bằng thao tác demo nhưng cần giữ nguyên ba mối kết luận: đã triển khai gì, đã kiểm thử gì và chưa nghiệm thu gì.

## Slide 1 — Trang bìa

“Xin kính chào quý thầy cô và hội đồng. Nhóm em xin trình bày đồ án: **Hệ thống điểm danh thông minh định vị GPS và chống gian lận đa tầng**.

Đề tài được thực hiện bởi ba thành viên: Phạm Nguyễn Ngọc Phước, Phan Lê Xuân Mạnh và Mai Quý Phước. Mục tiêu của đồ án không chỉ là ghi nhận sinh viên có mặt, mà còn kiểm tra nơi điểm danh, thời gian điểm danh, thiết bị và lịch sử xử lý để giảm các trường hợp điểm danh hộ hoặc giả lập vị trí.”

## Slide 2 — Bài toán thực tiễn và mục tiêu

“Điểm danh truyền thống gặp nhiều hạn chế. Điểm danh bằng giấy tốn thời gian và khó truy vết; QR tĩnh có thể chụp hoặc chia sẻ; GPS đơn lẻ có thể bị Fake GPS hoặc bị sai do môi trường trong nhà.

Ngoài ra, khi nhiều sinh viên check-in cùng lúc đầu buổi học, ghi trực tiếp từng giao dịch xuống cơ sở dữ liệu có thể tạo áp lực lock và tăng độ trễ.

Đồ án đặt ba mục tiêu: xác thực nhiều tín hiệu, tiếp nhận tải đột biến có kiểm soát và lưu trữ dữ liệu để giảng viên hoặc quản trị viên có thể đối soát. Giải pháp kết hợp Mobile, Admin Dashboard, Backend, Redis và PostgreSQL.”

## Slide 3 — Định vị Haversine

“Ở backend, hệ thống không dựa hoàn toàn vào kết quả `inside` do mobile tự trả về. Server lấy kinh độ, vĩ độ và độ chính xác GPS, sau đó tính khoảng cách từ thiết bị đến tâm geofence bằng công thức Haversine.

Gọi d là khoảng cách đo được, a là sai số GPS và r là bán kính phiên. Nếu d cộng a không vượt quá r, vị trí được phân loại `INSIDE`. Nếu d trừ a đã vượt r, nghĩa là vị trí vẫn ngoài ngay cả khi tính sai số theo hướng có lợi nhất, hệ thống phân loại `OUTSIDE` và từ chối.

Nếu vùng sai số cắt qua ranh giới, hệ thống phân loại `UNCERTAIN`, không kết luận quá sớm. Vị trí cũ hoặc lệch đồng hồ quá giới hạn cũng không được chấp nhận.”

## Slide 4 — Neo kép và BLE theo tầng

“Với trường hợp GPS ở ranh giới, hệ thống cung cấp hai bằng chứng bổ sung. Thứ nhất là neo kép: giảng viên xác minh vị trí thực tế của lớp, sau đó backend so sánh vị trí sinh viên với neo đó.

Thứ hai là BLE. Beacon được phát theo tầng, chứa định danh phiên, tầng và token xoay vòng. Sinh viên quét đồng thời GPS và BLE; backend kiểm tra lại session, tầng, token và RSSI. QR động 30 giây được giữ làm phương án dự phòng trong giảng đường.

Cần lưu ý rằng BLE RSSI chịu ảnh hưởng bởi tường, vật liệu, nhiễu và thiết bị; nó là tín hiệu hỗ trợ, chưa phải bằng chứng tuyệt đối. Nhóm chưa có kết quả đo nhận diện tầng bằng thiết bị thật nên không khẳng định tỷ lệ chính xác 98% hoặc 100%.”

## Slide 5 — Chứng thực phần cứng

“Chứng thực thiết bị được thực hiện bằng Play Integrity trên Android và App Attest trên iOS.

Backend cấp nonce gắn với người dùng, phiên và thiết bị. Challenge này có thời gian sống ngắn và chỉ được tiêu thụ một lần. Client tạo attestation dựa trên nonce, rồi server mới xác minh bằng chứng nhận được.

Với iOS, bộ đếm assertion phải tăng đơn điệu để phát hiện replay. Trạng thái thiết bị trong Redis hoặc PostgreSQL cũng giúp phát hiện hai tài khoản dùng chung một thiết bị trong cùng phiên.

Attestation chỉ xác minh tính toàn vẹn của môi trường ứng dụng hoặc thiết bị; nó không tự chứng minh người dùng đang đứng tại tọa độ nào. Hệ thống vì vậy kết hợp attestation với GPS, thời gian, mock-location và device usage.”

## Slide 6 — Phiên đăng nhập và bảo mật tài khoản

“Trong hệ thống, `Account` đại diện cho thông tin đăng nhập, còn `User` đại diện cho danh tính học vụ. JWT access token mang `User.id`, không dùng `Account.id` cho truy vấn nghiệp vụ.

Refresh token được lưu dưới dạng hash cùng JTI và family ID. Khi refresh, server tạo mã mới và thu hồi mã cũ. Nếu phát hiện mã cũ được dùng lại trong cùng family, toàn bộ family có thể bị thu hồi.

Hệ thống hỗ trợ bcrypt, Google OAuth và luồng quên mật khẩu OTP email đồng nhất trên cả **Mobile và Web Dashboard (`/forgot-password`)**. OTP là mã sáu số, thời hạn 300 giây, cooldown 60 giây và khóa sau năm lần nhập sai; sau khi đổi mật khẩu thành công, toàn bộ refresh session cũ bị thu hồi và ghi audit `PASSWORD_RESET`.”

## Slide 7 — Hạ tầng chịu tải và xử lý bất đồng bộ

“Slide này cần tách hai luồng dữ liệu. Thứ nhất là luồng attempt: yêu cầu check-in được ghi tạm trong Redis, xử lý verdict, sau đó Worker ghi lịch sử và bằng chứng xuống PostgreSQL.

Thứ hai là trạng thái live của phiên: roster và trạng thái present/absent được giữ trong attendance buffer để dashboard đọc nhanh. Sau khi phiên đóng và kết thúc cửa sổ REVIEW, hệ thống mới flush buffer và chốt dữ liệu cuối.

Vì vậy, Redis không phải nguồn dữ liệu lâu dài. PostgreSQL vẫn là nguồn bền vững; ở stack triển khai mới nhất, hệ thống đã tách riêng **`redis` chính** (queue/lock/buffer, `noeviction`, AOF `everysec`) và **`redis-cache`** (cache nóng `allkeys-lru`, tắt AOF/RDB) thông qua `RedisCacheService`, tự động fallback về Redis chính khi chưa cấu hình biến môi trường riêng.

Backpressure sẽ trả HTTP 503 khi attempt backlog vượt 2.000; Nginx ở biên đồng thời giới hạn tốc độ (`limit_req_zone`/`limit_conn_zone`), nén `gzip`, giới hạn payload `10m` và gắn security headers. Đây là cơ chế bảo vệ hệ thống, không phải cam kết tất cả request luôn được xử lý.”

## Slide 8 — Công nghệ sử dụng

“Backend sử dụng NestJS 11, Fastify và Prisma 7. PostgreSQL lưu dữ liệu quan hệ; Redis xử lý queue, Lua, cache và lease. Mobile dùng React Native với Expo; Dashboard dùng React và Vite.

Các gói dùng chung được đặt trong `@gps-attendance/shared`, gồm DTO, kiểu dữ liệu và error code. Nhờ đó, Mobile, Dashboard và Backend sử dụng cùng hợp đồng dữ liệu.

Prometheus thu metric, Grafana hiển thị queue và latency, k6 tạo tải; GitHub Actions kiểm tra build, test và Docker image.”

## Slide 9 — Yêu cầu chức năng và phi chức năng

“Yêu cầu chức năng được chia theo tác nhân. Participant dùng mobile để xem phiên và check-in; Organizer quản lý phiên và thẩm định REVIEW; Admin quản lý dữ liệu nền; Integration Client đồng bộ qua API.

Yêu cầu phi chức năng bao gồm latency, throughput, toàn vẹn dữ liệu, bảo mật và khả năng quan sát. P95 nhỏ hơn 250 ms là ngưỡng trong một số benchmark nội bộ, không phải SLA production.

Trong cấu hình laptop, nhóm tham chiếu dải vận hành 80–100 request mỗi giây. Mức 150 hoặc 250 request mỗi giây là benchmark local hoặc mô phỏng, không được hiểu là năng lực đã nghiệm thu cho production.”

## Slide 10 — RBAC và Use Case tổng quát

“Luồng bắt đầu khi Admin chuẩn bị Campus, Building, Room, lớp học phần, roster và lịch. Organizer chọn lớp và tạo phiên, hệ thống lấy tọa độ và bán kính từ Location Registry.

Khi phiên mở, Participant gửi GPS, timestamp, thiết bị, integrity và bằng chứng BLE hoặc QR. Backend kiểm tra phiên, thời gian, roster, số lần thử, trùng thiết bị, mock-location, attestation và geofence.

Kết quả hợp lệ thành VALID, kết quả chưa đủ bằng chứng thành REVIEW, còn trường hợp vi phạm cứng bị REJECTED. Organizer xử lý REVIEW hoặc sửa trạng thái có lý do. Sau cửa sổ xem xét, worker hoặc scheduler flush dữ liệu và finalize phiên.”

## Slide 11 — Kiến trúc 4 khối

“Kiến trúc gồm bốn khối. Khối thứ nhất là client: Mobile, Admin Dashboard và hệ thống tích hợp.

Khối thứ hai là API: controller, guard, validation và policy. Khối thứ ba là Worker, Scheduler và Webhook. Khối thứ tư là dữ liệu: Redis, PostgreSQL và công cụ quan sát.

Mobile và Dashboard không truy cập trực tiếp Redis hoặc PostgreSQL. Backend là ranh giới tin cậy; mọi request vẫn phải qua authorization và validation dù giao diện đã ẩn chức năng.”

## Slide 12 — Luồng nóng Redis Lua

“Khi request đến, BackpressureGuard kiểm tra attempt backlog trước. Nếu backlog vượt giới hạn, API trả 503 và hướng dẫn retry sau năm giây.

Sau đó, API đọc session, roster và trạng thái thiết bị, tạo attempt pending, kiểm tra GPS, timestamp, mock-location, BLE, QR và attestation.

Lua script cập nhật attendance buffer và claim device theo thao tác nguyên tử trong Redis. Worker sau đó lấy tối đa 250 attempt theo từng shard và ghi history, integrity và dữ liệu khác xuống PostgreSQL.

Vì Redis và PostgreSQL là hai hệ thống riêng, luồng này không đảm bảo exactly-once một cách tự động. Hệ thống dùng idempotency key, unique constraint và acknowledgement sau khi persist thành công.”

## Slide 13 — Pool, Sharding và Sentinel

“Cấu hình pool của API và Worker được đặt riêng để tổng kết nối không vượt giới hạn PostgreSQL. API dùng 2 connection pool trong benchmark, Worker dùng 3.

Worker sharding chia attempt theo `sessionId mod shard count`. Mỗi shard dùng lease để tránh hai process xử lý cùng partition.

Redis Sentinel hỗ trợ phát hiện master và failover, nhưng không thay Redis Cluster và không bảo đảm dữ liệu không mất. Kiến trúc hiện benchmark dùng Redis Standalone; Sentinel vẫn chưa được nghiệm thu failover production.”

## Slide 14 — Bộ máy chấm điểm rủi ro

“Quyết định không dựa vào một điểm duy nhất. Policy hiện tại có ba trọng số: 40 điểm cho vị trí trong bán kính, 25 điểm cho không mock-location và 35 điểm cho toàn vẹn thiết bị.

Điểm từ 80 trở lên có thể thành VALID, từ 60 đến dưới 80 thành REVIEW, và dưới 60 thành REJECTED. Tuy nhiên mock-location và ngoài geofence là luật cứng, nên không được điểm cao cứu.

Ngưỡng này là chính sách nghiệp vụ, không phải xác suất gian lận đã được mô hình hóa. Hệ thống chưa dùng AI hoặc machine learning để tự hiệu chỉnh các ngưỡng này.”

## Slide 15 — Kiến trúc dữ liệu tổng thể

“PostgreSQL được chia theo các miền: danh tính, tổ chức (cây đơn vị phân cấp `Khoa → Lớp`), học vụ, địa điểm, phiên điểm danh, thiết bị, thông báo, tích hợp và audit.

Nguồn dữ liệu bền vững gồm bảng session, record, attempt, history và integrity check. Schema hiện có **29 model Prisma, 17 enum, 42 migration đã áp dụng**, tương ứng **31 bảng vật lý** và **59 ràng buộc `FOREIGN KEY`** (đã rà soát và bổ sung khóa ngoại cho `tags.owner_id` và `device_binding_requests.pending_user_id`).

Redis là lớp nóng gồm `redis` chính (buffer, queue, lease, `noeviction`) và `redis-cache` (`allkeys-lru`). Hai lớp dữ liệu tách nhau, nhưng hệ thống luôn đối chiếu và flush để Redis hội tụ về PostgreSQL.”

## Slide 16 — ERD cốt lõi điểm danh

“Chuỗi dữ liệu học vụ bắt đầu từ Course, tiếp tục qua CourseSection, TimetableSlot và Room, rồi tạo AttendanceSession.

Một người trong một phiên chỉ có một AttendanceRecord qua unique sessionId và userId. Các lần gửi lại được lưu riêng trong AttendanceAttempt.

HistoryEvent lưu timeline thay đổi; AuditLog lưu người thực hiện thao tác quản trị; RegisteredDevice lưu thiết bị đã đăng ký; và DeviceIntegrityCheck lưu kết quả attestation.

Nhờ phân tách như vậy, hệ thống vừa biết trạng thái hiện tại, vừa truy được vì sao trạng thái đó thay đổi.”

## Slide 17 — Redis và chốt phiên 2 pha

“Trước khi session được chốt, Redis giữ attendance buffer. Khi hết giờ đóng và cửa sổ review, Scheduler đặt cờ flushing và lấy snapshot của buffer.

Worker hoặc job flush ghi tối đa 500 record mỗi câu multi-row upsert xuống PostgreSQL, sắp xếp theo khóa session/user. Khi batch cuối thành công, hệ thống ghi finalizedAt và tạo webhook outbox nếu cần. Chỉ sau đó Redis mới dọn buffer và cờ flushing.

Nếu PostgreSQL lỗi, dữ liệu không bị xóa khỏi Redis. Reconciler quét mỗi 60 giây để tìm phiên quá hạn chưa finalize và thử lại.

Đây là cơ chế two-phase ở cấp nghiệp vụ chứ không phải distributed transaction hoàn chỉnh giữa Redis và PostgreSQL.”

## Slide 18 — Mobile và Shared package

“Mobile thu thập vị trí, độ chính xác, timestamp, trạng thái mock, BLE evidence và attestation. Mobile không quyết định điểm danh cuối.

Shared package cung cấp DTO và response contract cho cả Mobile, Dashboard và Backend. Fetch client hỗ trợ Bearer token, refresh 401 và ETag để giảm payload.

Giao diện mobile bổ sung thống kê học kỳ động theo múi giờ Việt Nam (`Asia/Ho_Chi_Minh`), nhấn biểu đồ tròn để lọc lịch sử tương ứng, phân nhóm phiên `Hôm nay` / `Chưa mở` theo đúng ngày và hiệu ứng chuyển động mượt bằng React Native `Animated`. Trên Windows dev, tiến trình `windows-ble-broadcaster` hỗ trợ phát BLE tự động; tuy nhiên BLE native module không tồn tại trong Expo Go, cần development hoặc release build để kiểm thử BLE thật trên điện thoại.”

## Slide 19 — Cổng quản trị Web

“Admin Dashboard quản lý Location Registry (bao gồm xóa tòa nhà/phòng học có kiểm tra ràng buộc `404`/`409` và cơ sở `Events`), cây đơn vị phân cấp `Khoa → Lớp`, lớp học phần, roster và thiết bị.

Khi lập lịch học, Dashboard cung cấp bảng chọn ca học cố định theo chuẩn tiết trường (`T1–T4`, `T7–T10`, `T11–T14`), tách biệt hoàn toàn với thời gian mở/đóng phiên điểm danh độc lập (giao diện 1 ô `Ngày`). Trang chi tiết phiên có thêm tab **Thống kê** với biểu đồ có hiệu ứng động và tooltip; báo cáo Excel bổ sung thông tin sinh viên, danh sách buổi vắng và cột `Ghi chú`.

Hệ thống cũng tích hợp trang **Quên mật khẩu (`/forgot-password`)**, đồng nhất bảng màu xanh lá – trắng (`--color-accent-soft`) và vẫn giữ backend là nơi xác nhận quyền, dữ liệu trùng và transaction đầy đủ.”

## Slide 20 — Giám sát và DevOps

“Ở stack triển khai hiện tại, cả **7/7 container** đều chạy ở trạng thái `healthy` (`postgres`, `redis`, `redis-cache`, `backend-api`, `backend-worker`, `load-balancer`, `admin-dashboard`), có giới hạn `cpus`/`mem_limit`, log rotation (`10m × 3`) và healthcheck thật cho cả worker (`METRICS_PORT=3001`) lẫn dashboard.

Nginx ở biên đã hardening với `server_tokens off`, `client_max_body_size 10m`, nén `gzip`, `limit_req_zone`/`limit_conn_zone` (trả `429`), `proxy_buffering on`, security headers và mẫu cấu hình TLS 1.2/1.3 (`nginx-tls.conf.example`).

Prometheus scrape metric theo từng API và Worker. Grafana hiển thị queue backlog, batch flush, HTTP latency, outcome và event-loop. GitHub Actions chạy unit test, typecheck, build và verify backup `pg_dump` vào database tạm. Tuy nhiên CI/CD chưa thay cho kiểm thử attestation thật, BLE radio, Redis failover hoặc TLS cert domain thật.”

## Slide 21 — Kiểm thử tự động và nghiệp vụ

“Nhóm đã chạy unit test cho validation, policy, auth, Redis và worker, kiểm thử Dashboard, live smoke test và typecheck Mobile.

Kết quả xác nhận mới nhất gồm **147/147 Dashboard test pass** (`tsc -b && vite build` đạt), **82/84 backend suite đang hoạt động pass** (lượt chạy toàn bộ ghi nhận 407/416 test pass, sau khi cập nhật 2 suite bị lệch mock thì cả 44/44 test trong 2 suite đó đã pass; còn 2 suite mock cũ chưa sửa), **22/22 live HTTP/SPA smoke test pass** và **8/8 bài kiểm tra múi giờ học kỳ Mobile pass**.

Các con số này là snapshot của revision đã chạy. Mobile typecheck sạch ở mọi file mới/sửa, còn tồn tại lỗi kiểu `StyleSheet` cũ trong `profile.tsx`. Khi release revision mới, cần chạy lại CI thay vì tự động kết luận mọi thứ đều đạt.”

## Slide 22 — K6 và soak 30 phút

“Các benchmark gồm 150, 175, 200 và 250 request mỗi giây là lượt local Docker Desktop. Một số lượt HTTP có P95 dưới ngưỡng 250 ms, nhưng không phải mọi benchmark đều ổn định.

Laptop soak mới nhất chạy 100 request mỗi giây trong 30 phút (sau khi tinh chỉnh ngưỡng AOF/RDB persistence của Redis). Run **`20261222T024332074Z-26600`** chấp nhận đủ **180.001 lượt**, P95 **`9,662 ms`**, P99 **`18,447 ms`**, không có lỗi HTTP/503/502/transport hay dropped iteration. Sau flush có đủ **180.100** attendance record, 10/10 session finalized, 0 backlog/pending/duplicate; `rdb_saves=1`, `aof_rewrites=4`, Redis CPU median **`10,21%`** (peak `99,88%`); gate soak của lượt này **PASS**.

Trước đó, run `20261213T032905808Z-15524` cũng PASS với P95 `18,217 ms`, còn run lịch sử `20261208T052016398Z-20732` vẫn giữ verdict FAIL do timeout flush. Dù vậy, cấu hình mới nhất mới chạy một repetition, nên repeatability chưa được đánh giá và `readyForPhase1=false`. Không được dùng kết quả một lượt laptop để khẳng định SLA hoặc production readiness.”

## Slide 23 — Burst, mạng mô phỏng và phục hồi

“Bài burst mô phỏng nhiều request đến gần như đồng thời. Ở một fixture 1.200 VU, hệ thống chấp nhận 1.200 check-in và 240 poll request, không có HTTP error.

P95 handler là khoảng 230 ms, nhưng P95 end-to-end là 4,01 giây. Khoảng chênh lệch này gồm proxy, network, queue và thời gian client nhìn thấy response.

Mạng mô phỏng RTT khoảng 100 ms cho P95 gần 118 ms ở mức tải cao. Redis restart trong fixture cho thấy dữ liệu buffer phục hồi. Tuy nhiên đây chưa phải chứng minh Redis Sentinel failover production hoặc zero data loss.”

## Slide 24 — Tổng kết và hướng phát triển

“Kết luận của đồ án là hệ thống đã hoàn thiện đầy đủ implementation cốt lõi và **bước đầu hardening hạ tầng (Mục 1)**: tách `redis-cache`, Nginx edge hardening, resource limits/log rotation (`7/7` container healthy), hoàn chỉnh 59 khóa ngoại trên 42 migration, cùng loạt cải tiến nghiệp vụ trên Mobile và Dashboard.

Điểm mạnh nhất là kiến trúc tách luồng request nhanh khỏi ghi bền vững và có backpressure khi tải quá cao. Tuy nhiên đồ án chưa mở pilot production.

Các công việc tiếp theo là PgBouncer, PostgreSQL Read Replica, Alertmanager + backup off-site tự động, gắn chứng chỉ TLS cho domain, chạy benchmark Linux-native với load generator độc lập, nghiệm thu Play Integrity và App Attest bằng thiết bị thật, test BLE theo tầng và diễn tập Redis Sentinel failover.”

## Slide 1 — Trang bìa

### HỆ THỐNG ĐIỂM DANH THÔNG MINH ĐỊNH VỊ GPS VÀ CHỐNG GIAN LẬN ĐA TẦNG

- Trường Đại học Đà Lạt – Khoa Công nghệ Thông tin
- Tháng 12/2026
- GVHD: **ThS. Trần Nhật Quang**
- Nhóm:
  - Phạm Nguyễn Ngọc Phước – 2312718
  - Phan Lê Xuân Mạnh – 2312686
  - Mai Quý Phước – 2312716

---

## Slide 2 — Bài toán thực tiễn và mục tiêu

### Nội dung cần nói

- Điểm danh là thao tác diễn ra đồng loạt trong thời gian ngắn, nên bài toán vừa có yêu cầu nghiệp vụ vừa có yêu cầu xử lý tải.
- Phương pháp giấy, QR tĩnh hoặc GPS đơn lẻ chỉ giải quyết một phần: thiếu truy vết, dễ chia sẻ mã hoặc dễ bị giả lập vị trí.
- Ghi trực tiếp vào PostgreSQL cho từng request có thể tạo nhiều giao dịch ghi, lock và tranh chấp tài nguyên trong cùng một cửa sổ.
- Hệ thống hướng đến ba mục tiêu: xác thực đa tín hiệu, tiếp nhận đột biến có kiểm soát và lưu trữ đối soát được.

### 4 bất cập

- Điểm danh giấy **tốn 5–15 phút**, thiếu truy vết.
- QR tĩnh dễ chụp, gửi cho người khác.
- GPS đơn lẻ dễ bị Fake GPS, không phân biệt tầng.
- Ghi CSDL đồng bộ gây khóa và nghẽn đầu giờ.

### Mục tiêu

- Monorepo thống nhất: `@gps-attendance/shared`
- Xác minh **đa tầng**: GPS + Neo kép + BLE + phần cứng
- Xử lý bất đồng bộ: Redis + Worker + PostgreSQL

```mermaid
flowchart LR
    A["Điểm danh giấy"] --> A1["Mobile + Dashboard"]
    B["QR tĩnh"] --> B1["QR động 30 giây"]
    C["GPS đơn lẻ"] --> C1["Haversine + BLE"]
    D["Ghi DB đồng bộ"] --> D1["Redis + Worker batch"]
```

---

## Slide 3 — Định vị Haversine

### Nội dung cần nói

- Backend không dựa vào tọa độ thô của thiết bị; server tính lại khoảng cách Haversine từ tọa độ của điểm danh đến tâm geofence.
- `INSIDE` là trường hợp sai số GPS vẫn nằm hoàn toàn trong bán kính; `OUTSIDE` là trường hợp chắc chắn nằm ngoài và bị loại cứng.
- `UNCERTAIN` là giao thoa sai số, vì vậy hệ thống có thể kích hoạt Neo kép, yêu cầu QR hoặc chuyển sang `REVIEW` thay vì kết luận quá sớm.
- Timestamp GPS cũ hoặc lệch tương lai bị loại để tránh dữ liệu định vị không còn tươi.
- Công thức khoảng cách với $R \approx 6.371.000m$:

  $a_h=\sin^2(\frac{\Delta\phi}{2})+\cos\phi_1\cos\phi_2\sin^2(\frac{\Delta\lambda}{2})$

  $d=2R\cdot atan2(\sqrt{a_h},\sqrt{1-a_h})$
- `INSIDE`: $d+a \le r$
- `OUTSIDE`: $d-a>r$ → `OUT_OF_RANGE`
- `UNCERTAIN`: $d-a\le r<d+a$ → Neo kép / `REVIEW`
- GPS quá cũ hoặc lệch tương lai → `GPS_STALE`

```mermaid
flowchart LR
    T["Tâm phiên"] --> I["INSIDE"]
    T --> U["UNCERTAIN"]
    T --> O["OUTSIDE"]
```

---

## Slide 4 — Neo kép và BLE theo tầng

### Nội dung cần nói

- Giảng viên xác thực vị trí thực tế tại lớp tạo một neo động thứ hai cho các trường hợp GPS ở vùng biên.
- BLE được dùng để bổ sung bằng chứng về tầng/phòng: beacon xoay vòng mỗi 30 giây để tránh thu lại một beacon cũ.
- Sinh viên quét BLE và lấy GPS song song; backend vẫn xác thực lại dữ liệu, không tin hoàn toàn kết quả do mobile tự báo.
- QR động là lớp dự phòng ở giảng đường và không thay thế toàn bộ kiểm tra GPS, thiết bị và lịch sử.
- RSSI chịu ảnh hưởng vật liệu công trình và thiết bị nên là tín hiệu hỗ trợ, chưa phải bằng chứng tuyệt đối.
- **Neo kép giảng viên:** vị trí thực tế làm mốc xác minh vùng biên.
- **BLE 30 giây:** quảng bá `sessionShortId + floor + HMAC-SHA256`.
- **Sinh viên:** quét đồng thời GPS/BLE trong tối đa 2,5 giây.
- **QR động 30 giây:** phương án dự phòng.
- **Nghiệm thu còn thiếu:** build APK/native BLE, thử nhiều dòng Android/iOS thật, đo RSSI giữa các phòng/tầng và hiệu chỉnh threshold theo công trình.
- Chưa ghi nhận tỷ lệ nhận diện đúng tầng 98% hoặc chặn sai tầng 100%; đó là tiêu chí cần đo thực địa, không phải kết quả hiện tại.

```mermaid
flowchart TD
    GV["Giảng viên<br/>BLE Beacon"] --> T3["Tầng 3"]
    T3 --> SV1["Sinh viên cùng tầng"]
    T3 -. "Sai/RSSI yếu" .-> SV2["Khác tầng hoặc ngoài lớp"]
    SV2 --> REVIEW["REVIEW / QR"]
```

- RSSI chỉ là tín hiệu heuristic; chưa có bằng chứng thiết bị thật về độ chính xác tầng tuyệt đối.

---

## Slide 5 — Chứng thực phần cứng

### Nội dung cần nói

- Chuỗi nonce ngăn bằng chứng cũ hoặc bằng chứng lấy từ một phiên/kết nối khác được mang sang lần điểm danh mới.
- Chuỗi nonce gắn chặt với JWT người dùng, session và `deviceId`, đồng thời chỉ được tiêu thụ một lần trong Redis.
- Google Play Integrity và Apple App Attest được xử lý ở server; ứng dụng không được xem là nguồn tin cậy cuối.
- iOS sử dụng `signCount` tăng đơn điệu để phát hiện replay/assertion cũ.
- Cơ chế duplicate device giảm khả năng nhiều tài khoản cùng dùng một thiết bị trong cùng phiên.
- Mobile tạo `deviceId`, lưu trong SecureStore.
- Backend tạo nonce `32-byte Base64URL`.
- Redis lưu nonce theo `(userId, sessionId, deviceId)`, TTL **120 giây**.
- **Android:** Google Play Integrity với đủ `PLAY_RECOGNIZED`, `MEETS_DEVICE_INTEGRITY`, `LICENSED`.
- **iOS:** kiểm tra X.509 và `signCount` tăng đơn điệu.
- 1 `deviceId` chỉ điểm danh cho một tài khoản trong cùng phiên.
- **Nghiệm thu staging còn thiếu:** lấy token Google Play Integrity thật, attestation object/assertion Apple thật, kiểm tra nonce, replay counter, package/bundle ID và device verdict.
- Cấu hình môi trường và module source đã có; trong môi trường dev hiện tại, quy tắc cho thiết bị đã tin cậy được nới lỏng riêng cho trường hợp attestation chưa hợp lệ (vẫn chặn cứng root, emulator, replay và sai nonce); chưa có bằng chứng nghiệm thu end-to-end trên thiết bị thật.

```mermaid
sequenceDiagram
    participant M as Mobile
    participant A as Backend
    participant R as Redis
    participant P as Google/Apple
    M->>A: deviceId + sessionId
    A->>R: nonce + TTL 120s
    A-->>M: nonce
    M->>P: tạo attestation
    P-->>M: proof
    M->>A: gửi proof
    A->>R: xác minh + tiêu thụ nonce
    A->>P: xác minh server-side
```

---

## Slide 6 — Phiên đăng nhập và bảo mật tài khoản

### Nội dung cần nói

- Account đại diện cho thông tin đăng nhập, trong khi User đại diện cho hồ sơ học vụ/nghiệp vụ.
- JWT access token ngắn hạn xác nhận danh tính và role; các thao tác nghiệp vụ dùng `User.id` thay cho `Account.id`.
- Refresh token không lưu raw token mà lưu hash, JTI và family để hỗ trợ rotation.
- Khi refresh mã cũ được phát hiện trong cùng family, server thu hồi chuỗi mã liên quan để hạn chế token bị đánh cắp.
- Đăng nhập/đặt lại mật khẩu có nhiều phương án khác nhau nhưng cùng tuân thủ response và kiểm soát account.
- Tách `Account` (đăng nhập) khỏi `User` (nghiệp vụ).
- JWT `sub` là `User.id`.
- Refresh token lưu token hash, JTI và `family_id`.
- Phát hiện token reuse → thu hồi toàn bộ family.
- Hỗ trợ **bcrypt, Google OAuth và OTP email** đồng nhất trên cả Mobile và Web Dashboard (`/forgot-password`).
- OTP quên mật khẩu: **6 số, TTL 300 giây, cooldown 60 giây, khóa sau 5 lần sai**.
- Đổi mật khẩu thành công → thu hồi toàn bộ refresh session cũ và ghi audit `PASSWORD_RESET` (đã xác minh thực tế trên `account_id = 60`).

```mermaid
stateDiagram-v2
    [*] --> Token1
    Token1 --> Token2: Rotation
    Token2 --> Token3: Rotation
    Token2 --> Revoked: Phát hiện reuse
    Token3 --> Revoked
    Revoked --> [*]
```

---

## Slide 7 — Hạ tầng chịu tải và xử lý bất đồng bộ

### Nội dung cần nói

- Có hai đường dữ liệu cần phân biệt. Đường thứ nhất là **attempt**: mỗi lượt gửi được lưu tạm trong Redis, hoàn tất verdict rồi vào hàng đợi để worker ghi lịch sử, bằng chứng và thiết bị xuống PostgreSQL. Đường thứ hai là **trạng thái điểm danh live**: roster và trạng thái `present/absent` được giữ trong attendance buffer để Dashboard đọc nhanh; sau khi hết phiên và cửa sổ xử lý REVIEW, scheduler mới chốt buffer xuống bảng `attendance_records`.
- Vì vậy, API không đợi các bảng audit/history hoàn tất từng thao tác mới trả verdict. Tuy nhiên Redis chỉ là lớp đệm và điều phối, không phải nguồn dữ liệu cuối; dữ liệu vẫn phải được ghi và đối soát với PostgreSQL.
- Pipeline attempt chạy theo shard, mỗi batch tối đa `250`; worker quét khoảng mỗi `250 ms`. Roster được đưa vào buffer theo batch `500`; final attendance flush ghi tối đa `500` record mỗi multi-row SQL upsert. Đây là ba giai đoạn khác nhau, không phải một batch chung.
- Backpressure chặn sớm khi queue attempt vượt ngưỡng `2.000`: trả HTTP `503` cùng `Retry-After: 5`. Đây là cơ chế bảo vệ khi tốc độ nhận lớn hơn tốc độ xử lý, không phải cam kết worker luôn theo kịp.
- Khi flush attendance, hệ thống khóa buffer của phiên, lấy snapshot, upsert vào PostgreSQL và chỉ xóa buffer sau khi quá trình lưu/chốt thành công. Job đối soát chạy mỗi `60 giây` để tìm phiên quá hạn chưa finalize và thử lại.
- Perf stack đang dùng Redis Standalone. Sentinel mới ở mức hỗ trợ/mô phỏng lab, chưa nghiệm thu failover production. Kết quả soak và giới hạn flush được trình bày ở Slide 22.

### Luồng nóng

- Client → Nginx → 3 API replicas.
- Guard đọc backlog và áp dụng backpressure trước khi xử lý check-in.
- API xác thực phiên, roster, giới hạn lần thử, thiết bị, GPS, BLE/QR và integrity; dữ liệu nóng được cập nhật trong Redis.
- API trả verdict `VALID`, `REVIEW` hoặc `REJECTED`; Prometheus thu metrics từng API replica.

### Luồng lạnh

- Worker nền xử lý attempt queue theo shard, tối đa `250` attempt mỗi batch; ghi `attendance_attempts`, lịch sử, integrity và thông tin thiết bị vào PostgreSQL rồi mới xác nhận/xóa item khỏi queue.
- Scheduler chạy các job đến hạn; reconciler mỗi `60 giây` tìm phiên cần chốt bị bỏ sót hoặc chưa hoàn tất.
- Khi session chốt: attendance buffer được sắp xếp theo `(session_id, user_id)` và ghi sang PostgreSQL bằng multi-row upsert tối đa `500` record mỗi câu lệnh; webhook outbox, nếu có, được tạo trong transaction cuối; buffer chỉ được dọn sau khi việc chốt thành công.

### Cấu hình và bảo vệ tải

- Topology triển khai (`docker-compose.yml`, **7/7 container healthy**): `Nginx → API → Redis chính + Redis Cache → Worker → PostgreSQL`
- Tách `redis` chính (`noeviction`, AOF `everysec`, queue/lock/buffer) và `redis-cache` (`allkeys-lru`, tắt AOF/RDB, `maxmemory 256mb`) qua `RedisCacheService` (tự fallback về Redis chính nếu chưa set `REDIS_CACHE_HOST`).
- `WORKER_SHARDS=2`; pool API/Worker `2/3` là cấu hình benchmark/pilot, không phải mặc định cho mọi môi trường.
- Batch: attempt `250` / roster `500` / final flush `500`
- Backpressure: ngưỡng `2000`, cache backlog `500 ms`; vượt ngưỡng trả `503`, `Retry-After: 5`
- Edge Nginx: `limit_req_zone` (`api 100r/s`, `auth 10r/s`), `limit_conn_zone` (`429`), `gzip`, `client_max_body_size 10m`, `proxy_buffering on`, security headers.

```mermaid
flowchart LR
    C["Mobile / Web / k6"] --> LB["Nginx<br/>rate limit / gzip / headers"]
    LB --> API["API replicas"]
    API -->|Validate + cập nhật live state| R["Redis chính (noeviction)<br/>pending attempt + queue + buffer"]
    API -. "cache nóng (allkeys-lru)" .-> RC["Redis Cache"]
    API -. metrics .-> P["Prometheus → Grafana"]
    R -->|2 shards / tối đa 250| W["Worker nền"]
    API -. "DB reads" .-> DB["PostgreSQL"]
    W -->|Attempt / history / integrity / device| DB
    SCH["Scheduler + reconciler"] -->|Sau close + review window| BUF["Attendance buffer"]
    BUF -->|Final flush multi-row upsert, max 500| DB
    DB -->|Thành công mới xóa buffer| BUF
    W -. metrics .-> P
    R -. "backlog > 2.000" .-> BP["HTTP 503<br/>Retry-After: 5"]
```

---

## Slide 8 — Công nghệ sử dụng

### Nội dung cần nói

- Monorepo giúp backend, mobile, dashboard và shared contract cùng sử dụng TypeScript/DTO, đồng thời `@gps-attendance/shared` giảm sai khác contract.
- NestJS/Fastify tổ chức controller, guard, service và repository; Prisma là adapter truy cập PostgreSQL.
- Redis/ioredis cung cấp Lua, buffer, queue, lease và cache; không dùng Redis làm nguồn attendance chính sau khi flush.
- Expo SDK 54 và React/Vite là hai ứng dụng client; Docker Compose chỉ thị môi trường local/perf.
- Prometheus, Grafana và k6 tạo vòng quan sát-đo tải-tối ưu; GitHub Actions tạo cổng build/test.
- **Monorepo:** pnpm Workspaces, TypeScript
- **Backend:** NestJS 11, Fastify, Prisma 7
- **Dữ liệu:** PostgreSQL 16, Redis 7, ioredis
- **Mobile:** React Native / Expo SDK 54
- **Web:** React 19 / Vite
- **Vận hành:** Prometheus, Grafana, k6, Docker, GitHub Actions

```mermaid
flowchart TB
    C["Mobile / Web / Integration"] --> API["NestJS + Fastify"]
    API --> D["Redis + PostgreSQL"]
    API --> W["Worker"]
    W --> D
    API --> O["Prometheus / Grafana"]
    W --> O
```

---

## Slide 9 — Yêu cầu chức năng và phi chức năng

### Nội dung cần nói

- Yêu cầu chức năng được chia theo tác nhân: participant dùng mobile, organizer/admin dùng dashboard, Integration Client dùng API và vận hành dùng health/metrics.
- Mỗi nhóm có mã FR để truy vết implementation và test: mobile `FR-M`, web `FR-W`, tích hợp `FR-I`, vận hành `FR-O`.
- Yêu cầu phi chức năng không chỉ có độ trễ: còn có throughput pilot, toàn vẹn dữ liệu, sẵn sàng Redis, bảo mật attestation và khả năng theo dõi.
- `P95 < 250 ms` là ngưỡng kết quả HTTP đo trong các kịch bản nhất định; không thay cho thời gian flush bền vững.
- Pilot laptop khuyến nghị `80–100 req/s` vì k6 cùng chạy với stack trên một máy; mức 150 req/s chỉ là tham chiếu benchmark khác, chưa phải load tối ưu laptop.

### Chức năng

- Mobile: `FR-M01…M12`
- Web Admin: `FR-W01…W13`
- Tích hợp: `FR-I01…I07`
- Vận hành: health, metrics, backup/restore

### Phi chức năng

- HTTP `P95 < 250 ms`
- Pilot laptop: `80–100 req/s`
- Trần benchmark tham chiếu: `150 req/s`
- Lưu ý: chưa coi là SLA production

---

## Slide 10 — RBAC và Use Case tổng quát

### Nội dung cần nói

- Phân quyền nội bộ gồm 3 role: `participant`, `organizer`, `admin`; Integration Client là boundary ngoài bằng API key.
- Nghiệp vụ bắt đầu từ dữ liệu nền: Admin quản lý cơ sở, tòa nhà, phòng/tầng, lớp học phần, lịch học, ghi danh và tài khoản. Building cần được xác minh và hiệu chuẩn geofence trước khi được dùng làm nguồn vị trí cho phiên.
- Organizer chọn lớp học phần/lịch học, tạo phiên với thời gian và roster. Backend kiểm tra quan hệ lớp-phòng-lịch, lấy tọa độ/bán kính từ Location Registry, rồi tạo session, các attendance record ban đầu ở trạng thái `absent` và audit trong transaction. Sau đó roster được nạp vào Redis; job pre-warm được đặt trước giờ mở tối đa `5 phút`, job flush được đặt sau giờ đóng cộng cửa sổ giải quyết REVIEW.
- Khi phiên mở, Participant đăng nhập bằng JWT, lấy phiên được phân công và gửi check-in gồm GPS, thời điểm đo, device ID, bằng chứng integrity, BLE và/hoặc QR. Backend xác minh theo thứ tự: phiên/thời gian; thành viên roster và trạng thái hiện tại; giới hạn tần suất/trùng thiết bị; tính toàn vẹn thiết bị; vùng GPS và độ chính xác; cuối cùng áp dụng chính sách BLE/QR cho vùng biên hoặc trong nhà.
- Kết quả không hợp lệ bị từ chối; kết quả chắc chắn hợp lệ thành `VALID`; trường hợp có bằng chứng chưa đủ kết luận được ghi `REVIEW` để giảng viên/organizer quyết định. Organizer có thể xem tiến độ, giải quyết REVIEW, sửa trạng thái có lý do và dấu vết audit. Hết cửa sổ xử lý, phiên được flush và finalize; nếu là phiên tích hợp thì webhook được gửi từ outbox.
- `participant`, `organizer`, `admin` là ba role nội bộ; quyền vẫn được kiểm tra tại Backend, không dựa vào việc giao diện có ẩn nút hay không. Integration Client là boundary ngoài dùng API key.

### Luồng nghiệp vụ đầu-cuối

1. **Chuẩn bị dữ liệu:** Admin thiết lập Campus/Building/Room, tầng và geofence đã xác minh; đồng bộ Course, CourseSection, timetable và ClassEnrollment.
2. **Tạo phiên:** Organizer chọn lớp/ca học. Backend xác thực phòng, lịch, Building và roster; tạo `AttendanceSession`, `AttendanceRecord(absent)` cho từng người đủ điều kiện và audit.
3. **Chuẩn bị phiên:** Backend khởi tạo attendance buffer, cache session/roster và lập lịch pre-warm cùng job chốt phiên.
4. **Điểm danh:** Participant gửi GPS + device + integrity; BLE/QR là bằng chứng bổ sung theo policy. Backend trả `VALID`, `REVIEW` hoặc từ chối kèm lý do.
5. **Xử lý ngoại lệ:** Organizer xem live state, giải quyết REVIEW hoặc override có lý do; lịch sử và audit lưu người thực hiện.
6. **Đóng và đối soát:** Sau giờ đóng cùng review window, scheduler flush trạng thái cuối xuống PostgreSQL, đánh dấu finalized; reconciler sẽ thử lại phiên bị bỏ sót.

### Tác nhân

- `participant`
- `organizer`
- `admin`
- `Integration Client`

### Use Case cốt lõi

- UC-01 Chứng thực thiết bị
- UC-02 Tạo phiên
- UC-03 Điểm danh GPS/BLE
- UC-04 Thẩm định REVIEW
- UC-05 Chốt phiên
- UC-06 OTP Email
- UC-07 BLE theo tầng
- UC-08 Roster Import

```mermaid
flowchart TD
    A["Admin<br/>Location + học vụ + roster"] --> O["Organizer chọn lớp/ca<br/>tạo session"]
    O --> V["Backend xác minh<br/>phòng + Building + thời gian + roster"]
    V --> DB0["Transaction tạo session<br/>records absent + audit"]
    DB0 --> PRE["Khởi tạo Redis buffer<br/>lập lịch pre-warm / flush"]
    PRE --> OPEN{"Đến giờ mở<br/>và session còn hiệu lực?"}
    OPEN -->|Có| P["Participant gửi GPS + device<br/>integrity + BLE/QR"]
    P --> CHECK["Backend kiểm tra roster,<br/>replay/rate, GPS và policy"]
    CHECK -->|Hợp lệ| VALID["VALID → Redis live buffer"]
    CHECK -->|Cần xem xét| REVIEW["REVIEW → organizer duyệt"]
    CHECK -->|Không hợp lệ| REJ["REJECTED + reasons"]
    REVIEW --> DEC{"Quyết định"}
    DEC -->|Approve| VALID
    DEC -->|Reject| ABS["Giữ absent / lưu lý do"]
    VALID --> CLOSE["Hết phiên + review window"]
    ABS --> CLOSE
    CLOSE --> FLUSH["Flush + finalize PostgreSQL"]
    FLUSH --> OUT["History / báo cáo<br/>Webhook outbox nếu tích hợp"]
```

---

## Slide 11 — Kiến trúc 4 khối

### Nội dung cần nói

- Bốn khối thể hiện ranh giới công nghệ: client, API, worker/scheduler và dữ liệu/observability.
- Mobile, Dashboard và Integration Client không truy cập trực tiếp Redis hoặc PostgreSQL.
- API chịu trách nhiệm xác thực, phân quyền, policy và nhận request; Worker chịu ghi lô, flush và webhook.
- PostgreSQL là nguồn dữ liệu bền vững; Redis giữ trạng thái nóng, queue, cache và lease.
- Prometheus/Grafana quan sát request, queue, worker và tài nguyên để phân biệt lỗi HTTP với lỗi drain/flush.
- **Khối 1:** Mobile, Web, hệ thống ngoài
- **Khối 2:** API, Guard, Validation Engine
- **Khối 3:** Worker, Scheduler, Webhook
- **Khối 4:** Redis, PostgreSQL, Observability

```mermaid
flowchart TB
    C["1. Client"] --> API["2. Backend API"]
    API --> R["Redis hot-path"]
    R --> W["3. Worker / Scheduler"]
    W --> PG["4. PostgreSQL"]
    API --> MON["Prometheus / Grafana"]
    W --> MON
```

---

## Slide 12 — Luồng nóng Redis Lua

### Nội dung cần nói

- Luồng check-in là đồng bộ ở phần xác minh và ghi trạng thái nóng, nhưng bất đồng bộ ở phần lưu attempt/history chi tiết. Trước khi controller chạy, `BackpressureGuard` kiểm tra queue; nếu vượt ngưỡng thì từ chối có hướng dẫn retry thay vì tiếp tục nhận vô hạn.
- API lấy session, lecturer anchor, device trust và roster warm state từ Redis khi có sẵn; đồng thời tạo attempt đang chờ để mọi request đều có thể được truy vết. Backend kiểm tra timestamp GPS, session mở, người dùng thuộc roster, đã điểm danh hay chưa, rate limit, thiết bị trùng/blocked và attestation.
- Backend tính khoảng cách Haversine và xét sai số GPS. `OUTSIDE` bị loại; `INSIDE` tiếp tục qua policy; `UNCERTAIN` được giữ REVIEW hoặc cân nhắc neo vị trí giảng viên/BLE/QR. BLE kiểm tra session ID, floor, HMAC rolling token và RSSI; QR là token HMAC theo session, xoay mỗi `30 giây`.
- Khi được chấp nhận, Lua cập nhật attendance buffer và claim device nguyên tử để hai request cạnh tranh không cùng ghi một kết quả hoặc dùng chung thiết bị. REVIEW được lưu như trạng thái cần xử lý, không tự coi là đã có mặt. Attempt được đánh dấu verdict/lý do trong Redis và xếp hàng để worker persist.
- Worker xử lý attempt theo shard và chỉ acknowledge sau khi batch persistence thành công. Backpressure, queue worker và final attendance flush là ba cơ chế khác nhau; chúng không nên được gộp thành một khái niệm “Redis queue”.
- Pre-warm trước giờ mở **5 phút**
- Roster batch **500**
- Attempt pending → completed → shard queue
- Lua cập nhật attendance buffer / claim device nguyên tử
- Worker attempt batch tối đa **250**, poll khoảng **250 ms**
- Backlog cache **500 ms**
- Vượt `2000` → `HTTP 503` + `Retry-After: 5`

```mermaid
sequenceDiagram
    participant M as Mobile
    participant G as BackpressureGuard
    participant A as Attendance API
    participant R as Redis
    participant W as Attempt Worker
    participant PG as PostgreSQL
    M->>G: check-in
    G->>R: đọc backlog đã cache
    alt backlog > 2000
        G-->>M: HTTP 503 + Retry-After: 5
    else hợp lệ
        G->>A: cho phép xử lý
        A->>R: tạo attempt pending + rate-limit
        A->>R: đọc session/roster/device cache
        A->>A: xác minh GPS + integrity + BLE/QR
        A->>R: Lua cập nhật buffer / claim device
        A->>R: hoàn tất attempt + enqueue theo shard
        A-->>M: VALID / REVIEW / REJECTED
        W->>R: lấy tối đa 250 attempt
        W->>PG: batch insert attempt/history/integrity
        PG-->>W: ghi thành công
        W->>R: acknowledge / xóa attempt khỏi queue
    end
```

---

## Slide 13 — Pool, Sharding và Sentinel

### Nội dung cần nói

- DB pool được giới hạn riêng cho API và Worker để không để cả hai loại process cùng vượt budget kết nối PostgreSQL.
- Mỗi session được phân sang shard bằng modulo `sessionId`; Worker lock theo shard ngăn hai process xử lý trùng partition.
- Một Worker hai shard là cấu hình golden đã chọn; thêm worker chưa nhất thiết cải thiện và có thể làm DB CPU tăng.
- Redis Sentinel cung cấp discovery/failover master, nhưng không thay đổi tính xếp hàng và cũng không cung cấp phân tải như Redis Cluster.
- Perf runtime hiện dùng Redis Standalone; mã hỗ trợ Sentinel và cấu hình Compose là mô phỏng lab, chưa diễn tập failover production.
- Không dùng Redis Cluster vì các Lua đa khóa hiện tại có nguy cơ `CROSSSLOT`; chuyển đổi cần thiết kế key/script và quy trình flush riêng.
- Pool: `DB_POOL_API_MAX=2`, `DB_POOL_WORKER_MAX=3`
- `Shard ID = sessionId mod WORKER_SHARDS`
- Worker lease TTL `15 giây`
- Redis Standalone/Sentinel
- Sentinel mẫu: `1 Master – 2 Replica – 3 Sentinel`
- Chưa chuyển sang Redis Cluster do Lua đa khóa có rủi ro `CROSSSLOT`
- **Nghiệm thu HA còn thiếu:** diễn tập master failover, network partition, reconnect, recovery queue/buffer và xác định RPO/RTO.
- Cấu hình Sentinel là mô hình lab; chưa hoàn thiện chứng minh secret/TLS/firewall và khả năng sẵn sàng trong production.

```mermaid
flowchart LR
    API["3 API"] --> M["Redis Master"]
    M --> S0["Shard 0"]
    M --> S1["Shard 1"]
    S0 --> W["Worker"]
    S1 --> W
    M --> R1["Replica 1"]
    M --> R2["Replica 2"]
    SEN["3 Sentinel"] -. failover .-> M
```

---

## Slide 14 — Bộ máy chấm điểm rủi ro

### Nội dung cần nói

- Trường hợp hard reject được loại trước, không để điểm tổng cứu một request vi phạm mock location hoặc out-of-range.
- `withinAllowedRadius` chiếm 40 điểm, `nonMockLocation` 25 điểm và `deviceIntegrity` 35 điểm trong policy hiện tại.
- Điểm chỉ là một phần của quyết định: ranh giới UNCERTAIN, attestation thiếu, Neo kép và BLE/QR có thể đổi trạng thái theo rule riêng.
- Mock location luôn hard reject; điểm số không biến mock thành hợp lệ.
- Cần phân biệt luật policy đã kết nối runtime với các field trong file mẫu còn chưa tác động runtime.
- Công thức chính: $S=40s_{loc}+25(1-s_{mock})+35s_{dev}$ trên thang `0–100`.
- Điều kiện chốt: $S\ge80$ thành `VALID`, `60\le S<80` thành `REVIEW`, $S<60$ thành `REJECTED`.
- Policy nạp JSONC, **fail-fast** khi cấu hình sai.
- Trọng số runtime: **withinAllowedRadius 40**, **nonMockLocation 25**, **deviceIntegrity 35**.
- Thang điểm `0–100`:

  - $\ge80$: `VALID`
  - `60–79`: `REVIEW`
  - `<60`: `REJECTED`
- Hard reject: `MOCK_LOCATION`, `OUT_OF_RANGE`, `DUPLICATE_DEVICE`

```mermaid
flowchart TD
    I["GPS + Mock + Device"] --> H{"Hard reject?"}
    H -->|Có| R["REJECTED"]
    H -->|Không| S["Tính score"]
    S -->|>=80| V["VALID"]
    S -->|60-79| RW["REVIEW"]
    S -->|<60| RJ["REJECTED"]
```

---

## Slide 15 — Kiến trúc dữ liệu tổng thể

### Nội dung cần nói

- PostgreSQL được tổ chức theo các miền nghiệp vụ có khóa ngoại rõ ràng: định danh/phân quyền; tổ chức; học vụ; địa điểm; phiên và kết quả điểm danh; thiết bị/integrity; tích hợp; thông báo và audit.
- `AttendanceSession` là điểm nối phiên học với lịch/roster, vị trí và người tạo. `AttendanceRecord` là kết quả tổng hợp một người trong một phiên; `AttendanceAttempt` là từng lần thử; `AttendanceHistoryEvent` là nhật ký các sự kiện/ra quyết định. Ba bảng này trả lời ba câu hỏi khác nhau: kết quả cuối là gì, đã thử những gì, và trạng thái thay đổi theo lịch sử nào.
- Quan hệ nhiều-nhiều giữa sinh viên và lớp học phần được biểu diễn bằng `ClassEnrollment`; thông tin phòng nằm ở `Room` liên kết Building trong Location Registry, còn CourseSection nối môn, kỳ, giảng viên, phòng và timetable.
- PostgreSQL là nguồn dữ liệu bền vững, bảo đảm foreign key, unique constraint và transaction. Redis giữ cache, attempt queue và attendance buffer để phục vụ luồng nóng; buffer chỉ bị dọn sau khi dữ liệu được flush thành công.
- Metadata JSONB chứa bằng chứng mở rộng như BLE/RSSI, còn các dữ kiện cần truy vấn/đối soát thường xuyên được đặt ở cột riêng có kiểu dữ liệu và index phù hợp.
- PostgreSQL là nguồn dữ liệu bền vững.
- Redis là buffer, queue, cache và lease.
- 8 miền dữ liệu:

  - Định danh/tổ chức
  - Địa điểm
  - Học vụ
  - Phiên điểm danh
  - Thiết bị
  - Thông báo
  - Tích hợp
  - Kiểm toán
- Schema hiện có **`29` Prisma models**, **`17` enums**, **`42` migration đã áp dụng**; tổng cộng **`31` bảng vật lý** (bao gồm `session_qr_challenges` và `_prisma_migrations`) và **`59` ràng buộc `FOREIGN KEY`**.
- Vừa rà soát và bổ sung 2 khóa ngoại còn thiếu qua migration `20261223184500_add_missing_foreign_keys`: `tags.owner_id → users(id)` (`ON DELETE RESTRICT`) và `device_binding_requests.pending_user_id → users(id)` (`ON DELETE SET NULL`).
- Cây tổ chức `units` hỗ trợ phân cấp `Khoa → Lớp` (ví dụ `Khoa Công nghệ Thông tin` `level=0` → `CTK47B` `level=1`, gắn tự động khi nạp roster); dữ liệu hiện tại: **123 users, 60 accounts, 4 units, 2 campuses (`DLU`, `Events`), 23 sessions**.
- Tách rõ bảng giao dịch: `attendance_records` (kết quả hiện tại), `attendance_attempts` (các lần thử), `attendance_history_events` (timeline), `device_integrity_checks` (kết quả xác minh thiết bị), `audit_logs` (hành động quản trị).

```mermaid
flowchart LR
    ID["Định danh"] --> AC["Học vụ"]
    LOC["Địa điểm"] --> SS["Phiên điểm danh"]
    AC --> SS
    SS --> DV["Thiết bị"]
    SS --> NT["Thông báo"]
    SS --> IT["Tích hợp"]
    SS --> AU["Kiểm toán"]
```

---

## Slide 16 — ERD cốt lõi điểm danh

### Nội dung cần nói

- Dữ liệu học vụ dẫn đến phiên theo chuỗi `Course → CourseSection → TimetableSlot/Room → AttendanceSession`; roster của lớp được nối với User qua `ClassEnrollment`, từ đó tạo một attendance record cho từng sinh viên đủ điều kiện.
- `AttendanceSession` liên kết người tạo, phòng/tòa nhà/lịch, và có các quan hệ một-nhiều tới `AttendanceRecord`, `AttendanceAttempt`, `AttendanceHistoryEvent`, `DeviceIntegrityCheck` và webhook. `AttendanceRecord` có đúng một dòng cho mỗi cặp phiên-người dùng; nhiều lần gửi được lưu tách riêng trong AttendanceAttempt.
- `RegisteredDevice` thuộc User và có unique `(userId, deviceId)`. `DeviceIntegrityCheck` có thể gắn với user, thiết bị đã đăng ký và session, giúp đối soát verdict thay vì chỉ lưu trong bộ nhớ của request.
- `AttendanceHistoryEvent` nối session, người được ghi nhận, actor và attempt tùy loại sự kiện. `sourceKey`/`queueId` unique hỗ trợ retry idempotent; unique key không thay thế logic transaction nhưng ngăn nhân đôi khi xử lý lại.
- Các index theo `(sessionId,userId,createdAt)`, `(sessionId,status,checkedInAt)`, `(userId,updatedAt)` và `(userId,result,createdAt)` phục vụ các truy vấn chính: live/history, kiểm tra trạng thái một phiên và danh sách attempt cần review.
- `rooms → attendance_sessions`
- `attendance_sessions → attendance_records / attendance_attempts`
- `users → registered_devices → device_integrity_checks`
- `attendance_history_events` truy vết thay đổi
- `@@unique([sessionId, userId])`
- Queue ID/source key hỗ trợ idempotency
- Khóa chính và khóa ngoại cốt lõi:

  - `rooms.buildingId -> buildings.id`
  - `attendance_sessions.roomId -> rooms.id`, `userId/creatorId -> users.id`
  - `attendance_records(sessionId,userId)` là composite UNIQUE
  - `attendance_attempts.queueId` UNIQUE; `sessionId/userId/reviewedById` là FK
  - `registered_devices(userId,deviceId)` UNIQUE; `device_integrity_checks` liên kết user/device/session

```mermaid
erDiagram
    CAMPUS ||--o{ BUILDING : contains
    BUILDING ||--o{ ROOM : contains
    COURSE ||--o{ COURSE_SECTION : offers
    ACADEMIC_TERM ||--o{ COURSE_SECTION : schedules
    COURSE_SECTION ||--o{ CLASS_ENROLLMENT : has
    USER ||--o{ CLASS_ENROLLMENT : enrolls
    COURSE_SECTION ||--o{ TIMETABLE_SLOT : defines
    ROOM ||--o{ TIMETABLE_SLOT : hosts
    COURSE_SECTION ||--o{ ATTENDANCE_SESSION : creates
    ROOM ||--o{ ATTENDANCE_SESSION : uses
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_RECORD : has
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_ATTEMPT : receives
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_HISTORY_EVENT : records
    USER ||--o{ ATTENDANCE_RECORD : attends
    USER ||--o{ ATTENDANCE_ATTEMPT : submits
    USER ||--o{ REGISTERED_DEVICE : owns
    REGISTERED_DEVICE ||--o{ DEVICE_INTEGRITY_CHECK : verifies
    ATTENDANCE_SESSION ||--o{ DEVICE_INTEGRITY_CHECK : evaluates
    ATTENDANCE_ATTEMPT ||--o{ ATTENDANCE_HISTORY_EVENT : explains
```

---

## Slide 17 — Redis và chốt phiên 2 pha

### Nội dung cần nói

- Có hai cơ chế nền quanh thời điểm chốt. Attempt worker lưu từng lần gửi theo batch; session flush chốt attendance buffer tổng hợp sau review window. Không nên hiểu attempt queue là nơi duy nhất lưu kết quả điểm danh.
- Job flush được lập khi tạo phiên vào thời điểm `closeAt + review-resolution window`. Scheduler Redis kiểm tra job đến hạn mỗi `10 giây`, claim bằng lease; chỉ xóa job sau khi handler chạy thành công, lỗi thì retry có backoff. Ngoài ra, reconciler mỗi `60 giây` tìm phiên open/closed quá hạn nhưng chưa finalize, lấy lease để tránh nhiều process chốt cùng lúc.
- Khi bắt đầu flush, Redis đặt cờ `flushing` và chụp buffer; các thao tác thay đổi attendance trong lúc đó bị chặn để tránh mất cập nhật. PostgreSQL upsert nhiều record trong một câu lệnh theo batch tối đa `500`; batch cuối đánh dấu session `finalizedAt` và, với phiên tích hợp, tạo webhook outbox trong transaction.
- Chỉ sau khi hàm ghi/chốt PostgreSQL thành công, Redis mới xóa attendance buffer và cờ flush. Nếu ghi DB lỗi, buffer còn để job/reconciler thử lại. Upsert theo unique `(sessionId,userId)` và nguồn sự kiện idempotent giúp xử lý lại an toàn.
- Không gian key Redis gồm:

  - session context
  - attendance buffer Hash
  - device claim
  - `attempts:queue` Sorted Set
  - worker-lock
  - attestation nonce
  - rate-limit
  - OTP/cooldown
- Device claim mặc định giữ đến effectiveCloseAt cộng retention; cấu hình policy hiện là `60 phút` và nonce TTL `120 giây`.
- `BEGIN_SESSION_FLUSH_SCRIPT` đặt cờ khóa và snapshot; DB flush multi-row upsert tối đa `500` record mỗi batch.
- `finalizedAt` và webhook outbox (nếu tích hợp) được ghi ở transaction cuối.
- Chỉ xóa Redis **sau khi PostgreSQL ghi thành công**.
- Scheduler tick `10 giây`; reconciler quét mỗi `60 giây`, tối đa `50` session/lượt.
- Manual override không bị Worker ghi đè

```mermaid
sequenceDiagram
    participant J as Redis Scheduler
    participant R as Redis
    participant P as PostgreSQL
    participant C as Reconciler
    J->>R: claim job bằng lease
    J->>R: đặt cờ flushing + snapshot
    R-->>J: attendance buffer
    J->>P: multi-row upsert, batch tối đa 500
    J->>P: finalize + webhook outbox trong transaction cuối
    P-->>J: commit thành công
    J->>R: complete flush, xóa buffer/cờ
    alt job lỗi hoặc phiên chưa finalize
        J->>R: giữ job và retry backoff
        C->>P: tìm session quá hạn chưa finalize
        C->>R: lấy lease, thử flush lại
    end
```

---

## Slide 18 — Mobile và Shared package

### Nội dung cần nói

- Mobile chịu trách nhiệm thu thập dữ liệu và điều phối luồng người dùng, không tự quyết định kết quả attendance cuối.
- Shared package đặt DTO và response contract ở cùng nguồn để Web/Mobile/Backend sử dụng một kiểu dữ liệu.
- GPS accuracy, mock, timestamp, BLE evidence và integrity được gửi kèm request để Backend xác minh lại.
- ETag/304 giúp Dashboard/Mobile giảm payload khi dữ liệu không đổi; 503 có retry có kiểm soát thay vì retry vô hạn.
- Chức năng BLE native chỉ tồn tại trong development/release build có module; Expo Go không tự chứa module.
- Bản đồ hiện dùng OpenStreetMap qua Leaflet; đây là lớp hiển thị vị trí, không thay cho Haversine/Backend verification.
- `@gps-attendance/shared` đồng bộ DTO và error codes.
- Fetch client hỗ trợ Bearer, ETag/304, refresh 401.
- Mobile lưu `deviceId` bằng SecureStore.
- Thu GPS accuracy cao, quét BLE/QR; Windows dev hỗ trợ phát BLE tự động qua `windows-ble-broadcaster`.
- **Thống kê học kỳ động (`Asia/Ho_Chi_Minh`):** tự tính HK1/HK2/HK3 theo ngày (`src/utils/semester.ts`), lọc lại theo học kỳ hiện tại và nhấn biểu đồ tròn để mở màn hình Lịch sử đã lọc (có nút back).
- **Hiển thị phiên theo ngày Việt Nam:** tab Điểm danh tách `Hôm nay` (đúng ngày) và `Chưa mở` (hiển thị ngày/giờ mở); tab Lịch học hiển thị đúng ngày.
- **Hiệu ứng chuyển động (`Animated`):** `AnimatedEntrance`, `AnimatedScalePressable`, `AnimatedPulseDot` và vòng tròn SVG động (`src/components/ui/animated-effects.tsx`) an toàn trên Android/iOS/Expo Go/Web.
- Expo Go không chứa module BLE native tùy chỉnh; vẫn cần development/release build để đo BLE thật.

---

## Slide 19 — Cổng quản trị Web

### Nội dung cần nói

- Admin quản lý hierarchy địa điểm để session không dùng tọa độ/radius do organizer nhập tùy ý.
- Building phải có room/floor đúng kiểu để BLE có ngữ cảnh tầng; logic Backend vẫn kiểm tra và không tin UI.
- Roster import chuẩn hóa MSSV, email và tạo account/profile trong transaction; lỗi được tách theo file/request.
- Dashboard theo dõi live, duyệt REVIEW, sửa attendance có lý do và xem Audit Timeline.
- Smart polling/ETag giảm tải đọc; hiện chưa thay bằng WebSocket/SSE production hoàn chỉnh.
- **Location Registry:** `Campus → Building → Room` (cơ sở `Events` cho sự kiện ngoài trời). Bổ sung `DELETE /v0/location-registry/buildings|rooms/:id` (`@Roles('admin')`) có guard chặn `404`/`409` khi còn dữ liệu tham chiếu và ghi audit `LOCATION_REGISTRY_DELETED` / `ROOM_DELETED`.
- **Cây đơn vị `Khoa → Lớp`:** tự động tạo/gắn Khoa cha (`level=0`) và Lớp con (`level=1`) khi nạp danh sách Excel; bộ lọc `UsersPage` hiển thị thụt lề phân cấp và lọc bao gồm đơn vị con.
- **Ca học chuẩn tách biệt thời gian phiên:** `ClassPeriodPresetPicker` cố định lịch tiết DLU (`Sáng T1–T4`, `Chiều T7–T10`, `Tối T11–T14`, nút cả buổi 4 tiết) chỉ áp dụng cho `Ca học`; `Thời gian điểm danh` chỉnh độc lập với 1 ô `Ngày`.
- **Tab `Thống kê` mới trong Chi tiết phiên (`SessionStatisticsTab`):** 4 KPI, biểu đồ tròn/cột có hiệu ứng động + tooltip hover, phân tích verdict/mock-location, nhịp check-in 6 khung giờ Việt Nam và bảng theo đơn vị.
- **Xuất báo cáo Excel hoàn chỉnh:** bổ sung `MSSV`, `Lớp / khóa`, `Khoa`, `Tổng buổi vắng`, danh sách `Buổi vắng học / Sự kiện`, `Tiết học` và cột `Ghi chú` (`Chi tiet vang`).
- **Quên mật khẩu Web (`/forgot-password`):** dùng chung endpoint OTP 6 số với Mobile, bypass refresh interceptor, chuẩn hóa token màu xanh lá – trắng (`--color-accent-soft: #dceee2`).
- Roster import `.xlsx/.xls/.csv` (giới hạn 5 MB, 300 SV/lớp), tự tạo `User + Account`; Live attendance dùng ETag/304.

---

## Slide 20 — Giám sát và DevOps

### Nội dung cần nói

- Metrics được ghi từ API, Worker và health endpoint; Prometheus scrape từng replica để không chỉ quan sát một instance.
- Grafana tách panel queue, HTTP handler, event loop, outcome và batch flush để xác định nút thắt.
- CI chạy unit, E2E, Dashboard/Mobile build và Docker image, nhưng không chứng minh network, attestation hay failover thực tế.
- Backup PostgreSQL dùng custom archive; restore kiểm tra database đích, archive và confirmation để tránh restore nhầm.
- Workflow backup verification restore vào database tạm, không thay cho restore staging/production có phê duyệt.
- **Hardening hạ tầng đã triển khai (Mục 1 — `7/7` container `healthy`):**
  - `docker-compose.yml`: log rotation (`local`, `10m × 3`), `cpus`/`mem_limit` cho từng service, `METRICS_PORT=3001` + healthcheck thật cho `backend-worker`, healthcheck cho `admin-dashboard`.
  - Tách container `redis-cache` (`allkeys-lru`, `256mb`, tắt AOF/RDB) khỏi `redis` chính (`noeviction`, AOF `everysec`).
  - `nginx.conf`: `server_tokens off`, `client_max_body_size 10m`, `gzip` (level 5), `limit_req_zone`/`limit_conn_zone` (`429`), `proxy_buffering on`, security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) + file mẫu TLS 1.2/1.3 (`nginx-tls.conf.example`).
- Prometheus + Grafana theo dõi backlog, flush và HTTP latency (`/health/metrics`).
- GitHub Actions test, typecheck, build Docker; backup custom archive bằng `pg_dump` và `db-backup-verify.yml` restore vào database tạm.
- **Vận hành production còn thiếu:** gắn chứng chỉ TLS thật trên domain, PgBouncer, PostgreSQL Read Replica, Alertmanager + backup off-site tự động, firewall, secret manager và smoke test SMTP staging đầy đủ.

```mermaid
flowchart LR
    GIT["Git"] --> CI["GitHub Actions"]
    CI --> BUILD["Test / Build"]
    API["API / Worker"] --> P["Prometheus"]
    P --> G["Grafana"]
    G --> AL["Alert"]
    DB["PostgreSQL"] --> BK["Backup / Verify"]
```

---

## Slide 21 — Kiểm thử tự động và nghiệp vụ

### Nội dung cần nói

- Unit test kiểm tra các luật domain; E2E kiểm tra API cùng database test; Dashboard test kiểm tra giao diện và thao tác.
- Mobile được xác nhận bằng TypeScript typecheck; chưa thay cho việc chạy native trên thiết bị thật.
- Backend E2E và các con số khác là snapshot đã ghi nhận, không được tuyên bố rằng revision mới nhất tự động đạt nếu chưa chạy lại CI.
- Nghiệm thu BLE, attestation, SMTP và Sentinel vẫn cần tài liệu thiết bị/staging và kết quả thực hiện.
- Dashboard: **55/55 suite, 147/147 test pass**; `tsc -b && vite build` EXIT 0 (`1,07s`).
- Backend: **82/84 active suite pass** (lượt chạy tổng: `407/416` test pass; đã sửa mock cho 2 suite `attendance-session-query.service*.spec.ts` đạt `44/44` pass; 1 suite skipped; còn **2 suite mock cũ chưa sửa**: `device-trust.service.spec.ts` và `attendance-sessions.service.location.spec.ts`).
- Live HTTP/SPA smoke test (`127.0.0.1:3000` & `127.0.0.1:8080`): **22/22 pass**.
- Mobile semester timezone unit checks (`Asia/Ho_Chi_Minh`): **8/8 pass**; `tsc --noEmit` sạch trên các file mới/sửa (còn 83 lỗi `StyleSheet` kiểu cũ có sẵn ở `profile.tsx`).
- Backend E2E lần xác nhận trước: **20/20**; Docker stack production: **7/7 healthy**; Windows BLE Broadcaster đang chạy (`windows-ble-broadcaster`).
- Đã xác minh thực tế reset mật khẩu OTP ghi `audit_logs` (`PASSWORD_RESET`, `account_id=60`).
- Chưa nghiệm thu: BLE phân tầng trên Android/iOS thật, attestation provider thật trên thiết bị vật lý, Sentinel failover.

```mermaid
xychart-beta
    title "Test pass đã ghi nhận"
    x-axis ["Backend (lượt tổng)", "Dashboard", "Live Smoke", "E2E cũ"]
    y-axis "Test" 0 --> 450
    bar [407, 147, 22, 20]
```

---

## Slide 22 — K6 và soak 30 phút

### Nội dung cần nói

- Các mốc 150–250 req/s là benchmark lịch sử local, có cấu hình và thời lượng khác nhau.
- Run mới nhất **`20261222T024332074Z-26600`** chạy 100 req/s × 30 phút (sau khi tinh chỉnh ngưỡng AOF/RDB persistence của Redis) và đạt gate soak sau khi flush/đối soát hoàn tất.
- Có **180.001** lượt được chấp nhận; P95 **`9,662 ms`**, P99 **`18,447 ms`**; không có lỗi HTTP/503/502/transport, dropped iteration hay duplicate.
- Sau flush có **180.100** attendance rows (180.001 present, 99 absent), 10/10 session finalized, 180.001 attempt, 360.002 history, 360.002 audit, 180.001 integrity, 10 webhook delivery, `checkInDatabaseReads=0` và 0 queue/buffer/pending.
- Đây là một repetition duy nhất: repeatability chưa đánh giá và `readyForPhase1=false`; không khẳng định SLA hay production readiness.
- Run trước đó `20261213T032905808Z-15524` cũng PASS (P95 `18,217 ms`); run lịch sử `20261208T052016398Z-20732` vẫn giữ verdict FAIL do timeout flush tại thời điểm đó. Run mới không hồi tố kết quả của run cũ.
- Bước tiếp theo là lặp lại profile trên môi trường cố định, lưu commit SHA/image digest và so sánh P95, throughput, lỗi, queue drain và integrity.
- Benchmark Linux-native cần load generator độc lập và máy đích riêng để loại bỏ tranh chấp Docker Desktop/WSL2.

### Tải cố định lịch sử

- `150 req/s`: P95 **11,28 ms**, lỗi 0%
- `175 req/s`: P95 **24,85 ms**, lỗi 0%
- `200 req/s × 60 giây`: `12.001` request, P95 **177,46 ms**, lỗi 0%
- `250 req/s`: P95 `1,67 giây`, lỗi **15,75%**

### Laptop soak

- `100 req/s × 1800 giây` (sau khi nới ngưỡng AOF/RDB persistence của Redis)
- Run mới nhất: **`20261222T024332074Z-26600`**
- P50 / P90 / P95 / P99: **`4,407 / 7,826 / 9,662 / 18,447 ms`**
- 0 HTTP errors / 503 / 502 / transport / dropped / duplicate
- Peak tài nguyên: API CPU tổng `180,75%` (`942,8 MiB`); Worker `79,77%` (`453,8 MiB`); Postgres `143,6%` (`974,7 MiB`); Redis peak `99,88%` (median **`10,21%`**, `236,6 MiB`)
- Redis persistence: `rdb_saves=1`, `aof_rewrites=4`, `used_memory=128,58 MiB`, `evicted_keys=0`
- Gate soak: **PASS**, gồm flush và integrity (`180.100` attendance rows; `10/10` session finalized; `checkInDatabaseReads=0`)
- So sánh lịch sử: run `20261213T032905808Z-15524` PASS (`P95 = 18,217 ms`); run `20261208T052016398Z-20732` FAIL (timeout flush)
- Repeatability: **chưa đánh giá** (một lượt); `readyForPhase1=false`
- Đây là số đo Docker Desktop; Linux-native với load generator riêng chưa được nghiệm thu

```mermaid
xychart-beta
    title "HTTP P95 theo tải"
    x-axis ["150", "175", "200", "250"]
    y-axis "ms" 0 --> 1800
    bar [11.28, 24.85, 177.46, 1670]
```

---

## Slide 23 — Burst, mạng mô phỏng và phục hồi

### Nội dung cần nói

- Burst 1.200 VU mô phỏng nhiều sinh viên bấm điểm danh gần như đồng thời trên cùng fixture.
- 1.200 request và 240 poll request được chấp nhận trong lượt cục bộ; kết quả này không đại diện cho 1.200 sinh viên production thật.
- P95 handler 230 ms khác P95 end-to-end 4,01 giây vì k6 nhìn toàn thời gian qua proxy/network/client.
- Mô phỏng RTT 100 ms tạo độ trễ bổ sung, trong khi latency core cần được đọc theo server_request_ms và handler metrics.
- Redis restart chứng minh phục hồi buffer trong fixture; chưa chứng minh mất điện host, Sentinel failover hoặc zero-loss.
- Mixed outcome fixture ghi nhận `1.300 check-in + 50 duyệt REVIEW`, 0 lỗi HTTP; mong đợi `800 present / 200 absent / 0 duplicate`.
- Burst `1.200 VU – 20 session – 20 poller`
- Check-in: `1.200/1.200`
- Polling: `240/240`
- HTTP lỗi: `0%`
- Handler P95: `230 ms`
- End-to-end P95: `4,01 giây`
- Mạng RTT ~100 ms: P95 `117,66 ms`
- Redis restart fixture: `1.000/1.000` attendance buffer phục hồi
- Không phải bảo chứng HA production

```mermaid
xychart-beta
    title "175 req/s – 60 giây"
    x-axis ["Không shaping", "RTT ~100 ms"]
    y-axis "P95 ms" 0 --> 180
    bar [24.85, 117.66]
```

---

## Slide 24 — Tổng kết và hướng phát triển

### Nội dung cần nói

- Nhóm đã hoàn thiện mã nguồn cốt lõi, tính năng mới trên Mobile/Dashboard và **hardening hạ tầng Mục 1** (`redis-cache`, Nginx edge hardening, resource limits/log rotation, `7/7` container `healthy`).
- Trọng tâm đồ án là mô hình tiếp nhận burst có kiểm soát: không ghi toàn bộ DB đồng bộ, nhưng giữ khả năng đối soát và retry.
- Hiện trạng pilot: cấu hình vàng cho laptop soak đạt PASS một lượt (`P95 = 9,662 ms`), nhưng chưa mở cổng production.
- Điều kiện tiếp theo là Mục 2–3 (PgBouncer, Read Replica, Alertmanager, backup off-site, TLS cert thật), benchmark Linux-native, thiết bị thật và diễn tập Redis Sentinel failover.
- Công việc không kết thúc ở việc tăng tốc API: cần chứng minh cả queue drain, flush và phục hồi dữ liệu.

### Đã hoàn thiện

- Monorepo Mobile, Dashboard, Backend, Worker + `7/7` container `healthy`
- GPS/BLE/QR/Attestation policy, Web Forgot Password, `Khoa → Lớp`, xóa tòa nhà/phòng học (`404`/`409`)
- Ca học cố định DLU tách biệt thời gian phiên, tab `Thống kê` động, Excel kèm buổi vắng & `Ghi chú`, thống kê học kỳ động & hiệu ứng `Animated` trên Mobile
- CSDL **29 model / 31 bảng / 42 migration / 59 khóa ngoại**
- Hardening Mục 1: tách `redis-cache` (`allkeys-lru`), Nginx rate-limit/`gzip`/security headers/`nginx-tls.conf.example`, log rotation & resource limits, worker healthcheck

### Pilot

- Cấu hình: `3 API / 1 Worker` (perf stack), `pool 2/3`, `shards 2`, `backpressure 2000`
- Lượt soak laptop mới nhất (`20261222T024332074Z-26600`): `100 req/s × 30 phút` **PASS**, P95 **`9,662 ms`**, P99 **`18,447 ms`** (1 lượt; chưa đánh giá repeatability)

### Hạn chế

- Chưa có benchmark Linux-native độc lập
- Chưa nghiệm thu thiết bị thật (Play Integrity/App Attest, BLE phân tầng Android/iOS)
- Chưa nghiệm thu Redis Sentinel failover
- Soak 30 phút: gate của run mới nhất **PASS một lượt**; repeatability chưa đánh giá (`readyForPhase1=false`)
- Còn 2 suite mock backend cũ và 83 lỗi kiểu `StyleSheet` cũ ở `profile.tsx`
- Chưa gắn chứng chỉ TLS thật cho domain, firewall, secret manager, RPO/RTO

### Hướng phát triển (Mục 2–3 & nghiệm thu)

- PgBouncer + PostgreSQL Read Replica + Alertmanager & backup off-site tự động
- Gắn TLS cert thật trên domain, diễn tập Redis Sentinel failover và runbook production
- Multi-Beacon / Wi-Fi BSSID, WebSocket/SSE, cảnh báo sớm chuyên cần
- Hoàn thiện native build BLE, attestation staging, dọn 2 suite mock backend cũ & lỗi kiểu `profile.tsx`, và lặp lại soak để đánh giá repeatability

---

## Phần bổ sung — Lý thuyết nền và cách hiểu theo từng đối tượng

Phần này giải thích **vì sao** hệ thống chọn các cơ chế đã trình bày. Có thể dùng để trả lời câu hỏi phản biện hoặc diễn giải thêm khi người nghe chưa quen thuật ngữ; không cần đọc toàn bộ trong bài nói 15 phút.

Khi trình bày mỗi chủ đề, nên đi theo bốn bước:

1. Nêu nguyên lý chung trong kỹ thuật.
2. Nói vấn đề nguyên lý đó giải quyết trong nghiệp vụ điểm danh.
3. Chỉ ra hệ thống áp dụng nguyên lý ở thành phần nào.
4. Nêu giới hạn hoặc bằng chứng còn thiếu, tránh khẳng định vượt quá kết quả đã đo.

| Đối tượng / slide liên quan | Lý thuyết nền cần hiểu |
|---|---|
| Bài toán, yêu cầu, RBAC và nghiệp vụ — Slide 2, 9, 10 | Phân tích yêu cầu, actor/use case, kiểm soát truy cập theo vai trò, trạng thái nghiệp vụ và luồng đầu-cuối |
| GPS, Haversine và vị trí trong nhà — Slide 3, 4 | Hình học mặt cầu, sai số đo, vùng bất định, hợp nhất tín hiệu và giới hạn của RSSI |
| Attestation, nonce và đăng nhập — Slide 5, 6 | Challenge-response, freshness, chống replay, xác thực khác phân quyền, vòng đời access/refresh token |
| Kiến trúc và công nghệ — Slide 7, 8, 11, 12 | Phân lớp, hot path/cold path, xử lý bất đồng bộ, queue, backpressure, eventual consistency |
| Pool, shard, Sentinel và chốt phiên — Slide 13, 17 | Giới hạn tài nguyên, phân vùng tải, failover, idempotency, transaction boundary và phục hồi |
| Đánh giá rủi ro — Slide 14 | Scoring đa tín hiệu, hard rule, threshold, trade-off false positive/false negative |
| Cơ sở dữ liệu — Slide 15, 16 | Mô hình quan hệ, chuẩn hóa, khóa, constraint, transaction, current state và event/audit history |
| Mobile, Web và contract — Slide 18, 19 | Client-server, source of truth, API contract, polling/ETag và ranh giới tin cậy |
| Giám sát, CI/CD và backup — Slide 20 | Metrics/logs, kiểm thử nhiều tầng, backup/restore, RPO/RTO và điều kiện vận hành |
| Kiểm thử và kết quả — Slide 21, 22, 23 | Test pyramid, throughput, latency percentile, burst/soak, repeatability và nghiệm thu end-to-end |
| Kết luận — Slide 24 | Phân biệt thiết kế, triển khai, đo kiểm và chứng nhận production |

### A. Bài toán nghiệp vụ, yêu cầu và phân quyền

**Lý thuyết:** Phân tích nghiệp vụ bắt đầu từ tác nhân (actor), mục tiêu của họ và các điều kiện trước/sau của một use case. Yêu cầu chức năng mô tả hệ thống làm gì; yêu cầu phi chức năng mô tả chất lượng hoặc giới hạn như latency, tải, bảo mật, khả năng phục hồi. RBAC (Role-Based Access Control) gán quyền theo vai trò thay vì viết quyền riêng cho từng tài khoản.

**Cách hiểu của nhóm:** Điểm danh không chỉ là “gửi tọa độ rồi đánh dấu có mặt”. Một phiên phải được tạo trên lớp/roster hợp lệ, chỉ người có trong roster mới check-in, organizer xử lý ngoại lệ và cuối cùng hệ thống chốt dữ liệu. Vì vậy, dùng use case và role để kiểm tra ai được làm gì; dùng trạng thái phiên và transaction để bảo đảm các bước tạo phiên không để lại dữ liệu dở dang.

**Liên hệ triển khai:** `participant`, `organizer`, `admin` là role nghiệp vụ; backend phải kiểm tra quyền trên từng API. Việc ẩn nút trên Dashboard chỉ là UX, không phải cơ chế bảo mật. `Account` phục vụ đăng nhập, còn `User` là danh tính nghiệp vụ, vì vậy phải phân biệt `Account.id` và `User.id`.

**Điểm cần nói rõ:** Có use case hoặc role trong sơ đồ không tự chứng minh luồng đã nghiệm thu. Cần đối chiếu API, test, quyền truy cập và kết quả chạy thật.

### B. GPS, Haversine và độ bất định của phép đo

**Lý thuyết:** GPS biểu diễn vị trí bằng vĩ độ/kinh độ trên bề mặt Trái Đất. Haversine xấp xỉ khoảng cách cung lớn giữa hai điểm trên mặt cầu; khác với phép trừ trực tiếp kinh/vĩ độ, công thức có xét độ cong Trái Đất. Điện thoại cũng gửi ước lượng accuracy, thường được hiểu là bán kính tin cậy do hệ điều hành/thiết bị ước lượng, không phải cam kết vị trí thật chắc chắn nằm trong vòng tròn đó.

**Cách hiểu của nhóm:** Gọi `d` là khoảng cách đo được từ thiết bị đến tâm geofence, `a` là accuracy và `r` là bán kính cho phép. Nếu `d + a <= r`, ngay cả khi tính sai số theo hướng bất lợi, vị trí vẫn nằm trong vùng — đây là trường hợp `INSIDE`. Nếu `d - a > r`, vị trí vẫn nằm ngoài khi tính sai số theo hướng có lợi — đây là `OUTSIDE`. Nếu hai khoảng giao nhau với biên `r`, tín hiệu chưa đủ chắc chắn — đây là `UNCERTAIN`, nên cần thêm bằng chứng hoặc chuyển `REVIEW`.

**Liên hệ triển khai:** Server tính lại khoảng cách từ tọa độ nhận được, kiểm tra timestamp và accuracy rồi mới áp dụng geofence. Không nên tin kết luận `inside=true` do mobile tự gửi.

**Giới hạn:** Haversine chỉ tính khoảng cách bề mặt, không xác định tầng hoặc vị trí trong nhà. Accuracy do thiết bị báo có thể sai, GPS có thể bị giả lập; vì vậy GPS là một tín hiệu, không phải bằng chứng duy nhất.

### C. BLE, QR động và hợp nhất nhiều tín hiệu

**Lý thuyết:** Trong hệ thống nhiều cảm biến, mỗi tín hiệu có sai số và bối cảnh khác nhau. Kết hợp các tín hiệu độc lập hoặc bán độc lập có thể giảm phụ thuộc vào một phép đo đơn lẻ, nhưng không làm cho kết quả chắc chắn tuyệt đối. BLE RSSI là cường độ tín hiệu thu được; nó thường thay đổi theo khoảng cách nhưng còn bị ảnh hưởng bởi tường, cơ thể, vật liệu, hướng đặt beacon, nhiễu và thiết bị nhận.

**Cách hiểu của nhóm:** GPS giúp kiểm tra vị trí ngoài trời; BLE có thể bổ sung bối cảnh beacon/tầng/phòng; QR động cung cấp thêm bằng chứng phiên đang hoạt động. Backend nên kiểm tra các bằng chứng này theo policy và gắn với đúng session, thay vì coi một RSSI hoặc một QR là sự thật độc lập.

**QR động:** Mã được tạo từ bí mật/định danh phiên và khoảng thời gian hiện hành, sau đó luân phiên theo time window cấu hình. Hạn sử dụng ngắn thu hẹp khoảng thời gian mã bị lạm dụng, nhưng không ngăn hoàn toàn việc chụp/chia sẻ khi mã còn hiệu lực; cần kiểm tra session, thời gian, chữ ký/HMAC và trạng thái request ở server.

**Giới hạn:** BLE/QR chưa chứng minh tầng hoặc danh tính người dùng một cách tuyệt đối. RSSI cần hiệu chuẩn theo tòa nhà và thiết bị; QR có thể bị relay/chia sẻ trong thời hạn hiệu lực. Cần thử thực địa, đo false accept/false reject và nêu rõ policy hiện tại.

### D. Attestation, nonce và bảo mật tài khoản

**Lý thuyết:** Challenge-response dùng một thử thách mới do server tạo; client phải tạo bằng chứng gắn với thử thách đó. Nonce là giá trị dùng một lần hoặc trong thời gian ngắn, giúp server phân biệt bằng chứng mới với request cũ. Attestation bổ sung bằng chứng về ứng dụng/thiết bị hoặc môi trường chạy, nhưng không chứng minh người cầm máy đang đứng tại tọa độ nào.

**Cách hiểu của nhóm:** Server phát nonce gắn với user, session và device; client gửi bằng chứng tương ứng; server xác minh chữ ký/định danh ứng dụng và kiểm tra nonce chưa bị dùng. Với Apple App Attest, counter tăng đơn điệu giúp nhận ra assertion bị phát lại hoặc sai thứ tự.

**Xác thực và phân quyền:** Authentication trả lời “ai đang đăng nhập?”; authorization trả lời “người này được phép làm gì?”. Access token thường ngắn hạn để gọi API; refresh token có vòng đời dài hơn và cần rotation/revocation. RBAC vẫn phải được backend kiểm tra kể cả khi JWT đã hợp lệ.

**Giới hạn:** Attestation chứng minh một số thuộc tính của app/device theo provider, không phải bằng chứng tuyệt đối chống thiết bị bị chiếm quyền hay vị trí thật. Cấu hình code không thay thế việc lấy token/proof thật, kiểm tra bundle/package ID, replay và lỗi provider trên staging/thiết bị thật.

### E. Kiến trúc, queue, backpressure và tính nhất quán

**Lý thuyết:** Phân lớp client/API/worker/data tách trách nhiệm. API giữ phần cần phản hồi nhanh; worker xử lý công việc có thể hoàn tất sau. Queue giúp hấp thụ burst tạm thời, nhưng không tạo thêm công suất xử lý vô hạn. Nếu tốc độ request vào `λ` lớn hơn tốc độ worker xử lý `μ` trong thời gian dài, backlog sẽ tăng; đến giới hạn, hệ thống cần từ chối tải hoặc giảm tải.

**Cách hiểu của nhóm:** API nhận và xác minh check-in, Redis giữ trạng thái nóng/queue, Worker ghi các sự kiện bền vững xuống PostgreSQL. API có thể trả lời trước khi mọi bảng history/audit đã được ghi xong, nên trạng thái “đã nhận” cần phân biệt với “đã persist và finalize”.

**Backpressure:** Trả `503` kèm `Retry-After` là load shedding có kiểm soát. Đây là tín hiệu cho client rằng hệ thống tạm thời không thể nhận thêm; nó bảo vệ hệ thống nhưng request bị 503 không được tính là request thành công.

**Eventual consistency:** Trong xử lý bất đồng bộ, Redis và PostgreSQL có thể tạm thời thể hiện các giai đoạn khác nhau. Hệ thống cần idempotency, retry và đối soát để hội tụ về trạng thái bền vững. Không nên gọi đây là “exactly once” chỉ vì có queue hoặc unique key; nhiều hệ thống thực tế xử lý ít nhất một lần và chống tác động lặp bằng idempotency.

**Giới hạn:** Redis Lua có thể làm các thay đổi Redis nguyên tử với nhau, nhưng không tạo một transaction nguyên tử xuyên Redis và PostgreSQL. Vì vậy flush phải có ranh giới rõ: snapshot/lock, ghi DB, commit, rồi mới xóa buffer.

### F. Pool, sharding, Sentinel và khả năng phục hồi

**Connection pool:** Mở kết nối database tốn tài nguyên; pool tái sử dụng một số kết nối có giới hạn. Pool quá nhỏ tạo hàng chờ ở ứng dụng; pool quá lớn có thể làm PostgreSQL quá tải hoặc cạn `max_connections`. Kích thước pool cần tính theo số process/replica và mọi client khác, không chỉ một API instance.

**Sharding:** Chia công việc thành các partition để nhiều worker xử lý song song. Khi session được ánh xạ bằng `sessionId % WORKER_SHARDS`, cùng session đi vào cùng shard, giúp giữ thứ tự/lock theo phạm vi. Tăng shard chỉ chia partition; nếu chỉ có một worker hoặc PostgreSQL là bottleneck, throughput không tự tăng.

**Sentinel:** Redis Sentinel theo dõi master và hỗ trợ phát hiện/failover. Sentinel không chia dữ liệu/command theo shard như Redis Cluster và cũng không bảo đảm zero data loss; replication/failover cần đo RPO/RTO bằng diễn tập.

**Cách hiểu của nhóm:** Pool kiểm soát số kết nối; shard phân chia công việc; Sentinel giúp tìm master sau sự cố. Ba cơ chế giải quyết ba vấn đề khác nhau, không thể dùng thay thế lẫn nhau.

### G. Scoring và quyết định VALID/REVIEW/REJECTED

**Lý thuyết:** Weighted scoring tổng hợp nhiều tín hiệu thành một điểm để xử lý dữ liệu không chắc chắn. Threshold chia điểm thành các vùng quyết định. Hard rule là điều kiện loại trực tiếp, dùng khi có dấu hiệu không thể bù bằng điểm ở tín hiệu khác.

**Cách hiểu của nhóm:** GPS, mock-location và integrity có trọng số; một trường hợp vi phạm cứng như mock location/out-of-range có thể bị reject ngay. Vùng chưa đủ chứng cứ thì REVIEW để người có thẩm quyền xem xét, thay vì ép mọi request thành đúng/sai tự động.

**Trade-off:** Threshold cao hơn thường giảm chấp nhận nhầm nhưng có thể tăng từ chối nhầm; threshold thấp hơn có thể làm trải nghiệm dễ hơn nhưng tăng rủi ro gian lận. Cần đo false positive/false negative bằng dữ liệu thử nghiệm thực tế trước khi tinh chỉnh.

**Giới hạn:** Điểm số không phải xác suất gian lận trừ khi được hiệu chuẩn như một mô hình xác suất. Trọng số và ngưỡng hiện tại là policy nghiệp vụ; không nên nói “AI phát hiện gian lận” nếu hệ thống không dùng mô hình ML và chưa có dữ liệu đánh giá phù hợp.

### H. Database, ERD, transaction và audit

**Lý thuyết:** Cơ sở dữ liệu quan hệ tổ chức dữ liệu thành bảng và dùng primary key/foreign key để biểu diễn danh tính, quan hệ và toàn vẹn tham chiếu. Chuẩn hóa giúp tránh lặp dữ liệu và bất nhất cập nhật; index hỗ trợ truy vấn nhanh nhưng tăng chi phí ghi và dung lượng. Transaction bảo đảm các thao tác nằm trong cùng transaction cùng commit hoặc rollback.

**Cách hiểu của nhóm:** `AttendanceRecord` trả lời “trạng thái hiện tại là gì”; `AttendanceAttempt` trả lời “người dùng đã gửi những lần nào”; `AttendanceHistoryEvent` trả lời “điều gì đã xảy ra theo thời gian”; `AuditLog` trả lời “ai đã thực hiện hành động quản trị”. Tách các mục đích này giúp giữ trạng thái đọc nhanh mà vẫn có bằng chứng truy vết.

**Khóa và constraint:** Unique `(sessionId, userId)` ngăn hai hàng attendance hiện hành cho cùng người/phiên; foreign key ngăn quan hệ trỏ tới dữ liệu không tồn tại. Unique queue/source key hỗ trợ nhận diện khi worker retry, nhưng không thay cho transaction hoặc kiểm tra đủ dữ liệu ở tất cả bảng.

**Giới hạn:** Transaction PostgreSQL chỉ bao phủ thao tác trong PostgreSQL, không tự bao trùm Redis hoặc webhook HTTP. Schema/migration cũng phải được đối soát trên đúng môi trường; tên bảng trong mã nguồn không tự chứng minh database production đang có cùng cấu trúc.

### I. Redis buffer và cơ chế chốt phiên

**Lý thuyết:** Buffer gom nhiều thay đổi tạm thời để giảm ghi lặp; batch giúp giảm overhead nhưng làm tăng độ trễ trước khi dữ liệu được ghi cuối. Snapshot tạo một tập dữ liệu ổn định để flush; idempotent upsert giúp chạy lại mà không tạo thêm bản ghi trùng.

**Cách hiểu của nhóm:** Attempt queue và attendance buffer là hai cấu trúc khác nhau. Worker persist các lần thử; scheduler/reconciler chốt trạng thái attendance sau khi phiên và review window kết thúc. `finalizedAt` là dấu mốc nghiệp vụ cho biết phiên đã chốt; không nên suy ra điều đó chỉ từ queue rỗng.

**Quy tắc an toàn:** Giữ buffer cho tới khi PostgreSQL commit thành công; khi gặp lỗi, retry/reconcile thay vì xóa dữ liệu nguồn. Webhook outbox tạo cùng transaction với việc finalize để không mất sự kiện nội bộ nếu service ngoài đang lỗi.

**Giới hạn:** Đây là quy trình flush có snapshot/commit/cleanup, không phải distributed two-phase commit giữa Redis và PostgreSQL. Cần kiểm chứng lỗi ở từng điểm: trước ghi DB, giữa các batch, sau commit nhưng trước cleanup và khi Worker restart.

### J. Mobile, Dashboard và ranh giới tin cậy

**Lý thuyết:** Client-server tách giao diện/thu thập input khỏi quyết định nghiệp vụ và lưu trữ. Client có thể bị sửa đổi hoặc mất kết nối, nên server phải validate input, quyền truy cập và trạng thái hiện hành. API contract dùng chung giảm sai khác kiểu dữ liệu giữa client và backend nhưng không tự xác thực dữ liệu đầu vào.

**Cách hiểu của nhóm:** Mobile thu GPS/BLE/QR/device proof; Dashboard hỗ trợ organizer theo dõi/duyệt; Backend là nơi quyết định verdict cuối. `@gps-attendance/shared` giúp các ứng dụng dùng cùng DTO/error contract, còn backend vẫn kiểm tra quyền và dữ liệu.

**ETag/304:** ETag là mã đại diện phiên bản tài nguyên. Client gửi `If-None-Match`; nếu dữ liệu chưa đổi, server trả `304 Not Modified`, tránh tải lại payload. Nó tối ưu đọc nhưng không phải cơ chế realtime tuyệt đối và không thay thế authorization.

**Giới hạn:** Bản đồ chỉ trực quan hóa tọa độ; Expo Go không tự chứa module native BLE; giao diện thành công không chứng minh request đã được ghi bền vững.

### K. Observability, CI/CD, backup và khôi phục

**Lý thuyết:** Metrics cho biết xu hướng số lượng/độ trễ, logs giữ sự kiện chi tiết; hai loại bổ sung nhau. CI kiểm tra tính đúng đắn của revision trong môi trường tự động; nó không thay thế kiểm thử thiết bị, tải, failover hoặc staging. Backup chỉ có giá trị vận hành khi restore đã được kiểm chứng.

**RPO/RTO:** RPO là lượng dữ liệu tối đa tổ chức chấp nhận mất theo thời gian; RTO là thời gian tối đa để khôi phục dịch vụ. Đây là mục tiêu nghiệp vụ phải thống nhất rồi mới thiết kế backup/replication phù hợp.

**Cách hiểu của nhóm:** Dashboard queue/flush/API latency giúp tìm tầng nghẽn; logs giúp truy nguyên lỗi cụ thể. Workflow restore vào database tạm chứng minh script hoạt động với fixture, không chứng minh backup production đầy đủ hoặc RPO/RTO đã đạt.

### L. Kiểm thử chịu tải và cách giải thích kết quả

**Test pyramid:** Unit test kiểm tra hàm/quy tắc riêng; integration/E2E kiểm tra nhiều thành phần cùng hoạt động; load test đo đáp ứng dưới tải; soak tìm vấn đề tích lũy theo thời gian; burst kiểm tra tải dồn; failover kiểm tra phục hồi. Mỗi loại trả lời một câu hỏi khác nhau.

**Latency percentile:** P95 là giá trị mà 95% mẫu có thời gian nhỏ hơn hoặc bằng; 5% mẫu còn lại có thể chậm hơn. P99 cho thấy đuôi phân phối rõ hơn. P95 thấp không chứng minh không có timeout, dữ liệu sai hoặc flush chưa hoàn tất.

**Throughput và VU:** Arrival rate đo tốc độ request được lên lịch; throughput accepted đo tốc độ request được hệ thống chấp nhận; số request hoàn tất không nhất thiết bằng số dữ liệu đã finalize. VU là mức đồng thời, không phải tốc độ request.

**Repeatability:** Một lần đo không thể xác định độ ổn định giữa các lần chạy. Cùng profile cần chạy lặp, giữ nguyên image, tài nguyên, fixture, pool, replicas và network. Nếu một lần 200 req/s pass nhưng lần khác phát sinh 503, kết luận đúng là chưa ổn định chứ không chọn lượt tốt nhất.

**Cách nhóm diễn giải benchmark:** Run mới nhất 100 req/s trong 30 phút đã qua gate flush và integrity; một run lịch sử trước đó timeout khi flush. Hai verdict thuộc hai lần chạy khác nhau. Lượt mới chỉ có một repetition nên chưa chứng minh repeatability; cần đánh giá cả latency, errors, persistence và finalize thay vì chỉ nhìn HTTP P95.

### M. Cách trả lời phản biện: nguyên lý → áp dụng → bằng chứng → giới hạn

Khi được hỏi về một thành phần, có thể trả lời theo khuôn:

> - **Nguyên lý:** Nêu khái niệm kỹ thuật bằng một câu dễ hiểu.
> - **Áp dụng:** Chỉ ra thành phần nào trong hệ thống đang dùng nguyên lý đó và giải quyết vấn đề gì.
> - **Bằng chứng:** Nêu test hoặc artifact cụ thể đã chạy.
> - **Giới hạn:** Nêu điều chưa kiểm chứng, không biến thiết kế hoặc mục tiêu thành kết quả đã đạt.

Ví dụ với Redis: “Queue giúp hấp thụ burst ngắn; trong hệ thống, Redis nhận attempt để API không phải ghi mọi bảng đồng bộ. Run laptop soak mới nhất đã đối soát đủ attempt và attendance sau flush, nhưng mới có một repetition. Redis không thay PostgreSQL; kết quả này chưa chứng minh repeatability, HA hay production readiness.”

---

## Xác nhận mức hoàn thiện nội dung

| Phạm vi                                          | Kết quả               |
| ------------------------------------------------- | ----------------------- |
| Số slide                                         | **24/24 – 100%** |
| Mở đầu và đặt vấn đề                     | **100%**          |
| Cơ sở lý thuyết bảo mật                     | **100%**          |
| Kiến trúc chịu tải                            | **100%**          |
| Phân tích use case và RBAC                     | **100%**          |
| Cơ sở dữ liệu và Redis                       | **100%**          |
| Mobile và Dashboard                              | **100%**          |
| Giám sát, CI/CD và kiểm thử                  | **100%**          |
| Kết quả k6, giới hạn và hướng phát triển | **100%**          |

Kết luận thuyết trình:

> Bộ nội dung đã bao phủ **100% khung trình bày 24 slide** đã thống nhất. Nội dung phân biệt rõ phần đã triển khai, phần đã kiểm thử và phần còn cần nghiệm thu production.
