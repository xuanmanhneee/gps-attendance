# BÁO CÁO ĐỒ ÁN: HỆ THỐNG ĐIỂM DANH THÔNG MINH ĐỊNH VỊ GPS VÀ CHỐNG GIAN LẬN ĐA TẦNG

> **Phạm vi báo cáo:** Tài liệu mô tả kiến trúc và hiện trạng được xác nhận trong monorepo. Các ngưỡng yêu cầu, cấu hình mẫu và số liệu benchmark local được phân biệt rõ với kết quả nghiệm thu production.

## Mục lục

- [Chương 1. Tổng quan đề tài](#chương-1-tổng-quan-đề-tài)
- [Chương 2. Cơ sở lý thuyết và công nghệ sử dụng](#chương-2-cơ-sở-lý-thuyết-và-công-nghệ-sử-dụng)
- [Chương 3. Phân tích và thiết kế hệ thống](#chương-3-phân-tích-và-thiết-kế-hệ-thống)
- [Chương 4. Xây dựng và triển khai hệ thống](#chương-4-xây-dựng-và-triển-khai-hệ-thống)
- [Chương 5. Kiểm thử, đánh giá hiệu năng và hướng phát triển](#chương-5-kiểm-thử-đánh-giá-hiệu-năng-và-hướng-phát-triển)
- [Phụ lục A. Danh mục API chi tiết](#phụ-lục-a-danh-mục-api-chi-tiết)

---

## CHƯƠNG 1. TỔNG QUAN ĐỀ TÀI

### 1.1. Giới thiệu bài toán điểm danh trong môi trường đại học

Điểm danh đầu giờ là thao tác lặp lại ở nhiều lớp học, thường diễn ra trong một khoảng thời gian ngắn. Điểm danh giấy cần giảng viên gọi tên và tổng hợp thủ công; QR tĩnh có thể bị chia sẻ; GPS đơn lẻ có thể bị giả lập; còn việc cho hàng trăm hoặc hàng nghìn sinh viên gửi yêu cầu cùng lúc có thể gây nghẽn ở API hoặc cơ sở dữ liệu.

Đề tài xây dựng hệ thống điểm danh nhiều thành phần:

1. Sinh viên dùng ứng dụng di động để xác thực, lấy vị trí thiết bị và gửi check-in.
2. Backend xác thực danh tính, phiên học, thiết bị, vị trí và dấu hiệu rủi ro.
3. Admin Dashboard hỗ trợ quản lý học vụ, địa điểm, phiên điểm danh và các trường hợp cần xem xét.
4. Redis tiếp nhận dữ liệu trên luồng nóng; worker ghi dữ liệu theo lô xuống PostgreSQL.
5. Prometheus, Grafana, Docker Compose, GitHub Actions và k6 hỗ trợ quan sát, kiểm thử và vận hành.

### 1.2. Lý do chọn đề tài và hạn chế của giải pháp hiện hữu

| Cách làm                                | Hạn chế thường gặp                                                           |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| Điểm danh giấy/gọi tên                  | Tốn thời gian, khó tổng hợp, khó truy vết điều chỉnh                         |
| QR tĩnh                                 | Có thể chụp ảnh hoặc chia sẻ mã cho người khác                               |
| GPS đơn lẻ                              | Có thể bị ảnh hưởng bởi sai số định vị hoặc công cụ giả lập vị trí           |
| Ghi đồng bộ trực tiếp vào cơ sở dữ liệu | Nhiều yêu cầu đồng thời có thể tạo tải đột biến lên PostgreSQL               |
| Chỉ có một máy chủ/Redis đơn            | Có nguy cơ điểm lỗi đơn; cấu hình HA cần được triển khai và diễn tập thực tế |

Đề tài kết hợp nhiều tín hiệu và cơ chế: GPS/geofence, kiểm tra mock location, thời gian lấy mẫu, thiết bị và attestation, giới hạn tần suất, hàng đợi Redis, ghi theo lô, xử lý review và telemetry. VPN/proxy không được coi là bằng chứng gian lận GPS và hiện không phải một bộ phát hiện độc lập đã được nghiệm thu.

### 1.3. Mục tiêu đề tài

- Xây dựng một monorepo thống nhất cho backend, mobile, admin dashboard và thư viện dùng chung.
- Hỗ trợ tạo phiên điểm danh, thu thập GPS, đánh giá rủi ro, ghi nhận và tra cứu kết quả.
- Hạn chế gian lận bằng các lớp kiểm tra độc lập thay vì dựa vào một tín hiệu duy nhất.
- Hạn chế truy vấn đồng bộ trên luồng check-in và chịu được lưu lượng tăng đột biến.
- Có cơ chế điều tiết tải, giám sát, backup/restore và CI để hướng đến vận hành pilot.

Các mục tiêu hiệu năng như `p95 < 250 ms`, `>= 150 req/s`, Redis Sentinel HA và xác thực thiết bị vật lý là **mục tiêu/điều kiện nghiệm thu**, không tự động đồng nghĩa hệ thống production đã đạt. Kết quả benchmark hiện có được giới hạn trong môi trường local và trình bày ở Chương 5.

### 1.4. Phạm vi nghiên cứu và đối tượng sử dụng

| Đối tượng            | Vai trò và chức năng chính                                                           |
| -------------------- | ------------------------------------------------------------------------------------ |
| Sinh viên            | Đăng nhập, đăng ký thiết bị, nhận lịch/phiên, check-in GPS, xem kết quả và lịch sử   |
| Giảng viên/organizer | Quản lý lớp học phần, tạo và đóng phiên, theo dõi điểm danh, xử lý trường hợp review |
| Quản trị viên        | Quản lý tài khoản, đơn vị, địa điểm, thiết bị, cấu hình và kiểm toán                 |
| Backend/worker       | Xác thực, thẩm định, xếp hàng, ghi dữ liệu, xử lý phiên và phát telemetry            |

Hệ thống dùng ba role nội bộ trung tính `admin`, `organizer`, `participant`. Tài khoản đăng nhập (`Account`) và hồ sơ người dùng nghiệp vụ (`User`) là hai thực thể khác nhau. Mục tiêu nhận diện khuôn mặt đa yếu tố là hướng nghiên cứu tương lai, không phải tính năng hiện tại.

### 1.5. Phương pháp nghiên cứu và quy trình thực hiện

Nhóm thực hiện nghiên cứu theo quy trình tăng dần sau:

1. **Khảo sát bài toán thực tế:** phân tích quy trình điểm danh giấy/QR/GPS, các tình huống gian lận fake GPS, điểm danh hộ, gián đoạn mạng và nghẽn request tại đầu giờ học.
2. **Thu thập và đối chiếu tài nguyên:** kiểm tra hai hướng kiến trúc, mã nguồn monorepo, schema Prisma, API, mobile/dashboard, tài liệu benchmark và quy trình vận hành.
3. **Thiết kế kiến trúc phân tán:** tách luồng nhận request nhanh khỏi worker ghi bền vững; thống nhất học vụ, Location Registry, dữ liệu Redis, PostgreSQL và khung chống gian lận.
4. **Phát triển theo mô hình lặp:** triển khai bốn giai đoạn hardening gồm policy động/attestation, profiling/backpressure, Prometheus/Sentinel/sharded worker, CI/CD/backup/Pilot Runbook.
5. **Kiểm thử tầng đơn vị và tích hợp:** viết unit test cho policy, guards, validation, Redis và worker; chạy E2E cho API/database; chạy typecheck và test dashboard/mobile.
6. **Đo tải thực nghiệm:** sử dụng fixture cô lập và k6 ở nhiều mốc tải; đối soát queue, attendance buffer, attempt/history/audit/integrity, attendance record sau flush và số request trùng.
7. **Rà soát và hoàn thiện:** phân loại kết quả theo “đã nghiệm thu”, “cấu hình mẫu”, “benchmark local” hoặc “cần thiết bị/thực tế production” để không diễn giải kết quả chưa đủ bằng chứng.

Phương pháp này kết hợp nghiên cứu thiết kế hệ thống, nghiên cứu kiểm chứng bằng thực nghiệm và phân tích dữ liệu đo tải. Số lượng Test VU và req/s không được dùng thay cho population sinh viên production; kết luận chỉ hợp lệ trong cùng topology, tài nguyên, fixture và workload tương ứng.

### 1.6. Nguồn gốc kiến trúc và phạm vi đối chiếu hai phiên bản

Các tài liệu trước của đồ án mô tả hai nhánh phát triển:

| Dòng hệ thống               | Đặc điểm được ghi nhận trong tài liệu dự án                                                                      | Thành phần được bảo lưu trong monorepo hiện tại                           |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| V1.0 / kiến trúc ban đầu    | Tập trung Redis buffer, Lua atomic operations, xử lý bất đồng bộ và phiên linh hoạt                              | Kỹ thuật hot buffer, queue, Lua script, batch flush và chịu tải burst     |
| V1.2–V1.3 / codebase học vụ | Location Registry, lớp học phần/roster/timetable, API gần với nghiệp vụ thực tế, k6 và các vấn đề auth/timestamp | Academic Core, Location Registry, role/guard, kiểm thử k6 và hardening    |
| Monorepo hiện tại           | Hợp nhất mobile, admin, shared contracts, API, database và các cơ chế vận hành                                   | Một codebase với PostgreSQL/Prisma, Redis hot path, dashboard, Expo và CI |

Theo hướng học thuật, phiên bản V1.0 kế thừa và phát huy ưu điểm của kiến trúc xử lý bất đồng bộ, Redis buffer và Lua Script để giải quyết tải đột biến. Phiên bản V1.2–V1.3 bổ sung khung chuẩn hóa học vụ, Location Registry, phân quyền và quy trình kiểm thử. Kiến trúc hợp nhất V2.5 lấy đường hot path ở Redis để tiếp nhận event nhanh, đồng thời giữ PostgreSQL làm nguồn dữ liệu nghiệp vụ lâu dài và Academic Core làm ranh giới ngữ cảnh. Việc chốt tỷ lệ đóng góp nguyên mã hoặc đối chiếu lịch sử commit cần nguồn đối chiếu repository đầy đủ; vì vậy báo cáo tập trung đánh giá năng lực/kết quả của mã nguồn hiện hành thay vì công bố tỷ lệ gộp chưa được xác minh.

---

## CHƯƠNG 2. CƠ SỞ LÝ THUYẾT VÀ CÔNG NGHỆ SỬ DỤNG

### 2.1. Geofencing và các hình thức gian lận GPS

Vị trí được biểu diễn bằng vĩ độ, kinh độ, độ chính xác, thời điểm đo và cờ mock. `GeoService` tính khoảng cách giữa hai điểm trên mặt cầu bằng công thức Haversine. Gọi `d` là khoảng cách từ thiết bị đến tâm geofence, `a` là sai số GPS và `r` là bán kính phiên:

Với hai tọa độ $\varphi_1,\lambda_1$ và $\varphi_2,\lambda_2$, công thức Haversine được tính như sau:

$$
a_h=\sin^2\left(\frac{\varphi_2-\varphi_1}{2}\right)
+\cos(\varphi_1)\cos(\varphi_2)\sin^2\left(\frac{\lambda_2-\lambda_1}{2}\right)
$$

$$
c_h=2\operatorname{atan2}\left(\sqrt{a_h},\sqrt{1-a_h}\right)
$$

$$
d=R c_h,\qquad R\approx6.371.000\text{ m}
$$

Tọa độ được đổi sang radian trước khi tính. $d$ là khoảng cách cung nối hai điểm; kết quả được so sánh trực tiếp với bán kính geofence và độ chính xác GPS.

- **INSIDE:** `d + a <= r`, toàn bộ vùng sai số nằm trong geofence.
- **OUTSIDE:** `d - a > r`, ngay cả biên gần nhất cũng nằm ngoài geofence.
- **UNCERTAIN:** các trường hợp còn lại; không kết luận chắc chắn chỉ từ khoảng cách.

Các tín hiệu liên quan gồm:

- Cờ `mocked` do hệ điều hành/native location API cung cấp.
- Độ chính xác GPS và so sánh với ngưỡng phiên.
- Độ mới của timestamp: hiện `LocationTimestampCheck` dùng giới hạn tuổi tối đa 2 phút và lệch tương lai tối đa 30 giây.
- Tính toàn vẹn thiết bị, trạng thái thiết bị đã đăng ký/tin cậy và kết quả attestation.
- Tần suất gửi yêu cầu và tính duy nhất của check-in theo phiên/người dùng.

Các kiểm tra này làm tăng chi phí gian lận nhưng không thể chứng minh tuyệt đối người dùng đang ở đúng nơi chỉ bằng GPS. Thiết bị có thể trả về tọa độ không đáng tin cậy; GPS trong nhà cũng có thể có sai số lớn. Vì vậy kết quả có thể chuyển sang `REVIEW` thay vì tự động chấp nhận hoặc từ chối.

### 2.2. Chứng thực toàn vẹn thiết bị (Hardware Attestation)

Hệ thống tích hợp hai hướng xác thực:

- **Android – Google Play Integrity:** backend cấp challenge/nonce, nhận token và kiểm tra theo cấu hình Google Play Integrity. Biến môi trường và thông tin định danh ứng dụng phải khớp với ứng dụng được phát hành.
- **iOS – Apple App Attest:** thiết bị đăng ký khóa App Attest; backend kiểm tra attestation/assertion, nonce, app identifier, chữ ký và bộ đếm. Verifier có kiểm tra chuỗi chứng chỉ gốc Apple App Attest theo cấu hình.
- **Expo Go/demo:** có đường dẫn demo riêng; không được xem là nghiệm thu chứng thực phần cứng.

Với Android, verifier gọi Google Play Integrity decode API, kiểm tra package name, nonce/request hash, độ mới token, verdict ứng dụng `PLAY_RECOGNIZED`, thiết bị `MEETS_DEVICE_INTEGRITY` và licensing `LICENSED`. Với iOS, verifier kiểm tra chuỗi X.509, AAGUID/key ID, RP ID hash, nonce và khóa public; assertion tiếp theo được xác minh chữ ký và counter phải tăng để chống replay. Challenge được tiêu thụ một lần. Check-in hợp lệ về vị trí nhưng attestation không hợp lệ hoặc thiết bị chưa được xác minh có thể bị đưa vào `REVIEW`; thiết bị bị block, rooted/emulator theo verdict hoặc dùng trùng device có thể bị từ chối.

`pnpm --filter @gps-attendance/attendance verify:attestation-env` kiểm tra sự hiện diện và định dạng cấu hình staging mà không in secret. Lệnh này **không** chứng minh Google/Apple chấp nhận token thật và không thay thế kiểm thử trên thiết bị vật lý. Hướng dẫn nghiệm thu nằm trong [`docs/ATTESTATION_STAGING_CHECKLIST.md`](./docs/ATTESTATION_STAGING_CHECKLIST.md).

**Giới hạn cần nêu rõ:** luồng verifier provider và luồng chấm điểm cần được phân biệt. `IntegrityCheck` hiện có nhánh phân loại token/claim theo cấu trúc để tạo hệ số điểm; việc nhìn thấy chuỗi token hoặc JWT có cấu trúc không tự nó là xác minh mật mã thành công. Quyết định tin cậy phải dựa trên kết quả verifier phía server và cấu hình triển khai tương ứng. Chưa có bằng chứng nghiệm thu end-to-end trên điện thoại Android/iOS vật lý trong môi trường staging.

#### 2.2.1. JWT và Refresh Token Rotation

JWT xác thực trạng thái đăng nhập bằng chữ ký số: payload chứa `sub` là `User.id`, thời gian phát hành/hết hạn và các claim cần thiết. Server xác minh chữ ký và claim, sau đó gắn danh tính vào guard/handler. Access token ngắn hạn giảm cửa sổ sử dụng sau rò rỉ, nhưng nếu rút ngắn thời gian hết hạn quá mức sẽ làm luồng refresh thường xuyên hơn.

Refresh token lưu dạng hash trong `RefreshSession`, không lưu token nguyên văn. Khi refresh, hệ thống kiểm tra family/JTI, thu hồi session hiện tại và phát cặp token mới trong transaction. Nếu một refresh token cũ hoặc đã thay thế được gửi lại:

1. Hệ thống phát hiện reuse/replay.
2. Thu hồi toàn bộ family refresh session liên quan.
3. Các access token/JTI bị thu hồi có thể kiểm tra blacklist trên Redis.
4. Client buộc đăng nhập lại để thiết lập chuỗi session mới.

Mô hình này chống replay token tốt hơn việc cấp refresh token mới độc lập mà không theo dõi quan hệ thế hệ token.

### 2.3. Kiến trúc xử lý tải cao

Node.js dùng vòng lặp sự kiện (event loop) để điều phối callback/I/O; Fastify xử lý HTTP theo mô hình non-blocking thay vì tạo luồng OS cho từng request. Phép băm JWT, parse JSON, Redis pipeline và query bất đồng bộ không nên được coi là I/O thuần túy nếu chúng chiếm CPU đáng kể. Event Loop delay đo khoảng trễ khi event loop không kịp lập lịch tác vụ, tức sự kiện tiếp theo phải chờ CPU/garbage collection/log/I/O framework xử lý. Vì vậy p95/p99 delay, event loop utilization và HTTP duration cần xem cùng CPU, Redis latency, PostgreSQL và `server_request_ms` để phân biệt nút thắt.

#### 2.3.1. Redis queue và xử lý theo lô

Luồng check-in tách việc tiếp nhận khỏi thao tác ghi đồng bộ vào PostgreSQL:

1. API xác thực JWT, role, rate limit, dữ liệu đầu vào và tình trạng hệ thống.
2. Backend kiểm tra phiên, roster, vị trí, timestamp, thiết bị và mức rủi ro.
3. Kết quả attempt được ghi vào cấu trúc Redis bằng thao tác atomic/Lua phù hợp; dữ liệu được đưa vào queue để xử lý bất đồng bộ.
4. Worker lấy tối đa 250 attempt trong một batch và ghi các bản ghi liên quan xuống PostgreSQL.
5. Khi phiên kết thúc, quy trình flush hai pha khóa/đánh dấu buffer, bulk upsert attendance records, rồi hoàn tất/xóa trạng thái Redis sau khi ghi thành công.

Redis có namespace dành cho buffer, queue, khóa worker, roster và backpressure. Queue attempt (`attendance:attempts:queue`) không đồng nhất với buffer dùng để tập hợp trạng thái attendance của một phiên. Worker dùng cơ chế idempotent để giảm nguy cơ ghi trùng; ràng buộc DB `@@unique([sessionId, userId])` bảo vệ duy nhất attendance record cho mỗi người dùng trong một phiên.

Thời gian chờ xử lý review được đặt mặc định 24 giờ trước một số bước flush/đóng phiên. Cơ chế scheduler chuẩn bị roster trước phiên theo `ROSTER_INIT_BUFFER_MS`; giá trị cấu hình mặc định tương ứng 5 phút. Các worker/Redis HA trong Docker Compose là cấu hình tham khảo, chưa phải kết quả diễn tập production.

| Cấu phần                 | Chức năng                                                                                   | Cách bảo vệ dữ liệu                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Session context cache    | Lưu thông tin phiên, tọa độ geofence, thời gian mở/đóng, Building và tham số validation     | Tạo/pre-warm từ dữ liệu PostgreSQL; check-in không tự chấp nhận khi cache context bị thiếu          |
| Roster/attendance buffer | Nạp roster và trạng thái `absent`; cập nhật trạng thái nóng theo user trong session         | Khởi tạo theo batch tối đa 500 user/lô, `HSETNX` để không ghi đè trạng thái đã cập nhật             |
| Attempt queue            | Lưu attempt chờ ghi bền vững cùng queue ID/timestamp dùng để lấy batch                      | Redis sorted set/hash; retry phía worker dùng queue ID/source key và insert idempotent              |
| Device claim/trust cache | Hạn chế một device dùng cho nhiều participant cùng phiên; cache trust để tránh truy vấn lặp | Key theo user/device/session, TTL theo luồng; PostgreSQL vẫn lưu `RegisteredDevice`                 |
| Scheduler/lease          | Xếp lịch pre-warm/finalize và ngăn nhiều worker cùng xử lý job                              | Redis sorted set, lease có TTL và gia hạn; thao tác flush có thể chạy lại                           |
| Rate-limit keys          | Bộ đếm theo account/device hoặc IP/device                                                   | Lua cập nhật các bucket liên quan trong một lần đánh giá; check-in không dùng IP bucket chung Wi-Fi |

Đường lưu trữ có hai lớp khác mục đích:

1. **Attempt staging:** ghi `AttendanceAttempt`, history, integrity check và audit evidence vào queue Redis; worker batch ghi các bảng tương ứng.
2. **Attendance result buffer:** giữ trạng thái `present/absent/...` theo `(sessionId, userId)` khi session đang hoạt động; luồng cuối phiên đưa trạng thái này vào `AttendanceRecord`.

Nhờ tách hai lớp, phản hồi check-in không phải chờ nhiều câu SQL cho từng attempt. Đổi lại, queue/cache miss, Redis hết memory, worker dừng và thời gian AOF là các failure mode cần giám sát; persistence `appendfsync everysec` không loại bỏ hoàn toàn cửa sổ mất dữ liệu khi máy chủ đột ngột mất nguồn.

#### 2.3.1.1. Two-phase flush, scheduler và phục hồi

- Khi session được tạo, backend lưu session và các dòng `AttendanceRecord` mặc định `absent` theo roster trong PostgreSQL transaction; sau đó pre-warm roster/context vào Redis.
- Scheduler Redis chạy job flush sau `closeAt + reviewResolution.windowMs`; cửa sổ thông thường là 24 giờ. Perf fixtures chỉ được override thời gian này trong database/test stack riêng.
- Pha bắt đầu dùng `BEGIN_SESSION_FLUSH_SCRIPT` để đặt cờ đang flush và chụp buffer session. Các check-in đến khi session đã đóng/đang flush phải bị chặn theo trạng thái nghiệp vụ.
- Bản ghi được bulk upsert xuống PostgreSQL theo batch 100 (`FLUSH_BATCH_SIZE=100`). Chỉ sau khi DB xác nhận thành công mới gọi `COMPLETE_SESSION_FLUSH_SCRIPT` để dọn buffer; lỗi ghi không được xử lý như flush thành công.
- `SessionFlushReconcilerService` chạy mỗi 60 giây, chọn tối đa 50 session chưa finalize đã quá hạn review window cộng 2 phút grace. Reconciler dùng lease Redis TTL 120 giây, gia hạn mỗi 30 giây; xử lý từng session có log lỗi để lượt tiếp theo thử lại.
- Finalization được thiết kế idempotent. Phiên tích hợp tạo `WebhookDelivery` outbox trong cùng transaction với việc chốt phiên; worker giao webhook sau commit.

Các giá trị `batch=250` cho attempt queue và `batch=100` cho final attendance flush áp dụng cho hai luồng khác nhau, không phải hai cấu hình trùng nhau.

#### 2.3.2. Rate limiting và Backpressure HTTP 503

- Policy mặc định có giới hạn tổng thể 120 yêu cầu/phút; nhóm đã xác thực giới hạn 5/phút theo tài khoản và 5/phút theo tài khoản/thiết bị; nhóm chưa xác thực giới hạn 60/phút theo IP và 30/phút theo device ID.
- Route check-in production áp dụng giới hạn 5 request/phút cho mỗi tài khoản và 5 request/phút cho mỗi cặp tài khoản/thiết bị; không áp IP throttle cho check-in để tránh chặn sinh viên dùng chung Wi-Fi. Các route xác thực chưa đăng nhập vẫn bị giới hạn theo IP/thiết bị.
- Guard thiết bị áp dụng giới hạn cho các luồng cần kiểm soát; một số route có throttle riêng.
- `BackpressureGuard` kiểm tra backlog của `attendance:attempts:queue`. Số liệu được cache 500 ms để không gọi Redis trên mỗi request.
- Khi backlog **lớn hơn** ngưỡng mặc định `2.000`, route check-in trả HTTP `503 Service Unavailable`, mã `ATTENDANCE_SYSTEM_OVERLOADED` và header `Retry-After: 5`.
- `FetchHttpClient` chỉ tự retry tối đa một lần với lỗi 503 mang đúng mã quá tải; thời gian chờ tuân theo header `Retry-After` dạng số giây hoặc HTTP-date. Nếu chờ không hợp lệ/quá timeout 30 giây, lỗi được trả lên ứng dụng.

Backpressure là cơ chế bảo vệ khi quá tải, không phải bằng chứng hệ thống có thể duy trì vô hạn một mức RPS. Người vận hành cần theo dõi queue và tốc độ xử lý đồng thời.

#### 2.3.3. Redis Sentinel HA và worker phân vùng

`RedisModule` hỗ trợ:

- **Standalone:** `REDIS_HOST`, `REDIS_PORT`, tùy chọn `REDIS_PASSWORD`.
- **Sentinel:** `REDIS_SENTINELS` dạng danh sách `host:port`, `REDIS_MASTER_NAME`, tùy chọn `REDIS_SENTINEL_PASSWORD`.

Mẫu [`docker-compose.ha.yml`](./docker-compose.ha.yml) mô phỏng một master, hai replica và ba Sentinel; Redis persistence mẫu dùng `appendfsync everysec` và `noeviction`. Đây là cấu hình minh họa, không khẳng định đã chạy failover trên hạ tầng production; cần bổ sung quản lý secret, TLS, firewall, giám sát và diễn tập.

Worker phân vùng theo `sessionId % WORKER_SHARDS`, dùng khóa `attendance:attempts:worker-lock:{shard}`. Giá trị mặc định `WORKER_SHARDS=1` bảo toàn hành vi một shard. Khi scale, cấu hình shard phải đồng nhất giữa API/worker và toàn bộ worker liên quan; tăng shard không thay thế kiểm tra tính idempotent/thứ tự khi triển khai.

### 2.4. Ngăn xếp công nghệ

| Thành phần        | Công nghệ/phiên bản chính              | Trách nhiệm                                   |
| ----------------- | -------------------------------------- | --------------------------------------------- |
| Monorepo          | pnpm workspaces, TypeScript            | Chia sẻ package và công cụ giữa các ứng dụng  |
| Backend           | NestJS 11, Fastify, Prisma 7           | API, xác thực, quy tắc nghiệp vụ, worker      |
| Cơ sở dữ liệu     | PostgreSQL 16                          | Dữ liệu nghiệp vụ và audit                    |
| Cache/queue       | Redis, ioredis                         | Buffer, queue, rate limit, khóa và cache      |
| Admin             | React 19, Vite                         | Dashboard cho quản trị và giảng viên          |
| Mobile            | React Native, Expo SDK 54, Expo Router | Ứng dụng sinh viên                            |
| Shared            | `@gps-attendance/shared`               | DTO, contract, `ApiResponse<T>`, HTTP client  |
| Quan sát/kiểm thử | Prometheus, Grafana, k6                | Metrics, dashboard và load test               |
| Triển khai/CI     | Docker Compose, GitHub Actions         | Môi trường dịch vụ, kiểm tra tự động và image |

Admin hiện là React + Vite, **không phải Next.js**. Các cấu hình Linux-native, Sentinel và Docker được lưu trong repository là tài liệu/cấu hình mẫu cho đến khi triển khai, đo đạc và nghiệm thu trên hạ tầng mục tiêu.

---

## CHƯƠNG 3. PHÂN TÍCH VÀ THIẾT KẾ HỆ THỐNG

### 3.1. Phân tích yêu cầu hệ thống

#### 3.1.1. Yêu cầu chức năng

| Nhóm          | Yêu cầu chính                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| Sinh viên     | Đăng nhập/refresh token, đăng ký thiết bị, nhận challenge, gửi GPS check-in, xem lịch sử                           |
| Giảng viên    | Quản lý khóa học/lớp học phần/roster/thời khóa biểu; tạo, cập nhật, đóng/hủy phiên; xem attendance và xử lý review |
| Quản trị viên | Quản lý người dùng, đơn vị, campus/building/room, trạng thái thiết bị và audit                                     |
| Tích hợp      | Đồng bộ dữ liệu qua API key, nhận sự kiện webhook và tra cứu phiên tích hợp                                        |
| Vận hành      | Health/metrics/alerts, backup/restore, kiểm tra cấu hình attestation và CI                                         |

#### 3.1.2. Yêu cầu phi chức năng và trạng thái xác nhận

| Yêu cầu/đích                | Hiện trạng xác nhận                                                                                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP `p95 < 250 ms`         | Đạt trong một số kịch bản local có tải giới hạn; không đạt ở mọi mức tải. Chưa phải SLA production                                                   |
| Tối thiểu `150 req/s`       | Đã có benchmark local ở 150 và 175 req/s; khuyến nghị pilot vẫn giới hạn ban đầu ở mức không quá 150 req/s                                           |
| Không mất/ghi trùng dữ liệu | Có queue, retry/flush, idempotency và bài đối soát test; không thể suy rộng thành bảo đảm tuyệt đối khi chưa kiểm tra failure mode trên hạ tầng thật |
| Redis HA                    | Có cấu hình Sentinel mẫu, chưa xác nhận failover production                                                                                          |
| Play Integrity/App Attest   | Có code và checklist; chưa có bằng chứng nghiệm thu trên thiết bị thật/staging                                                                       |
| Linux-native benchmark      | Có compose/runbook hướng dẫn; số liệu hiện có chủ yếu từ Docker Desktop local                                                                        |
| Backup/restore              | Có script và workflow diễn tập trên PostgreSQL tạm; workflow không backup cơ sở dữ liệu production                                                   |

### 3.2. Thiết kế kiến trúc tổng thể

#### 3.2.1. Kiến trúc phân tán và luồng check-in

```mermaid
flowchart LR
    M[Mobile App] -->|HTTPS/JWT/GPS| API[Backend API - NestJS]
    A[Admin Dashboard] -->|HTTPS| API
    API -->|Validate session, roster, location, device| V[Validation Engine]
    V -->|Atomic enqueue/buffer| R[(Redis)]
    API -->|Health and metrics| P[Prometheus]
    W[Attendance Worker] -->|Consume queue / shard lock| R
    W -->|Batch upsert and audit| DB[(PostgreSQL)]
    API --> DB
    G[Grafana] --> P
    K[k6 load generator] -->|TARGET_BASE_URL| API
```

Luồng nghiệp vụ chi tiết:

1. Giảng viên/admin tạo phiên gắn với lớp học phần, lịch học và Building đã được hiệu chuẩn.
2. Roster được nạp/chuẩn bị để giảm truy vấn lặp trên luồng nóng.
3. Sinh viên đăng nhập, gửi yêu cầu challenge/attestation khi cần, sau đó gửi check-in gồm `sessionId`, `deviceId`, dữ liệu thiết bị và vị trí.
4. API chạy guard, validation và ghi nhận attempt; tùy kết quả, attempt có thể được xác nhận, đưa vào review hoặc bị từ chối.
5. Worker đọc queue theo batch, ghi attempt/history/audit/integrity data vào PostgreSQL.
6. Giảng viên theo dõi số liệu; sau thời gian review và khi đóng phiên, hệ thống flush attendance record cuối cùng.

Luồng check-in không có nghĩa mọi yêu cầu đều ghi đồng bộ ngay vào PostgreSQL. PostgreSQL là kho dữ liệu bền vững; Redis phục vụ đường nóng, queue và trạng thái tạm theo thiết kế.

##### Ma trận hợp nhất V2.5

| Tầng                  | Năng lực hợp nhất                                                                  | Trạng thái hiện tại                                                                   | Bằng chứng theo mã nguồn                                            |
| --------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Redis hot path        | Session/roster buffer, chống trùng thiết bị, Haversine cache và thao tác nguyên tử | Đã triển khai                                                                         | Lua scripts trong Redis record/check-in store                       |
| Asynchronous pipeline | Attempt staging, batch worker và queue idempotent                                  | Đã triển khai                                                                         | `RedisAttendanceCheckInStore`, worker và unique `queueId/sourceKey` |
| Lua two-phase flush   | Khóa buffer, snapshot, bulk upsert PostgreSQL, complete/dọn Redis                  | Đã triển khai                                                                         | `BEGIN_SESSION_FLUSH_SCRIPT`, `COMPLETE_SESSION_FLUSH_SCRIPT`       |
| Geofence/Dual-Anchor  | INSIDE/UNCERTAIN/OUTSIDE, accuracy, timestamp, vị trí giảng viên                   | Đã triển khai                                                                         | `GeoService`, location/mock/timestamp checks, lecturer verification |
| Hardware attestation  | Google Play Integrity và Apple App Attest                                          | Android có verifier; iOS có luồng/native verifier nhưng chưa nghiệm thu thiết bị thật | Device attestation/verifier, challenge và staging checklist         |
| Academic core         | Campus → Building → Room, course/section/timetable/roster                          | Đã triển khai                                                                         | `LocationRegistry`, academic/session services và Prisma models      |
| Auth/RBAC             | JWT `User.id`, refresh rotation, role và ownership guard                           | Đã triển khai                                                                         | Auth, account/refresh, guard và RBAC modules                        |
| Mobile/Admin          | Expo client, React/Vite dashboard, polling/review/export                           | Đã triển khai ở mức source; một số trang vẫn placeholder                              | Mobile routes/services; session/detail/registry/dashboard utilities |
| DevOps                | Docker, Nginx, CI, Prometheus/Grafana, backup/restore                              | Có cấu hình và workflow; chưa nghiệm thu production                                   | Compose, monitoring, scripts và GitHub Actions                      |

Ma trận này mô tả trạng thái mã nguồn, không suy ra mọi deliverable đã production-ready. Cụ thể, Redis HA/Sentinel, Linux-native benchmark, attestation thiết bị thật và sizing production vẫn cần test thêm.

##### Dữ liệu check-in và điều kiện đầu vào

Payload check-in tương đương cấu trúc sau (giá trị minh họa, không phải token thật):

```json
{
  "sessionId": 123,
  "qrToken": "optional-short-lived-session-token",
  "location": {
    "latitude": 10.7626,
    "longitude": 106.6602,
    "accuracy": 12,
    "timestamp": 1755345600000,
    "isMockLocation": false
  },
  "device": {
    "deviceId": "installation-id",
    "platform": "android",
    "model": "Android device model"
  },
  "integrity": {
    "integrityToken": "provider-token",
    "nonce": "single-use-server-nonce"
  }
}
```

`LocationDto` xác nhận latitude/longitude hợp lệ, accuracy từ 0–100 m, timestamp là epoch milliseconds không âm và mock flag là boolean. `DeviceDto` chỉ chấp nhận `android`/`ios`; integrity payload có giới hạn độ dài cho token, nonce và App Attest material. API dùng `ValidationPipe` whitelist/transform nhưng tắt implicit conversion; Fastify check-in schema tắt `coerceTypes`. Vì vậy client phải gửi kiểu dữ liệu đúng, server không cố sửa payload sai kiểu.

##### Trình tự xử lý check-in

1. `JwtAuthGuard` xác thực bearer access token, `RolesGuard` yêu cầu `participant`, guard rate limit kiểm tra bucket account/device và `BackpressureGuard` kiểm tra queue.
2. API đọc Redis pipeline: session context, lecturer anchor mới nhất, device trust, marker roster-warmed và với iOS là App Attest public key/counter cache.
3. API kiểm tra session tồn tại và đang mở trong `openAt..closeAt`; GPS timestamp quá cũ hoặc lệch tương lai trả lỗi `INVALID_LOCATION_TIMESTAMP`.
4. `AttemptCheck` ghi nhận lần thử và trả cờ quá số lần; `AttendanceRecord` buffer được kiểm tra để xác nhận user thuộc roster và chưa có mặt.
5. Backend kiểm tra trạng thái device (`TRUSTED`, `UNVERIFIED`, `BLOCKED`), device reuse trong session, challenge nonce và attestation provider. Nonce được consume một lần; Apple assertion counter phải tăng.
6. Validation engine kiểm tra mock flag, geofence, accuracy và vị trí giảng viên. Rooted/emulator theo verdict, device blocked, duplicate device và platform không hỗ trợ có thể bị từ chối trực tiếp.
7. Với kết quả không bị hard reject, hệ thống tính validation status, xét trust/attestation, QR override hợp lệ và tạo kết quả `VALID` hoặc `REVIEW`. Attendance record/attempt được cập nhật theo đường Redis/transaction tương ứng và metrics outcome được tăng.
8. Worker ghi attempt/history/integrity/audit theo batch; finalizer sau review window mới chốt buffer attendance.

Một số nhánh cache miss có fallback được đếm bằng `attendance_checkin_db_reads_total`; một số nhánh context không có cache sẽ fail-closed. Vì vậy số `0` trong benchmark chỉ xác nhận các fallback được instrument không chạy trong workload fixture đã pre-warm; nó không chứng minh mọi nhánh nghiệp vụ hay mọi SQL của ứng dụng không truy vấn DB.

#### 3.2.2. Confidence score và PolicyLoaderService

`PolicyLoaderService` đọc JSONC tại `ATTENDANCE_POLICY_PATH` khi NestJS khởi động. Nếu không cấu hình đường dẫn, service dùng policy mặc định. JSONC cho phép comment/trailing comma; schema được kiểm tra chặt và ứng dụng fail-fast khi cấu hình sai kiểu, thiếu trường bắt buộc hoặc tổng trọng số không bằng 100.

Policy mặc định cho phần scoring:

| Thành phần           | Trọng số |
| -------------------- | -------: |
| Location             |       40 |
| Mock-location signal |       25 |
| Device integrity     |       35 |
| **Tổng**             |  **100** |

- `VALID`: điểm từ 80 trở lên.
- `REVIEW`: điểm từ 60 đến dưới 80.
- `REJECTED`: điểm dưới 60 hoặc vi phạm điều kiện từ chối cứng.
- Review window mặc định: 24 giờ.
- Rate limit có cấu hình global và nhóm giới hạn authenticated/unauthenticated.

Tổng điểm confidence được mô hình hóa:

$$
S=W_L L+W_M(1-M)+W_I I
$$

Trong đó:

- $L=1$ với vị trí INSIDE, $L=0.5$ với UNCERTAIN ở nhánh review và $L=0$ với OUTSIDE.
- $M=1$ khi mock location xuất hiện; thành phần mock nhận $W_M(1-M)=0$.
- $I$ là coefficient integrity trong khoảng $[0,1]$.
- $W_L=40$, $W_M=25$, $W_I=35$ theo policy mặc định.

$$
\text{VALID}\iff S\ge80\ \land\ \text{không có hard reject}
$$

$$
\text{REVIEW}\iff60\le S<80\ \land\ \text{không có hard reject}
$$

$$
\text{REJECTED}\iff S<60\ \lor\ \text{có hard reject}
$$

Ví dụ INSIDE, không mock và $I=1$ cho $S=40+25+35=100$, có thể đạt `VALID` nếu các điều kiện domain khác hợp lệ. INSIDE, không mock và $I=0.5$ cho $S=82.5$; kết quả vẫn cần kết hợp chính sách attestation/trust cụ thể, không tự suy ra từ điểm số duy nhất. OUTSIDE hoặc mock là hard reject và không được bù thành VALID.

Với mẫu policy hiện tại, scoring trên nhánh vị trí INSIDE cộng 25 điểm non-mock, 40 điểm nằm trong geofence và tối đa 35 điểm integrity; tổng điểm được so với hai ngưỡng trên. Mock location và vị trí OUTSIDE là điều kiện hard reject trước scoring; vị trí UNCERTAIN đi qua nhánh xử lý biên/Dual-Anchor và có thể chuyển sang review hoặc rejected dựa trên accuracy, khoảng cách và vị trí giảng viên. Accuracy vượt session threshold chuyển sang review.

**Phạm vi áp dụng cần lưu ý:** runtime hiện sử dụng động scoring weights/ngưỡng, review window và các rate limit được nối với guard/throttler. Một số nhóm trong file mẫu như `timeWindow`, `sessionLifecycle`, `attemptLimit`, `locationValidation` hoặc các hệ số integrity tài liệu hóa chưa được nối đầy đủ vào hành vi runtime. Chẳng hạn timestamp check đang có hằng số 2 phút/30 giây trong `LocationTimestampCheck`. Thay file policy cần restart tiến trình; đây chưa phải hot reload.

Các giá trị vẫn do implementation quyết định gồm tối đa 3 attempt trong cửa sổ Redis 120 giây, roster pre-warm trước phiên 5 phút, device claim retention 60 phút và timestamp GPS 120 giây/30 giây. Không nên sửa riêng các trường tương ứng trong JSONC rồi kỳ vọng hành vi runtime đổi cho tới khi các trường đó được nối vào service.

File mẫu: [`server/attendance/config/attendance-policy.example.jsonc`](./server/attendance/config/attendance-policy.example.jsonc). Hướng dẫn biến môi trường nằm trong [`.env.example`](./.env.example) và README của backend.

#### 3.2.3. Event Loop, Backpressure và worker shard

`MonitoringService` dùng `perf_hooks` để quan sát Event Loop delay p95/p99 và utilization. Các chỉ số giúp nhận diện CPU/event-loop contention nhưng không tự xác định nguyên nhân cụ thể; cần đối chiếu profile, CPU, network, Redis và PostgreSQL.

Backpressure được thiết kế theo ngưỡng queue backlog `2.000` (có thể cấu hình qua biến môi trường), cache độ dài queue 500 ms và trả 503 khi backlog vượt ngưỡng. `Retry-After: 5` hướng dẫn client thời điểm thử lại; client chỉ tự retry một lần.

Worker shard dùng phần dư session ID để phân công nhóm khóa. Đặt `WORKER_SHARDS=1` giữ cách chạy hiện tại; khi mở rộng, phải đồng bộ cấu hình ở API/worker, kiểm soát thay đổi số shard và theo dõi queue, batch duration, lỗi flush.

### 3.3. Use case và cơ sở dữ liệu

#### 3.3.1. Use case theo vai trò

| Vai trò            | Use case                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `participant`      | Xác thực, đăng ký/attest thiết bị, check-in, xem attendance record và event của chính mình                                     |
| `organizer`        | Tạo/đóng/hủy phiên, quản lý course section/roster/timetable, xem live attendance/analytics, duyệt attempt và điều chỉnh status |
| `admin`            | Quản lý account/user/unit, location registry, thiết bị, policy và audit                                                        |
| Integration client | Đồng bộ unit/user, tạo/tra cứu/hủy phiên và nhận webhook theo quyền API key                                                    |

RBAC nội bộ dùng role trung tính; ánh xạ từ hệ thống bên ngoài cần được thực hiện tại ranh giới tích hợp. JWT mang định danh `User.id` cho nghiệp vụ; `Account.id` dùng cho tài khoản/xác thực và không thay thế `User.id`.

```mermaid
flowchart LR
    SV[Sinh viên] --> UC1[Đăng nhập / đăng ký thiết bị]
    SV --> UC2[Check-in GPS]
    SV --> UC3[Xem lịch sử điểm danh]
    GV[Giảng viên] --> UC4[Tạo phiên điểm danh]
    GV --> UC5[Theo dõi live attendance]
    GV --> UC6[Duyệt attempt REVIEW]
    GV --> UC7[Chốt phiên]
    AD[Admin] --> UC8[Quản lý học vụ và Location Registry]
    AD --> UC6
    UC4 --> UC2
    UC2 --> UC5
    UC5 --> UC6
    UC6 --> UC7
```

##### UC-01: Tạo phiên điểm danh

| Hạng mục       | Đặc tả                                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tác nhân chính | Organizer hoặc Admin                                                                                                                                          |
| Tiền điều kiện | Đăng nhập, thuộc course section được phép, Building/Room đã được hiệu chuẩn                                                                                   |
| Luồng chính    | Chọn section/slot → hệ thống tải tọa độ/radius từ Location Registry → nhập thời gian và chính sách → tạo session/roster → pre-warm Redis và lập lịch finalize |
| Ngoại lệ       | Section không tồn tại, không thuộc quyền, tọa độ chưa verified, thời gian không hợp lệ, import roster lỗi                                                     |
| Hậu điều kiện  | Session ở trạng thái hợp lệ, roster/context sẵn sàng và job lifecycle được ghi nhận                                                                           |

##### UC-02: Sinh viên check-in GPS

| Hạng mục       | Đặc tả                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tác nhân chính | Participant                                                                                                                                             |
| Tiền điều kiện | Phiên đang mở, sinh viên thuộc roster, có JWT, GPS/permission và device attestation khi bắt buộc                                                        |
| Luồng chính    | Gửi dữ liệu → guard xác thực → kiểm tra timestamp/roster/rate limit/device → tính Haversine và confidence → ghi Redis/queue → trả VALID/REVIEW/REJECTED |
| Ngoại lệ       | Phiên đóng/không tồn tại, TTL cache thiếu, mock, outside, stale/future GPS, duplicate device, nonce replay, attempt quá giới hạn, queue 503             |
| Hậu điều kiện  | VALID tạo/cập nhật trạng thái present; REVIEW chờ duyệt; REJECTED ghi lý do; worker persist bằng chứng bất đồng bộ                                      |

##### UC-03: Duyệt trường hợp REVIEW

| Hạng mục       | Đặc tả                                                                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Tác nhân chính | Organizer sở hữu phiên hoặc Admin                                                                                                    |
| Tiền điều kiện | Attempt ở trạng thái REVIEW, phiên chưa chốt hoặc trong cửa sổ cho phép review                                                       |
| Luồng chính    | Xem GPS/accuracy/device/reason → chọn APPROVED hoặc REJECTED → nhập ghi chú 3–500 ký tự → transaction cập nhật attempt/history/audit |
| Ngoại lệ       | Không có quyền, attempt không tồn tại, phiên đã finalize, lý do/note không hợp lệ                                                    |
| Hậu điều kiện  | APPROVED cập nhật record present theo luồng flush/transaction tương ứng; REJECTED giữ absent và ghi lý do                            |

##### UC-04: Chốt phiên (Finalization)

| Hạng mục       | Đặc tả                                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Tác nhân chính | Job scheduler/worker hoặc giảng viên đóng sớm                                                                                              |
| Tiền điều kiện | Phiên đóng, review window đủ điều kiện hoặc được quy trình chốt cho phép                                                                   |
| Luồng chính    | Claim job có lease → khóa buffer → snapshot → bulk upsert AttendanceRecord theo batch → tạo webhook/outbox nếu cần → complete và dọn Redis |
| Ngoại lệ       | Redis/PostgreSQL timeout, lease hết, session đã finalized, bulk upsert lỗi                                                                 |
| Hậu điều kiện  | Phiên finalized, record PostgreSQL toàn vẹn, buffer rỗng và webhook có thể retry idempotent                                                |

#### 3.3.2. Thiết kế dữ liệu PostgreSQL

Prisma schema hiện có **27 models**; migration còn tạo bảng `session_qr_challenges` do luồng QR challenge quản lý ngoài danh sách Prisma models. Các bảng nghiệp vụ chính được nhóm như sau:

| Nhóm                 | Models/bảng                                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Định danh và tổ chức | `Account`, `RefreshSession`, `User`, `Unit`, `Tag`, `UserTag`                                                          |
| Tích hợp             | `IntegrationClient`, `WebhookDelivery`                                                                                 |
| Địa điểm             | `Campus`, `Building`, `Room`                                                                                           |
| Học vụ               | `AcademicTerm`, `Course`, `CourseSection`, `ClassEnrollment`, `TimetableSlot`                                          |
| Điểm danh            | `AttendanceSession`, `AttendanceRecord`, `AttendanceAttempt`, `AttendanceHistoryEvent`, `LecturerLocationVerification` |
| Thông báo            | `Notification`, `UserNotificationState`, `PushToken`                                                                   |
| Thiết bị và toàn vẹn | `RegisteredDevice`, `DeviceIntegrityCheck`                                                                             |
| Kiểm toán            | `AuditLog`                                                                                                             |
| Challenge QR         | `session_qr_challenges` (migration/raw-query managed)                                                                  |

##### Danh mục model và trách nhiệm

| Model/bảng                                                         | Dữ liệu tiêu biểu                                                                            | Quan hệ/ràng buộc nghiệp vụ                                                                                                   |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `Account` / `accounts`                                             | username, password hash, trạng thái active/locked/disabled                                   | Một account gắn một `User`; refresh sessions bị cascade khi account bị xóa                                                    |
| `RefreshSession` / `refresh_sessions`                              | token hash, JTI, family ID, hết hạn, revoked, replaced-by                                    | Hash token không lưu raw; unique token hash/JTI và chuỗi rotation chống replay                                                |
| `User` / `users`                                                   | code, role, fullname, email, phone, unit, cohort, study mode                                 | Gốc quan hệ cho attendance, account, enrollment, device, notifications, audit                                                 |
| `Unit` / `units`                                                   | name, level, parent, externalCode                                                            | Cây tổ chức tự tham chiếu; externalCode unique để đồng bộ ngoài                                                               |
| `Tag` / `tags` và `UserTag` / `user_tags`                          | nhãn, owner và quan hệ user-tag                                                              | Bảng nối composite key `(tagId,userId)`                                                                                       |
| `IntegrationClient` / `integration_clients`                        | API key hash, webhook URL/secret, limit, active                                              | Chủ sở hữu phiên tích hợp và webhook; không lưu API key dạng rõ                                                               |
| `Campus` / `campuses`                                              | code, name                                                                                   | Một campus có nhiều buildings                                                                                                 |
| `Building` / `buildings`                                           | campus, tọa độ, radius, accuracy threshold, lecturer radius, verified/status                 | Tọa độ được quản lý tập trung; `verified` và `ACTIVE` là điều kiện cho sử dụng                                                |
| `Room` / `rooms`                                                   | mã/tên, tầng, building, trạng thái, tọa độ tùy chọn                                          | Có thể gắn course section, timetable slot và attendance session                                                               |
| `AcademicTerm` / `academic_terms`                                  | năm học, học kỳ, ngày bắt đầu/kết thúc                                                       | Unique `(academicYear, semester)`                                                                                             |
| `Course` / `courses`                                               | code, tên, credits, unit, active                                                             | Một course có nhiều course sections                                                                                           |
| `CourseSection` / `course_sections`                                | mã lớp, course, term, lecturer, room, capacity                                               | Unique `(termId, code)`; cha của enrollment/timetable/session                                                                 |
| `ClassEnrollment` / `class_enrollments`                            | section, user, status active/withdrawn/completed                                             | Composite key `(courseSectionId,userId)`; tạo roster session                                                                  |
| `TimetableSlot` / `timetable_slots`                                | ngày trong tuần/ngày cụ thể, start/end minute, room                                          | Thuộc course section; session có thể tham chiếu slot                                                                          |
| `AttendanceSession` / `attendance_sessions`                        | creator, thời gian, status, tọa độ/radius, criteria, building/room/section/slot, finalizedAt | Integration uniqueness `(integrationClientId,externalId)`; là aggregate gắn record, attempt, history, integrity, QR và outbox |
| `AttendanceRecord` / `attendance_records`                          | status absent/present/late/excused, check-in GPS, device, distance, updater                  | Unique `(sessionId,userId)`; status không có `review`                                                                         |
| `AttendanceAttempt` / `attendance_attempts`                        | payload GPS, distance, device, mock, result, reasons, review actor/note                      | Một request/thử kiểm tra; queueId unique; có thể được review và liên kết event                                                |
| `AttendanceHistoryEvent` / `attendance_history_events`             | loại event, status/result, reason/note, subject/actor/sourceKey                              | Lịch sử theo session/user; sourceKey unique hỗ trợ idempotency                                                                |
| `LecturerLocationVerification` / `lecturer_location_verifications` | lecturer GPS, accuracy, client/server time, distance, PASS/WARNING                           | Anchor phụ theo session, được dùng cho Dual-Anchor                                                                            |
| `RegisteredDevice` / `registered_devices`                          | user/device/platform/model, trust status, App Attest key/counter, first/last seen, blockedAt | Unique `(userId,deviceId)`; trust `UNVERIFIED/TRUSTED/BLOCKED`                                                                |
| `DeviceIntegrityCheck` / `device_integrity_checks`                 | provider, verdict, reasons, checkedAt                                                        | Gắn user và tùy chọn device/session; sourceKey unique                                                                         |
| `Notification` / `notifications`                                   | type/title/message, session, creator                                                         | Một notification có nhiều user delivery states                                                                                |
| `UserNotificationState` / `user_notification_states`               | recipient, readAt, deliveredAt                                                               | Composite key `(notificationId,userId)`                                                                                       |
| `PushToken` / `push_tokens`                                        | token, platform, device                                                                      | Push token unique; thuộc user                                                                                                 |
| `AuditLog` / `audit_logs`                                          | actor, action, entity type/id, JSON metadata, requestId                                      | Audit actor nullable để bảo toàn log nếu actor bị xóa; sourceKey unique                                                       |
| `WebhookDelivery` / `webhook_deliveries`                           | event ID/type, payload, retry count, next attempt, status/result                             | Unique event ID và `(client,session,eventType)`; index status/nextAttemptAt cho worker                                        |
| `session_qr_challenges`                                            | challenge/QR/session metadata theo migration                                                 | Không phải Prisma model; truy cập bằng migration/raw query                                                                    |

##### Trạng thái và ràng buộc quan trọng

| Enum                      | Giá trị                                           | Vai trò                                                      |
| ------------------------- | ------------------------------------------------- | ------------------------------------------------------------ |
| `Role`                    | `admin`, `organizer`, `participant`               | Phân quyền nội bộ                                            |
| `SessionStatus`           | `draft`, `pending`, `open`, `closed`, `cancelled` | Vòng đời phiên                                               |
| `AttendanceStatus`        | `absent`, `present`, `late`, `excused`            | Trạng thái bền vững của record                               |
| `AttendanceAttemptResult` | `APPROVED`, `REVIEW`, `REJECTED`                  | Kết quả từng lần thử; không đồng nhất với `AttendanceStatus` |
| `DeviceTrustStatus`       | `UNVERIFIED`, `TRUSTED`, `BLOCKED`                | Chính sách trust thiết bị                                    |
| `WebhookDeliveryStatus`   | `pending`, `delivered`, `failed`                  | Trạng thái giao webhook                                      |
| `EnrollmentStatus`        | `active`, `withdrawn`, `completed`                | Trạng thái roster                                            |

Các điểm thiết kế:

- Building thuộc Campus; Room thuộc Building. Building lưu tọa độ tâm, bán kính, trạng thái active và verified; phiên có thể lưu snapshot vị trí/bán kính đã chọn.
- Học vụ tổ chức theo Course, AcademicTerm, CourseSection, TimetableSlot và ClassEnrollment (roster).
- Attendance record duy nhất theo `@@unique([sessionId, userId])`.
- `AttendanceAttempt` lưu kết quả kiểm tra; `AttendanceHistoryEvent` và `AuditLog` cung cấp lịch sử nghiệp vụ và truy vết.
- `REVIEW` là kết quả/attempt cần xử lý, không phải một trạng thái attendance record độc lập.

##### Quan hệ dữ liệu chính

```mermaid
erDiagram
    USER ||--o| ACCOUNT : authenticates
    ACCOUNT ||--o{ REFRESH_SESSION : rotates
    UNIT ||--o{ USER : organizes
    UNIT ||--o{ UNIT : parent_child
    CAMPUS ||--o{ BUILDING : contains
    BUILDING ||--o{ ROOM : contains
    COURSE ||--o{ COURSE_SECTION : offers
    ACADEMIC_TERM ||--o{ COURSE_SECTION : schedules
    COURSE_SECTION ||--o{ CLASS_ENROLLMENT : roster
    USER ||--o{ CLASS_ENROLLMENT : enrolls
    COURSE_SECTION ||--o{ TIMETABLE_SLOT : has
    USER ||--o{ ATTENDANCE_SESSION : creates
    COURSE_SECTION ||--o{ ATTENDANCE_SESSION : instantiates
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_RECORD : records
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_ATTEMPT : receives
    USER ||--o{ ATTENDANCE_RECORD : attends
    USER ||--o{ ATTENDANCE_ATTEMPT : attempts
    ATTENDANCE_ATTEMPT ||--o{ ATTENDANCE_HISTORY_EVENT : explains
    ATTENDANCE_SESSION ||--o{ LECTURER_LOCATION_VERIFICATION : anchors
    USER ||--o{ REGISTERED_DEVICE : owns
    REGISTERED_DEVICE ||--o{ DEVICE_INTEGRITY_CHECK : verifies
    INTEGRATION_CLIENT ||--o{ ATTENDANCE_SESSION : integrates
    INTEGRATION_CLIENT ||--o{ WEBHOOK_DELIVERY : receives
    ATTENDANCE_SESSION ||--o{ WEBHOOK_DELIVERY : finalizes
```

##### Giao dịch và thứ tự ghi dữ liệu

| Thao tác               | PostgreSQL                                                                                   | Redis                                                                            | Hành vi lỗi/retry                                                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Tạo session            | Transaction tạo `AttendanceSession`, roster records `absent`, criteria và quan hệ học vụ     | Nạp roster/session context theo batch, đặt job pre-warm/finalize                 | Redis pre-warm có thể chạy lại; dữ liệu gốc session/roster vẫn nằm DB                                                                      |
| Check-in               | Không phụ thuộc vào một chuỗi SQL ghi từng bảng trên hot path; fallback reads được đếm riêng | Đọc cache bằng pipeline, atomically cập nhật buffer/attempt queue/device markers | Khi DB fallback không có dữ liệu hoặc cache không warm, service dùng fail-closed/fallback phù hợp; lỗi Redis không được giả làm thành công |
| Attempt persistence    | Worker `createMany` batches cho `AttendanceAttempt`, history, integrity và audit             | Queue còn item chưa persist; khóa worker theo shard                              | `queueId`/`sourceKey` unique và duplicate-skipping làm retry idempotent                                                                    |
| Session flush          | Transaction upsert `AttendanceRecord`, finalization metadata và integration outbox           | Khóa buffer trong begin phase; clear buffer chỉ sau khi DB commit                | Nếu DB lỗi, không gọi complete phase; scheduler/reconciler thử lại                                                                         |
| Manual status override | Transaction đọc trạng thái cũ, cập nhật record/history/audit                                 | Nếu record còn buffer thì Lua áp dụng atomic update và đánh dấu actor override   | Check-in sau đó không được ghi đè override; lý do bắt buộc để audit                                                                        |

Các foreign key dùng `Restrict`, `Cascade` hoặc `SetNull` theo mức độ bảo toàn dữ liệu. Ví dụ attendance record giữ ràng buộc với User nhưng được cascade theo session; audit actor nullable để không buộc xóa lịch sử khi user bị xóa. Các index theo session/status/time, user/time, queue status/nextAttemptAt phục vụ query nghiệp vụ và worker.

Redis key family chính gồm queue `attendance:attempts:queue`, worker locks theo shard, buffer attendance theo session, roster cache, rate-limit/cooldown keys và các key challenge/device. Tên cụ thể và TTL phải lấy từ implementation, không tự tạo key thủ công trong môi trường đang chạy.

---

## CHƯƠNG 4. XÂY DỰNG VÀ TRIỂN KHAI HỆ THỐNG

### 4.1. Tổ chức mã nguồn Monorepo

```text
.
├── client/
│   ├── admin-dashboard/       # React + Vite
│   └── mobile-client/         # React Native + Expo
├── packages/
│   └── shared/                # API contracts, DTOs, FetchHttpClient
├── server/
│   └── attendance/            # NestJS API, Prisma, Redis, worker, tests
├── infra/
│   └── monitoring/            # Prometheus và Grafana mẫu
├── docs/                      # System, pilot, attestation, conventions
├── scripts/                   # Backup/restore và công cụ repository
├── .github/workflows/         # CI và backup/restore verify
├── docker-compose*.yml        # Môi trường local/perf/HA
└── README.md
```

Backend conventions được mô tả trong [`docs/conventions/`](./docs/conventions/). Tài liệu kiến trúc tổng hợp nằm trong [`docs/SYSTEM.md`](./docs/SYSTEM.md).

### 4.2. Backend cốt lõi và các cơ chế nâng cao

Backend dùng NestJS/Fastify theo module domain, DTO và guard; dữ liệu truy cập thông qua Prisma/repository pattern. Các controller chính:

| API prefix                                     | Nghiệp vụ                                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `/v0/user/auth`, `/v0/admin/auth`              | Login, refresh, logout                                                                       |
| `/v0/attendance`                               | Challenge, đăng ký App Attest, check-in                                                      |
| `/v0/attendance-sessions`                      | Tạo/quản lý phiên, course section, roster, timetable, analytics, review, live attendance, QR |
| `/v0/attendance/records`                       | Tra cứu record, summary và history của người dùng                                            |
| `/v0/location-registry`                        | Campus, building, room                                                                       |
| `/v0/admin/devices`                            | Danh sách, trust và thay thế thiết bị                                                        |
| `/v0/users`, `/v0/accounts`, `/units`, `/tags` | Tài khoản, hồ sơ, đơn vị và tag                                                              |
| `/v1/integration`                              | API dành cho hệ thống tích hợp                                                               |
| `/health`, `/v0/health`                        | Health, metrics và alerts                                                                    |

#### Khởi tạo ứng dụng và module backend

`src/main.ts` khởi tạo NestJS trên Fastify với body limit 1 MiB, tắt implicit type coercion, gắn request ID, `ApiExceptionFilter`, CORS allowlist, `ValidationPipe` (`whitelist`, `transform`) và Swagger `/api-docs`. API listen trên `0.0.0.0`; mặc định `PORT=3000`, `HTTP_BACKLOG=4096`. Khi `APP_ROLE=worker`, tiến trình gọi `app.init()` rồi không mở HTTP listener.

| Module                          | Trách nhiệm runtime                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| `auth`, `account`               | Local login, JWT, refresh-session rotation/revocation, account repository                 |
| `users`, `units`, `tags`        | Hồ sơ người dùng, cây đơn vị, tag và bộ lọc roster                                        |
| `location-registry`             | Campus/Building/Room CRUD, verification/active state                                      |
| `attendance-sessions`           | Tạo/đóng/hủy phiên, academic core, roster, timetable, analytics, QR, review, finalization |
| `attendance-check-in`           | Challenge, App Attest registration, attempt/device check, Redis hot path                  |
| `attendance-validation`, `geo`  | Mock, Haversine, confidence score, accuracy, timestamp, Dual-Anchor                       |
| `attendance-record`             | Redis attendance buffer, PostgreSQL records, history, manual status override              |
| `device-trust`                  | RegisteredDevice trust state, admin approve/block/replace                                 |
| `integration`                   | API key guard, upsert đồng bộ, integration session, webhook outbox worker                 |
| `job-scheduler`                 | Redis sorted-set jobs, lease và retry                                                     |
| `redis`, `prisma`               | Standalone/Sentinel connection, Redis abstraction và PostgreSQL adapter                   |
| `health`, `audit-log`, `common` | Health/metrics, audit, exception mapping, logging, guards, request ID                     |

Production repositories được bind qua DI token/interface; mock repositories chỉ dành cho unit tests. Điều này tách domain service khỏi adapter Prisma/Redis.

#### Xác thực, định danh và refresh-token rotation

- Hai nhóm endpoint login tách role: `/v0/user/auth/*` chỉ nhận `participant`; `/v0/admin/auth/*` nhận `organizer` và `admin`.
- Password được so sánh bằng bcrypt. Access token dùng `JWT_SECRET`/`EXPIRES_IN`; refresh token dùng `REFRESH_TOKEN_SECRET`/`REFRESH_TOKEN_EXPIRES_IN`.
- JWT `sub` là `User.id`, không phải `Account.id`. `AuthenticatedUser.userId` được dùng cho các thao tác nghiệp vụ; Account chỉ giữ username/password/status và là parent của refresh sessions.
- Bảng `refresh_sessions` chỉ lưu token hash, JTI, family ID, thời hạn, thu hồi và quan hệ `replacedBySessionId`. Khi refresh, transaction xoay token; replay token cũ kích hoạt cơ chế phát hiện reuse/thu hồi family.
- Logout thu hồi refresh session và sử dụng Redis blacklist cho token/JTI; client vẫn cần xóa token local khi logout.
- `JwtAuthGuard` chỉ xác thực danh tính; `RolesGuard` kiểm tra role; controller/session service còn áp dụng ownership như organizer chỉ được xem/sửa phiên của mình trừ admin.

#### Danh mục API theo module

Các endpoint nghiệp vụ được gom theo module để chương chính tập trung vào luồng hoạt động; danh mục route đầy đủ nằm ở [Phụ lục A](#phụ-lục-a-danh-mục-api-chi-tiết). Mọi response nghiệp vụ dùng `ApiResponse<T>` trừ `304` và một số route health/metrics đặc thù.

| Nhóm API           | Route chính                                            | Vai trò           | Chức năng                                         |
| ------------------ | ------------------------------------------------------ | ----------------- | ------------------------------------------------- |
| Xác thực           | `/v0/user/auth/*`, `/v0/admin/auth/*`                  | Public/JWT        | Login, refresh, logout                            |
| Người dùng/tổ chức | `/v0/users/*`, `/v0/accounts/*`, `/units/*`, `/tags/*` | JWT/role          | Hồ sơ, account, unit và tag                       |
| Phiên điểm danh    | `/v0/attendance-sessions/*`                            | Organizer/admin   | Tạo/đóng/hủy, roster, live, QR, review, analytics |
| Check-in           | `/v0/attendance/*`                                     | Participant       | Challenge, registration, check-in, record/history |
| Địa điểm/thiết bị  | `/v0/location-registry/*`, `/v0/admin/devices/*`       | Admin/authorized  | Campus/building/room và device trust              |
| Tích hợp           | `/v1/integration/*`                                    | API key           | Đồng bộ LMS, session và webhook                   |
| Giám sát           | `/`, `/health/*`, `/v0/health/*`                       | Public/monitoring | Health, alert và Prometheus metrics               |

##### API response và error handling

```json
{
  "success": true,
  "data": {
    "status": "REVIEW",
    "reasons": ["UNCERTAIN_BOUNDARY", "LOW_LOCATION_ACCURACY"]
  }
}
```

```json
{
  "success": false,
  "code": "ATTENDANCE_SYSTEM_OVERLOADED",
  "message": "Hệ thống đang quá tải; thử lại theo giá trị của header Retry-After"
}
```

`ApiExceptionFilter` giữ shape lỗi nhất quán `{success:false, code, message}`; lỗi domain có namespace theo module, không trả success-shaped fallback. Với 503 overload, header `Retry-After` là một phần hợp đồng chứ không chỉ là text trong body. DTO validation dùng whitelist để loại field ngoài schema.

#### 4.2.1. Check-in, xác thực và chấm điểm

`POST /v0/attendance/check-in` yêu cầu JWT và role `participant`. Luồng áp dụng `JwtAuthGuard`, `DeviceRateLimitGuard`, `RolesGuard` và `BackpressureGuard`, sau đó chuyển nghiệp vụ cho `AttendanceCheckInService`.

Các kiểm tra gồm:

- Xác thực người dùng, phiên mở, roster và tính duy nhất check-in.
- Kiểm tra dữ liệu tọa độ, accuracy, timestamp và cờ mock.
- Tính khoảng cách geofence theo Haversine và xét sai số GPS.
- Kiểm tra trust/attestation của thiết bị theo luồng được cấu hình.
- Tính score để phân loại VALID/REVIEW/REJECTED; các điều kiện cứng có thể từ chối bất kể score.
- Ghi attempt và sự kiện; worker xử lý ghi bền vững theo batch.

`VALID` đòi hỏi kết quả validation hợp lệ, attestation hợp lệ (hoặc demo/trust waiver theo cấu hình) và thiết bị không ở trạng thái `UNVERIFIED`; nếu chưa thỏa điều kiện tin cậy, attempt có thể được ghi nhận là `REVIEW`. Các reason như `MOCK_LOCATION`, `OUT_OF_RANGE`, `TOO_MANY_ATTEMPTS`, `DUPLICATE_DEVICE`, `DEVICE_BLOCKED`, `LOW_LOCATION_ACCURACY`, `UNCERTAIN_BOUNDARY` và `DEVICE_ATTESTATION_FAILED` giúp giảng viên/admin truy vết quyết định.

Session có thể được tạo từ lớp học phần và timetable, dùng tọa độ/bán kính Building thay vì để từng người nhập tùy ý. Tùy luồng, hệ thống hỗ trợ dynamic QR; QR có thể hỗ trợ một số trường hợp `REVIEW` do boundary/accuracy thấp. Xác minh vị trí giảng viên (dual-anchor) đo khoảng cách đến anchor; ngưỡng mặc định 25 m hoặc giá trị cấu hình theo phiên. Luồng integration hỗ trợ đồng bộ unit/user, tạo/tra cứu/hủy phiên và phát webhook qua outbox.

##### Bảng quyết định validation

| Thứ tự | Điều kiện                                                                       | Hành vi                                                           |
| -----: | ------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
|      1 | Session không tồn tại                                                           | `404`; không tạo attendance record                                |
|      2 | Session chưa mở/đã đóng hoặc thời gian ngoài `openAt..closeAt`                  | `SESSION_NOT_OPEN`                                                |
|      3 | Timestamp GPS cũ hơn 120 giây hoặc lệch tương lai quá 30 giây                   | `INVALID_LOCATION_TIMESTAMP`                                      |
|      4 | Participant không thuộc roster                                                  | Attempt `REJECTED`, reason `USER_NOT_IN_SESSION`                  |
|      5 | Đã `present`                                                                    | Conflict `ALREADY_CHECKED_IN`                                     |
|      6 | Vượt 3 attempt trong cửa sổ 120 giây                                            | Attempt `REJECTED`, reason `TOO_MANY_ATTEMPTS`                    |
|      7 | Device blocked, trùng device trong cùng phiên hoặc rooted/emulator theo verdict | `DEVICE_BLOCKED`/`DUPLICATE_DEVICE`                               |
|      8 | Mock location                                                                   | Hard reject `MOCK_LOCATION`                                       |
|      9 | `distance - accuracy > radius`                                                  | Hard reject `OUT_OF_RANGE`                                        |
|     10 | Accuracy vượt ngưỡng session                                                    | `REVIEW` với `LOW_LOCATION_ACCURACY`                              |
|     11 | Vị trí chắc chắn INSIDE, score đủ, attestation/trust hợp lệ                     | `VALID`                                                           |
|     12 | Vùng UNCERTAIN, thiếu anchor hoặc tín hiệu thiết bị/GPS chưa chắc chắn          | `REVIEW` hoặc `REJECTED` theo Dual-Anchor/risk signals            |
|     13 | QR HMAC còn hạn và validation đang REVIEW vì boundary/accuracy cho phép         | Có thể đổi verdict thành `VALID`, gắn reason `INDOOR_QR_VERIFIED` |

`LocationCheck` phân loại INSIDE khi `distance + accuracy <= radius`; OUTSIDE khi `distance - accuracy > radius`; phần giao nhau là UNCERTAIN. `GeoService` dùng bán kính Trái Đất xấp xỉ 6.371.000 m. Ngoài địa lý, `AttendanceValidationService` có các nhánh an toàn: nếu không có anchor giảng viên, kết quả không tự suy diễn NEAR; nếu NEAR thì giữ REVIEW ở vùng biên chứ không tự động cấp VALID. Khi GPS accuracy cao và integrity coefficient thấp, nguy cơ tăng có thể đẩy boundary thành REJECTED.

##### Review và can thiệp của người có quyền

`AttendanceAttempt` giữ result/reasons và thông tin review; reviewer chỉ chọn `APPROVED` hoặc `REJECTED`, ghi note 3–500 ký tự; khi từ chối, lý do thuộc nhóm `OUTSIDE_GEOFENCE`, `GPS_INACCURATE`, `MOCK_LOCATION`, `DEVICE_ISSUE`, `OTHER`. Review được thực hiện trong transaction và tạo lịch sử. Record attendance có enum `absent/present/late/excused`, không có `review`; trạng thái REVIEW và quyết định review được truy nguyên qua attempt/history.

#### Mã nguồn minh họa cốt lõi

Lua Script bảo đảm việc kiểm tra trạng thái buffer và cập nhật không bị xen kẽ giữa hai tiến trình Redis:

```lua
local key = KEYS[1]
local userId = ARGV[1]
local flushing = redis.call('EXISTS', KEYS[2])
if flushing == 1 then
  return {4, 'session-flushing'}
end

local record = redis.call('HGET', key, userId)
if not record then
  return {0, 'roster-missing'}
end

if cjson.decode(record).status == 'present' then
  return {1, 'already-present'}
end

redis.call('HSET', key, userId, ARGV[2])
return {3, 'present'}
```

Đoạn trên minh họa nguyên tắc; implementation thực tế còn kiểm tra ownership, hủy REVIEW/override, claim device và code trạng thái nguyên tử. Lua được chọn vì Redis thực thi script nguyên tử trên một server, tránh time-of-check/to-time-of-update. Worker hoặc API retry không thay đổi bản ghi đã được commit nhờ unique/source-key logic.

`BackpressureGuard` chỉ đọc Redis theo cache 500 ms thay vì round-trip cho mọi request:

```typescript
const backlog = await this.backpressure.getQueueLengthCached();
if (backlog <= this.threshold) return true;

throw new ServiceUnavailableException({
  code: 'ATTENDANCE_SYSTEM_OVERLOADED',
  message: 'Hệ thống đang quá tải',
});
```

Guard gắn `Retry-After: 5` ở response/header và không ghi attendance record khi request bị chặn. Cache backlog hạ tải Redis; ngưỡng có thể cấu hình bằng `ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD`.

`PolicyLoaderService` nạp JSONC, validate strict và fail-fast khi khởi động:

```typescript
const raw = await fs.readFile(path, 'utf8');
const json = parseJsonc(raw);
validatePolicySchema(json);

const total =
  json.scoring.locationWeight +
  json.scoring.mockWeight +
  json.scoring.integrityWeight;

if (total !== 100) {
  throw new Error('Attendance policy weights must sum to 100');
}
```

#### 4.2.2. Play Integrity, App Attest và kiểm tra cấu hình

Backend có challenge service, verifier Google Play Integrity và Apple App Attest verifier/registration; các luồng này giữ tách biệt để không làm thay đổi logic xác minh hiện có khi cấu hình policy. `verify:attestation-env` chỉ kiểm tra cấu hình cục bộ/staging và không gửi secret ra log.

Checklist thao tác thật, bao gồm cấu hình staging, phát hành bản ứng dụng phù hợp, nhận token thật và kiểm tra assertion trên thiết bị, nằm ở [`docs/ATTESTATION_STAGING_CHECKLIST.md`](./docs/ATTESTATION_STAGING_CHECKLIST.md). Không ghi credentials vào source control; dùng secret manager của môi trường triển khai.

Biến môi trường liên quan gồm `GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME`, `GOOGLE_APPLICATION_CREDENTIALS_JSON`, `APPLE_APP_ATTEST_APP_ID`, `APPLE_APP_ATTEST_ROOT_CA_PEM` và `APPLE_APP_ATTEST_ENVIRONMENT`. Android token được giải mã bằng Google API thay vì chỉ đọc payload JWT ở client; expected nonce/request hash, package, timestamp, app recognition, device verdict và licensing phải phù hợp. iOS verifier kiểm tra certificate chain, attestation object, RP ID, app ID/key ID, nonce, public key và assertion signature/counter. Nếu credentials/provider thiếu, server không coi token chưa xác minh là hợp lệ.

`EXPO_GO_DEMO_ATTESTATION_TOKEN` chỉ có thể bypass trong demo khi cờ demo được bật và cấu hình môi trường hợp lệ; đây không phải cách nghiệm thu thật. Load-test token riêng chỉ được chấp nhận khi `NODE_ENV=test`, `LOAD_TEST_MODE=true` và database đúng tên `gps_attendance_loadtest`; `main.ts` fail-fast nếu bật trong điều kiện khác.

#### 4.2.3. Queue, batch, health và backpressure

- `RedisAttendanceCheckInStore` nhận attempt, quản lý queue/buffer và khóa worker.
- Batch flush tối đa 250 attempt; thời gian flush được ghi metric.
- `/health/metrics` cung cấp metrics Prometheus; `/health`/`/v0/health` cung cấp trạng thái dịch vụ và queue.
- Khi backlog vượt ngưỡng, check-in trả 503 như mô tả tại Chương 2.
- Worker shard được điều khiển bằng `WORKER_SHARDS`; default 1.

Một số thao tác truy vấn fallback phục vụ luồng kiểm tra được đếm bằng `checkInDatabaseReads`; đây không phải bộ đếm tổng mọi truy vấn PostgreSQL của toàn ứng dụng.

Worker attempt queue polling theo interval 250 ms, khóa shard để không hai worker cùng xử lý một partition. Batch ghi nhiều loại evidence; các unique source keys/queue IDs cho phép retry. Worker role cũng chạy scheduler, flush reconciler và webhook outbox worker; API role không chạy vòng nền để tránh mỗi replica đều xử lý cùng một job.

`/health` và `/v0/health` trả trạng thái phục vụ health check; `degraded` dành cho cảnh báo dịch vụ nhưng API còn hoạt động, `overloaded` phản ánh queue vượt backpressure threshold, còn lỗi không truy vấn được dependency được thể hiện riêng. Endpoint metrics đọc Redis queue length bằng `ZCARD`, đồng bộ bộ đếm DB fallback Redis vào Prometheus và ghi Event Loop metrics tại thời điểm scrape. Cảnh báo hiện tại có summary rejection ratio; threshold alert mặc định là 35%.

### 4.3. Ứng dụng di động và thư viện dùng chung

#### 4.3.1. Mobile Client

Ứng dụng dùng Expo Router (SDK 54), tổ chức màn hình theo route/tabs. Luồng home lấy phiên/lịch phù hợp, hiển thị trạng thái phiên và cho phép thực hiện check-in. Màn hình dev hỗ trợ quan sát GPS thô, accuracy và device ID trong môi trường phát triển.

- Route `(tabs)/home.tsx` gọi dịch vụ `services/attendance.ts` để lấy phiên/check-in; `dev.tsx` hiển thị thông tin GPS/device dùng cho phát triển.
- `location.ts` yêu cầu vị trí độ chính xác cao, đọc cờ mock từ native API và có fallback accuracy lớn (ví dụ `9999 m`) khi không lấy được giá trị đáng tin cậy.
- `device-id.ts` tạo/lưu Device ID bằng `SecureStore` (KeyStore/Keychain); `integrity.ts` thu thập dữ liệu attestation theo khả năng platform.
- Expo Go/demo không tương đương bản native có chứng thực phần cứng.
- Giao diện phân biệt các trạng thái chưa mở, có thể điểm danh, đang gửi và đã điểm danh; cần xử lý riêng lỗi quá tải và dữ liệu cần review.

| Nhóm màn hình/route  | Nội dung                                                             |
| -------------------- | -------------------------------------------------------------------- |
| `(tabs)/home.tsx`    | Phiên hôm nay, trạng thái mở/đóng và hành động check-in              |
| Schedule             | Lịch lớp/phiên được phân bổ                                          |
| History              | Lịch sử điểm danh, filter trạng thái/học kỳ và điều hướng chi tiết   |
| Profile              | Thông tin người dùng, trạng thái đăng nhập và logout                 |
| Login/session detail | Xác thực và xem chi tiết phiên                                       |
| Attendance location  | Xin quyền, đọc GPS và trình bày lỗi accuracy/permission              |
| Notifications        | Thông báo phiên/kết quả                                              |
| Dev screen           | GPS thô, accuracy, device ID; chỉ bật cho build dev theo cờ cấu hình |

Location service yêu cầu `Accuracy.High`. Nếu native provider không trả accuracy hợp lệ, fallback được cố ý đặt rất lớn (ví dụ `9999m`) để backend không đánh giá một mẫu không đáng tin là vị trí chính xác. `mocked` được chuyển cùng payload; backend vẫn kiểm tra lại timestamp/accuracy/mock thay vì tin UI. Android flow lấy nonce trước rồi xin Play Integrity token gắn request hash/nonce. iOS sử dụng native App Attest key/assertion khi build có entitlement/module phù hợp. Permission bị từ chối, GPS timeout hoặc provider error cần hiển thị cho người dùng và không tạo kết quả check-in thành công giả.

#### 4.3.2. Shared package và HTTP client

`@gps-attendance/shared` định nghĩa `ApiResponse<T>` dạng discriminated union, error code dạng namespaced `SCREAMING_SNAKE_CASE`, DTO vị trí/check-in, thông tin thiết bị và contract dùng chung giữa client/server.

`FetchHttpClient` cung cấp Bearer token, timeout 30 giây, `ApiError`, conditional GET/ETag và xử lý 401. Với `503 ATTENDANCE_SYSTEM_OVERLOADED`, client tôn trọng `Retry-After` và retry tối đa một lần; các lỗi khác không bị biến thành thành công giả.

Các contract dùng chung gồm `Location` (lat/lon/accuracy/timestamp/mock), `Device` (device ID/platform/model), `DeviceIntegrity`, `CheckInRequest`, kết quả `VALID/REVIEW/REJECTED`, session/record response, Auth tokens, Integration API và error codes theo namespace. `getConditional()` gửi `If-None-Match`; khi nhận 304 trả metadata `notModified` để UI giữ dữ liệu hiện có. Với lỗi response có `success:false`, client phát `ApiError(code,message,status,retryAfterMs)`; 401 kích hoạt callback logout/refresh theo auth layer.

### 4.4. Admin Dashboard

Dashboard dùng React 19 + Vite, phục vụ các nghiệp vụ quản trị và giảng viên:

- `LocationRegistryPage.tsx` quản lý Campus/Building/Room, hiệu chuẩn vị trí, bán kính, trạng thái active/verified.
- Quản lý Course, AcademicTerm, CourseSection, timetable và roster.
- `CreateSessionModal.tsx` lấy dữ liệu lớp học phần/lịch/Building để tạo session và giảm nhập sai tọa độ.
- `AttendanceRecordsTable.tsx` theo dõi attendance, khoảng cách/accuracy, thiết bị và các attempt review.
- Duyệt/từ chối review hoặc điều chỉnh attendance status theo quyền; thao tác điều chỉnh được ghi audit.
- Xem analytics, export và lịch sử sự kiện theo các API hiện có.

Dashboard không phải Next.js app. Các tính năng chỉ có trong mẫu thiết kế không được coi là đã hoàn thiện nếu chưa có route/API tương ứng trong mã nguồn.

##### Quy trình sử dụng dashboard

1. Admin tạo Course/AcademicTerm/CourseSection, gán organizer, Room và timetable; import roster và kiểm tra capacity/enrollment.
2. Admin hiệu chuẩn Location Registry. Building có tọa độ decimal, geofence radius, accuracy threshold và lecturer validation radius; chỉ dùng vị trí registry khi `verified=true` và đang active.
3. Organizer chọn section/slot trong wizard tạo session. Modal lấy tọa độ/tòa nhà từ registry, cho phép hiệu chỉnh tâm/radius trên bản đồ; location source được lưu `BUILDING_REGISTRY` hoặc `MANUAL`.
4. Khi session mở, detail page tải roster/snapshot; cập nhật polling dùng ETag/version để trả 304 nếu không đổi, tránh serialize lại roster.
5. Organizer đọc lý do REVIEW, chọn approve/reject kèm note/reason; nếu sửa attendance status thủ công phải nhập reason và thay đổi tạo AuditLog.
6. Kết thúc session, organizer đóng phiên; finalizer chờ review window, chốt dữ liệu rồi dashboard đọc báo cáo/export.

Dashboard có bảng attendance với status, thời gian check-in, khoảng cách, GPS accuracy, device, reason/review note; page registry, units/tags, courses/sections, devices, notifications/messages, sessions, users, analytics và login. Export Excel `.xlsx` có sheet tổng hợp phiên (`Tong_Hop_Phien`) và danh sách chi tiết (`Danh_Sach_Diem_Danh`); file không thay thế dữ liệu audit phía server.

### 4.5. Hạ tầng, giám sát, CI/CD và vận hành

#### 4.5.1. Prometheus và Grafana

[`infra/monitoring/prometheus.yml`](./infra/monitoring/prometheus.yml) là cấu hình scrape mẫu cho `/health/metrics`; dashboard mẫu ở [`infra/monitoring/grafana-dashboard.json`](./infra/monitoring/grafana-dashboard.json).

Metrics chính:

| Metric                                                           | Kiểu/labels                                 | Ý nghĩa                                                                   |
| ---------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------- |
| `attendance_attempt_queue_backlog`                               | Gauge                                       | Độ dài Redis sorted-set `attendance:attempts:queue` tại thời điểm scrape  |
| `attendance_batch_flush_duration_seconds`                        | Histogram, giây                             | Thời gian worker ghi batch xuống PostgreSQL; buckets từ 10 ms đến 10 giây |
| `attendance_checkin_db_reads_total`                              | Counter                                     | Số fallback reads do check-in thực hiện; đồng bộ từ Redis                 |
| `attendance_http_request_duration_seconds`                       | Histogram, `method`, `route`, `status_code` | Handler latency theo route/method/status                                  |
| `attendance_checkin_outcomes_total`                              | Counter, `status`                           | Kết quả `VALID`, `REVIEW`, `REJECTED`                                     |
| `attendance_checkin_failure_ratio`                               | Gauge                                       | Tỷ lệ REJECTED trên tổng check-in đã quan sát bởi process                 |
| `gps_attendance_event_loop_delay_p95_seconds` / `...p99_seconds` | Gauge                                       | Event Loop delay theo cửa sổ từ lần scrape trước                          |
| `gps_attendance_event_loop_utilization`                          | Gauge 0..1                                  | Event Loop utilization theo cửa sổ từ lần scrape trước                    |
| `gps_attendance_*`                                               | Default Node metrics                        | Các process/runtime metrics do `prom-client` thu thập                     |

Dashboard mẫu có panel backlog, HTTP/check-in latency, Event Loop delay/utilization, outcome và batch flush. Metric DB reads được xuất nhưng chưa có panel riêng trong dashboard mẫu. Khi chạy nhiều API replica, cấu hình scrape cần thu thập từng replica để tránh chỉ quan sát một instance.

Prometheus sample scrape mỗi 15 giây với `metrics_path: /health/metrics`, target mẫu `backend-api:3000`; thay target/network theo môi trường. Vì Event Loop gauge là interval kể từ scrape gần nhất và outcome counter/failure ratio là process-local, không nên gộp tùy tiện các replica mà không dùng phép PromQL phù hợp. Dashboard JSON cần chọn datasource Prometheus khi import. Metrics endpoint đọc Redis `ZCARD` và DB read counter khi scrape; giám sát phải tính đến chi phí này, đồng thời scrape có lỗi dependency sẽ trả lỗi thay vì hiển thị giá trị giả.

#### 4.5.2. Redis HA và PostgreSQL Backup/Restore

- `docker-compose.ha.yml` tạo một Redis master, hai replica và ba Sentinel; quorum mẫu là 2, `down-after-milliseconds=5000`, `failover-timeout=60000`, các node lưu data trên volume riêng. Master/replica bật AOF `appendfsync everysec` và `noeviction`. Đây là lab topology, không bật authentication/TLS sẵn và chưa phải production-ready.
- Backend dùng Sentinel khi `REDIS_SENTINELS` chứa danh sách `host:port` và `REDIS_MASTER_NAME` có giá trị; `REDIS_SENTINEL_PASSWORD` dành cho xác thực với Sentinel. Khi không khai báo Sentinel, `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` giữ đường kết nối standalone tương thích. Cấu hình Sentinel cần dùng DNS/port có thể truy cập từ cả API và Worker.
- `scripts/backup-postgres.sh` dùng `pg_dump --format=custom` (`-Fc`) vào file tạm trong `BACKUP_DIR`, xác minh archive bằng `pg_restore --list` rồi mới đổi tên hoàn chỉnh; file được tạo với `umask 077`. Sau khi backup hợp lệ, chỉ các file `gps-attendance-*.dump` trong thư mục đích cũ hơn 14 ngày mới được dọn.
- `scripts/restore-postgres.sh` xác minh archive và database đích, từ chối các system database, rồi yêu cầu nhập chính xác tên database hoặc `RESTORE_CONFIRM` tương ứng. Restore chạy `pg_restore --clean --if-exists --exit-on-error --no-owner --no-acl`; thao tác này thay thế object/data trùng tên và không thể đảo ngược nếu không có backup trước đó.
- `.github/workflows/db-backup-verify.yml` chạy thứ Hai 03:17 UTC hoặc `workflow_dispatch`, seed một bảng probe, tạo custom archive, restore vào database tạm và đọc lại marker. CI dùng PostgreSQL service, không kết nối hoặc backup staging/production.

Trước khi khôi phục phải xác minh host/database, quyền, dung lượng, retention và có kế hoạch rollback. Không chạy restore vào production nếu chưa có phê duyệt và backup phù hợp.

#### 4.5.3. CI/CD

`.github/workflows/ci.yml` chạy trên pull request và push vào `main`, hủy run cũ cùng branch/ref. Backend unit/typecheck, backend E2E, dashboard tests/typecheck, mobile typecheck và Docker image matrix là các job độc lập để chạy song song. Backend jobs provision PostgreSQL 16, chạy `prisma db push`, build shared package và thực hiện test/typecheck. Dashboard job dùng `pnpm --filter @gps-attendance/admin-dashboard test`, rồi `tsc --noEmit`; mobile job build shared trước `tsc --noEmit`. Docker job build production image của `server/attendance/Dockerfile` và `client/admin-dashboard/Dockerfile` nhưng không push registry. CI dùng Node 22.13.0, pnpm 11.12.0 và `pnpm install --frozen-lockfile`.

Các test/build CI chứng minh tính đúng đắn của revision trong môi trường CI; không chứng minh chất lượng kết nối Redis Sentinel production, thiết bị thật, tải mạng LAN/VPC hay cấu hình secrets của môi trường vận hành.

#### 4.5.4. Chạy và kiểm thử môi trường phát triển

##### Biến môi trường và runtime

| Biến                                                                                      | Phạm vi         | Ý nghĩa                                                               |
| ----------------------------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------- |
| `DATABASE_URL`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`                       | Backend/Compose | Kết nối PostgreSQL và thông tin khởi tạo container                    |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`                                              | Backend         | Redis standalone                                                      |
| `REDIS_SENTINELS`, `REDIS_MASTER_NAME`, `REDIS_SENTINEL_PASSWORD`                         | Backend         | Sentinel endpoints, logical master và xác thực Sentinel               |
| `JWT_SECRET`, `ATTENDANCE_QR_SECRET`                                                      | Backend         | Ký access token và dynamic QR; cung cấp qua secret manager            |
| `ATTENDANCE_POLICY_PATH` / `ATTENDANCE_POLICY_FILE`                                       | Backend/Compose | Policy JSONC trong container và file host được mount read-only        |
| `WORKER_SHARDS`, `APP_ROLE`                                                               | Backend         | Shard count và role `api`/`worker`; thống nhất shard giữa các process |
| `ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD`                                                    | Backend         | Mặc định 2.000 queued attempts trước overload                         |
| `DB_POOL_MAX`, `HTTP_BACKLOG`, `UV_THREADPOOL_SIZE`                                       | Backend         | Pool DB, listen backlog, libuv thread pool; điều chỉnh sau đo tải     |
| `GOOGLE_APPLICATION_CREDENTIALS_JSON`, `GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME`               | Backend         | Cấu hình Google Play Integrity                                        |
| `APPLE_APP_ATTEST_APP_ID`, `APPLE_APP_ATTEST_ROOT_CA_PEM`, `APPLE_APP_ATTEST_ENVIRONMENT` | Backend         | Cấu hình Apple App Attest                                             |

Standalone compose chạy PostgreSQL 16 và Redis 7.4 với volume bền vững; Redis bật AOF, RDB snapshot và `noeviction`. `migrate` đợi PostgreSQL healthy rồi chạy `prisma migrate deploy`; API và worker đợi migration xong. API có healthcheck, Nginx public endpoint cổng 3000, dashboard cổng 8080. Secrets bắt buộc như `POSTGRES_PASSWORD`, `JWT_SECRET`, `ATTENDANCE_QR_SECRET` cần được khai báo trong `.env` local/secret manager; không đưa file `.env` thật vào repository. `ATTENDANCE_POLICY_PATH` trỏ đường dẫn bên trong container, còn `ATTENDANCE_POLICY_FILE` trỏ file host được mount.

Các lệnh từ root monorepo:

```bash
pnpm install
pnpm build:shared
pnpm build:attendance
pnpm build:admin
pnpm --filter @gps-attendance/attendance test
pnpm --filter @gps-attendance/attendance test:e2e
pnpm --filter @gps-attendance/admin-dashboard test
pnpm --filter @gps-attendance/admin-dashboard exec tsc --noEmit
pnpm --filter @gps-attendance/mobile-client exec tsc --noEmit
pnpm --filter @gps-attendance/attendance verify:attestation-env
docker compose up --build -d
docker compose ps
```

Backend cần PostgreSQL/Redis và biến môi trường phù hợp; chỉ chạy migration/seed trên database development hoặc staging đã xác minh. Không trỏ test hoặc seed mặc định vào production. Cấu hình policy mẫu và biến môi trường được mô tả trong [`server/attendance/README.md`](./server/attendance/README.md) và [`.env.example`](./.env.example).

Đo benchmark Linux-native theo [`server/attendance/perf/README.md`](./server/attendance/perf/README.md) và [`docker-compose.perf.linux.yml`](./docker-compose.perf.linux.yml). Load generator nên chạy trên máy riêng và truyền `TARGET_BASE_URL` qua mạng LAN/VPC; không dùng Docker Desktop local để kết luận năng lực production.

---

## CHƯƠNG 5. KIỂM THỬ, ĐÁNH GIÁ HIỆU NĂNG VÀ HƯỚNG PHÁT TRIỂN

### 5.1. Kiểm thử chức năng và kiểm thử tự động

#### 5.1.1. Backend unit test và E2E

Kết quả backend được ghi nhận là **64 test suites passed, 1 suite skipped; 267 tests passed, 3 skipped**, dùng Jest `--runInBand`. Unit tests bao phủ auth/refresh rotation, DTO và error mapping, role/ownership guards, geofence/timestamp/confidence score, policy loader, Redis queue/cache/Lua behavior, Sentinel options, backpressure, metrics, worker sharding/idempotency, review/finalization, integration webhook và audit.

Backend E2E có kết quả lần xác nhận trước **20/20 passed**; kiểm tra API lifecycle/luồng tích hợp với database test. E2E đó không chạy lại trong lượt cập nhật tài liệu này, vì vậy phải xác nhận lại trên CI/revision sẽ release. Test skipped cần được xem xét theo ngữ cảnh, không gộp thành thành công nếu skip có nghĩa test chưa được thực thi.

#### 5.1.2. Dashboard, mobile và cổng kiểm soát CI

| Phạm vi                     |                     Kết quả ghi nhận | Cách kiểm tra                                                     |
| --------------------------- | -----------------------------------: | ----------------------------------------------------------------- |
| Admin Dashboard             |      47 suites; 128/128 tests passed | `pnpm --filter @gps-attendance/admin-dashboard test`              |
| Dashboard typecheck         |                           Thành công | `pnpm --filter @gps-attendance/admin-dashboard exec tsc --noEmit` |
| Mobile                      | TypeScript `tsc --noEmit` thành công | `pnpm --filter @gps-attendance/mobile-client exec tsc --noEmit`   |
| Docker production packaging |           CI build image, không push | Backend và admin dashboard Dockerfiles                            |

CI thực thi các nhóm trên ở job riêng, cùng backend unit/typecheck và E2E; test dashboard phụ thuộc shared package build qua package script. Các con số trên là snapshot kết quả đã ghi nhận, không khẳng định số test hiện tại sau mọi thay đổi repository.

#### 5.1.3. Kiểm thử chức năng thủ công

Kiểm thử thủ công nhằm xác nhận hành vi nghiệp vụ và quyết định hiển thị ngoài kết quả unit/E2E.

| TC    | Tình huống                  | Bước thực hiện                                                                                   | Kết quả mong đợi                                                             | Kết quả thực tế                                  | Trạng thái                            |
| ----- | --------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------- |
| TC-01 | Check-in hợp lệ             | Đăng nhập participant, mở phiên, gửi GPS INSIDE, accuracy hợp lệ, mock=false, attestation hợp lệ | HTTP 200/VALID, attendance present, attempt APPROVED, không duplicate        | Có luồng và kết quả chức năng trong fixture      | Cần ghi nhận theo từng thiết bị/build |
| TC-02 | Bật Fake GPS                | Bật app giả lập/mock location hoặc native API báo mocked=true                                    | REJECTED, reason `MOCK_LOCATION`, không tạo present                          | Được mã reason và hard reject trong validation   | Xác nhận trên Android/iOS thật        |
| TC-03 | Ngoài bán kính              | Gửi tọa độ sao cho `d-a > r`                                                                     | REJECTED, reason `OUT_OF_RANGE`, không bù điểm bằng integrity                | Được kịch bản mixed kiểm tra                     | Đạt fixture local                     |
| TC-04 | Hai người dùng chung device | Hai participant gửi check-in cùng `deviceId` trong một phiên                                     | Người đầu đủ điều kiện được ghi; người sau/claim trùng bị `DUPLICATE_DEVICE` | Lua/device claim và unit test kiểm tra race      | Cần nghiệm thu thiết bị thật          |
| TC-05 | Hàng đợi quá tải            | Đặt queue backlog vượt ngưỡng test; gửi check-in                                                 | HTTP 503, code `ATTENDANCE_SYSTEM_OVERLOADED`, header `Retry-After: 5`       | Guard/backpressure có unit test và fixture       | Đạt implementation test               |
| TC-06 | GPS timestamp cũ            | Gửi timestamp quá 120 giây hoặc lệch tương lai 30 giây                                           | `INVALID_LOCATION_TIMESTAMP`, không ghi present                              | Có check trong timestamp check                   | Cần xác nhận test thời gian máy       |
| TC-07 | Khu vực UNCERTAIN           | GPS nằm ở biên và/hoặc near lecturer                                                             | REVIEW hoặc REJECTED theo policy/anchor                                      | Mixed/Dual-Anchor có branch                      | Cần test thực địa                     |
| TC-08 | Duyệt REVIEW                | Organizer chọn APPROVED/REJECTED, nhập note/lý do                                                | Attempt update, history/audit tăng, attendance đúng trạng thái               | Endpoint review và unit test                     | Cần test E2E/ui                       |
| TC-09 | Check-in trùng              | Gửi hai request cùng user/session                                                                | Chỉ một attendance record, attempt retry không duplicate                     | Unique `(sessionId,userId)` và queue idempotency | Đạt fixture/k6 race                   |
| TC-10 | Đóng và chốt phiên          | Đóng phiên sau review window                                                                     | Buffer flush đủ record, queue rỗng, duplicate=0, webhook/outbox phù hợp      | verify-load/flush worker kiểm tra                | Đạt fixture local                     |

Kết quả thực tế trong bảng được phân biệt từ tính năng hiện có và kiểm chứng thật. Các dòng attestation/GPS cần được đánh lại trên thiết bị Android/iOS staging trước khi ký nghiệm thu production.

### 5.2. Benchmark k6 và phân tích năng lực hệ thống

#### 5.2.1. Môi trường đo

Các số liệu hiện có được lấy từ môi trường local Docker Desktop, gồm backend API replicas, worker, PostgreSQL, Redis và k6. Một số lượt chạy dùng load generator chung máy với các container nên có thể bị ảnh hưởng bởi tranh chấp CPU/WSL2. Đây **không phải** benchmark Linux native đã nghiệm thu và không nên dùng làm cam kết SLA.

`VU` là virtual user, không đồng nghĩa `request/second`; tốc độ request còn phụ thuộc thời gian chờ và kịch bản.

Quy trình Linux-native tách load generator khỏi server: trên đích chạy PostgreSQL, Redis, API replicas, worker và Nginx; cổng benchmark nhận `TARGET_BASE_URL` từ máy phát tải LAN/VPC. Dùng `.perf-data/load-data.json` làm fixture có access token tạm, truyền qua kênh an toàn rồi xóa sau test. Mỗi run cần lưu k6 summary, metrics scrape từng API replica, `docker stats`, `docker compose ps`, cấu hình CPU/RAM và `checkInDatabaseReads`. Kịch bản có `prepare`, `load` và `verify`; `before-flush` kiểm tra queue/Redis stage, `after-flush` đợi review window và đối chiếu PostgreSQL, outbox, số dòng và duplicates.

#### 5.2.2. Kết quả các mức tải đã ghi nhận

| Kịch bản           | Kết quả chính                                                                                           | Đánh giá                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 150 req/s, 30 giây | HTTP p95 khoảng 11,28 ms; không ghi nhận lỗi/dropped trong lượt được báo cáo                            | Điểm bắt đầu thận trọng cho pilot local                                          |
| 175 req/s, 60 giây | 10.501 check-in; HTTP p95 khoảng 24,85 ms; không lỗi/dropped; backlog tối đa khoảng 130 rồi về 0        | Lượt dài hơn cho thấy xử lý queue ổn trong điều kiện test này                    |
| 200 req/s, 30 giây | Một lượt 6.001 iteration, p95 206,99 ms, 38 lỗi (0,63%); một lượt lặp khác p95 13,43 ms, 0 lỗi          | Biến động lớn giữa các lượt ngắn                                                 |
| 200 req/s, 60 giây | 12.001 request; p95 khoảng 177,46 ms; không lỗi/dropped trong lượt đó; queue về 0                       | Một lượt đạt nhưng các lượt 200 req/s ngắn khác biến động, không đủ kết luận SLA |
| 250 req/s          | Thực tế khoảng 233,50 req/s; p95 khoảng 1,67 giây; lỗi khoảng 15,75%; 492 dropped; backlog có lúc 2.199 | Vượt vùng vận hành ổn định trong lượt này; Backpressure/queue pressure xuất hiện |

```mermaid
xychart-beta
    title "Độ trễ HTTP p95 theo các mức tải local"
    x-axis [150 req/s, 175 req/s, 200 req/s 60s, 250 req/s]
    y-axis "p95 (ms)" 0 --> 1700
    line [11.28, 24.85, 177.46, 1670]
    bar [4503, 10501, 12001, 7008]
```

Biểu đồ dùng hai tỷ lệ đơn vị khác nhau; bar thể hiện số check-in/iteration ghi nhận, còn line thể hiện p95 HTTP. Tại 250 req/s, throughput thực tế khoảng 233,50 req/s và có dropped iterations/lỗi; backpressure bảo vệ hệ thống thay vì cho phép tiếp nhận unlimited burst.

Các lượt burst 1.000 VU cũng cho thấy ảnh hưởng lớn của môi trường và cách đo:

| Lượt đo                     | Server `p95` | HTTP phía k6 `p95` | Lỗi | Diễn giải                                                                          |
| --------------------------- | -----------: | -----------------: | --: | ---------------------------------------------------------------------------------- |
| Local burst, Docker Desktop |    117,18 ms |             1,64 s |  0% | Internal request dưới 250 ms nhưng client latency cao                              |
| Fastify + Redis Pipeline    |     98,21 ms |             1,97 s |  0% | Internal p95 giảm 16,2% so baseline Fastify/Express ghi nhận; HTTP latency vẫn cao |
| Phase 1, burst 1.000 VU     |    401,92 ms |             4,60 s |  0% | Không đạt mục tiêu latency, k6 thất bại ngưỡng p95                                 |

Một kịch bản mixed-outcome riêng gửi 1.300 request với 0% lỗi HTTP; check-in p95 khoảng 2,09 giây và duyệt review p95 35,4 ms. Tỷ lệ lỗi bằng 0 trong một lượt không đồng nghĩa đạt SLA latency. `VU` không đồng nghĩa với `req/s`.

##### Burst 1.200 VU, phục hồi Redis và polling

Kịch bản local gần đây nhất mô tả 20 phiên × 60 sinh viên cùng 20 trình duyệt giảng viên giả lập polling. Kịch bản sử dụng Docker Desktop, không phải Linux native hoặc production benchmark.

| Chỉ số                    |                                         Kết quả ghi nhận | Diễn giải                                               |
| ------------------------- | -------------------------------------------------------: | ------------------------------------------------------- |
| Check-in                  |                                            1.200 / 1.200 | Không có HTTP error; fixture được chấp nhận đủ số lượng |
| Lecturer polling          |                                       240 / 240 requests | 20 poller × 12 lượt trong 60 giây; snapshot hợp lệ      |
| API handler p95           |                                                   230 ms | Được đo tại interceptor; không đại diện cho end-to-end  |
| API request p95           |                                                   261 ms | Vượt checkpoint 250 ms                                  |
| Check-in end-to-end p95   |                                                4,01 giây | Chưa đạt checkpoint 250 ms hoặc mục tiêu 50 ms          |
| Nginx upstream header p95 |                                               4,006 giây | Chênh lệch lớn so với timing handler/request            |
| Before-flush              |      1.200 present trong Redis; PostgreSQL 0; queue rỗng | Phù hợp hot buffer/write-behind                         |
| After-flush               | 1.200 PostgreSQL records; buffer/queue rỗng; 0 duplicate | Đạt tính toàn vẹn cho fixture đã chạy                   |

Lượt đơn phiên 1.000 sinh viên ghi nhận 1.000/1.000 check-in và sau flush có 1.000 attendance record, buffer rỗng, 1.000 persisted attempts, 2.000 history events, 2.000 audit logs và 1.000 integrity checks. Lượt có 10 lecturer poller ghi nhận 1.000/1.000 check-in, 120/120 poll và 0% lỗi HTTP; check-in p95 2,99 giây, còn polling p95 67,27 ms.

Trong thử khôi phục, một API replica bị dừng và Redis được restart trên volume hiện có; Redis phục hồi đủ buffer 1.000 record trong phạm vi fixture và sau khi phiên đóng `postgres=1000`, `buffer=0`, không có pending/queued attempts hay record trùng. Đây là chứng minh restart container với AOF local, không phải mô phỏng mất điện host hay bảo đảm zero-loss production.

##### Phân tích Mixed outcome và review

Trong kịch bản mixed 1.000 sinh viên:

- 750 sinh viên trong vùng hợp lệ.
- 150 sinh viên ở vùng biên; 100 sinh viên ở vị trí ngoài/mock, trong đó mock và out-of-range được kiểm tra hard reject.
- Nhóm bị từ chối/review gửi 4 lần; 50/150 attempt review được giảng viên duyệt.
- Kết quả 1.300 request check-in, 50 lần review và 1.351 assertion k6 đều thành công; 0% HTTP error.
- Check-in p95 là 2,09 giây; duyệt review p95 là 35,4 ms.
- Sau flush mong đợi: `800 present`, `200 absent`, `0 duplicate`, buffer/pending/queue rỗng.
- Trong dữ liệu attempt: `800 APPROVED`, `100 REVIEW chưa xử lý`, `400 REJECTED` do retry của 100 sinh viên bị từ chối.

`AttendanceRecord` không lưu trạng thái `REVIEW`; trạng thái review thuộc `AttendanceAttempt` và được truy nguyên qua history/audit. Tỷ lệ kết quả mixed có thể phản ánh fixture, không phải tỷ lệ gian lận dự kiến trong thực tế.

##### Kịch bản mở rộng đã có trong bộ công cụ

| Kịch bản                         | Fixture                                                | Đo/kiểm chứng                                                                  | Trạng thái bằng chứng                                                                              |
| -------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Burst chuẩn                      | 1.000 hoặc 1.200 VU; tùy chọn nhiều session            | Một check-in/VU, HTTP và server latency, queue, DB fallback, attempt integrity | Có lượt benchmark thực tế; kết quả không đồng nhất, xem bảng trên                                  |
| Multi-session + lecturer polling | 1.200 user trên 20 session, 60 user/session; 20 poller | Check-in song song và live snapshot 5 giây/60 giây                             | Có script/quy trình; không dùng như một kết quả đo đã nghiệm thu nếu chưa lưu output run tương ứng |
| Mixed outcome                    | 75% inside, 15% boundary, 5% outside, 5% mock          | Review, hard reject, attempt limit, status/attempt/history/audit và flush      | Có một lượt cục bộ 1.300 request; các expected counts là kiểm chứng fixture, không phải công suất  |
| Race                             | Hai user chung device; hai request đồng thời cùng user | Unique device claim, idempotency, duplicate record và race condition           | Kịch bản kiểm thử riêng trong perf tooling                                                         |
| Rate/read/roster                 | Arrival rate cố định; organizer reads; roster snapshot | RPS ổn định, queue recovery, ETag/304 và roster completeness                   | Có k6 scripts chuyên biệt; cần chạy lại cho từng môi trường                                        |

Đối với burst 1.000 VU, kết quả k6 HTTP p95 cao hơn đáng kể `server_request_ms` p95: ví dụ 1,64–4,60 giây phía k6 so với 98–402 ms phía server. Các timing header thử nghiệm tách pre-handler, handler, request, proxy và client network; do vậy không được dùng riêng `server_request_ms` để tuyên bố người dùng cuối đạt SLA.

#### 5.2.3. Đối soát dữ liệu và ngưỡng vận hành pilot

Trong lượt 200 req/s kéo dài 60 giây đã đối soát:

- `12.001` attempts.
- `24.002` history events.
- `24.002` audit logs.
- `12.001` integrity checks.
- Queue sau khi xử lý trở về 0.
- `checkInDatabaseReads` ghi nhận 0 fallback read trong workload test đó.

Đây là kết quả của một workload/test cụ thể, không chứng minh mọi dạng lỗi tiến trình/mạng/Redis đều không thể mất dữ liệu. `checkInDatabaseReads` là metric được instrument, không phải thống kê mọi SQL query.

Tài liệu perf hiện khuyến nghị bắt đầu pilot ở **không quá 150 req/s** cho đến khi đo lặp trên Linux native với load generator độc lập. Nếu giả định đều và mỗi request là một sinh viên check-in, 150 req/s tương đương phép quy đổi số học 9.000 check-in/phút; đây không phải cam kết số sinh viên có thể phục vụ đồng thời. Mục tiêu `p95 < 250 ms` cần được đánh giá theo từng endpoint, từng tải và từng môi trường.

##### Trạng thái các deliverable nghiệm thu

| Deliverable                | Bằng chứng hiện có                                                                               | Trạng thái                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Toàn vẹn sau flush         | 20 × 60, 1 × 1.000 và mixed fixtures xác nhận đủ record, buffer/queue rỗng, không duplicate      | Đạt cho fixture local đã chạy                                        |
| Latency/throughput         | Một số lượt 150/175 req/s đạt tốt; burst 1.000/1.200 VU và mixed chưa đạt p95 250 ms/50 ms       | Chưa đạt SLA                                                         |
| Multi-session/live polling | 20 × 60 và 1 × 1.000 cùng poller đã chạy; trình duyệt tải 1.000 roster và poll khoảng 5 giây/lần | Chức năng hoạt động; chưa có telemetry DB read tích hợp              |
| Production configuration   | Có Redis persistence, pool config, rate limit, Compose secrets và staging checklist              | Chưa production-ready; cần Linux native và attestation thiết bị thật |
| Operations runbook         | Có benchmark guide, pilot runbook, backup/restore, health/metrics và incident guidance           | Đã có runbook ban đầu; sizing production chưa được nghiệm thu        |

### 5.3. Pilot Runbook và nghiệm thu thiết bị thật

Runbook vận hành chi tiết nằm trong [`docs/PILOT_RUNBOOK.md`](./docs/PILOT_RUNBOOK.md). Checklist ngắn trước pilot:

1. Kiểm tra `ATTENDANCE_POLICY_PATH`, schema policy, rate limit và ngưỡng backpressure; thay đổi policy cần restart API/worker phù hợp.
2. Đồng bộ `WORKER_SHARDS` giữa các tiến trình và xác nhận shard/lock hoạt động.
3. Xác nhận PostgreSQL, Redis (standalone/Sentinel), backup gần nhất và dashboard Prometheus/Grafana.
4. Xác nhận credentials staging Play Integrity/App Attest, package/bundle ID và test trên thiết bị thật.
5. Thực hiện check-in thử ở ngoài/trong geofence, vị trí accuracy kém, thiết bị không đủ integrity và luồng QR dự phòng.
6. Khi backlog tăng hoặc 503 xuất hiện, kiểm tra queue, flush duration, worker logs, Redis và DB trước khi tăng tải; không tắt Backpressure để che lỗi.
7. Mọi chỉnh sửa attendance thủ công phải có quyền phù hợp và AuditLog.
8. Diễn tập Redis failover và restore dữ liệu trên môi trường staging trước khi phụ thuộc vào quy trình trong sự cố thật.

Mã QR động có thể là phương án dự phòng tại giảng đường nếu được hỗ trợ/cấu hình cho phiên; không nên hiểu là bỏ toàn bộ xác thực và audit. Cuối học kỳ cần backup, restore kiểm chứng, đối soát attendance với roster và giữ lại audit theo chính sách lưu trữ.

### 5.4. Kết luận và hướng phát triển tiếp theo

#### Nợ kỹ thuật còn tồn đọng

| Hạng mục                  | Hiện trạng                                                                         | Hướng xử lý trước khi production                                                            |
| ------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| End-to-end latency        | Burst 1.000/1.200 VU vượt checkpoint p95 250 ms                                    | Tách kết quả từng tầng, profile CPU/Event Loop/Redis/Nginx/PostgreSQL trên Linux native     |
| Hardware attestation thật | Android/iOS có implementation và staging checklist; chưa có chứng cứ thiết bị thật | Nghiệm thu Google/Apple credentials, nonce, replay counter, root/emulator và device verdict |
| Redis Sentinel HA         | Có compose minh họa và RedisModule hỗ trợ Sentinel; chưa failover production       | Diễn tập split/network partition, bầu master, reconnect và recovery queue                   |
| Policy runtime            | Policy JSONC và file mẫu có; một số trường chưa nối đầy đủ                         | Kết thúc schema/validation/runtime binding hoặc tách rõ trường chỉ theo dõi tương lai       |
| Dashboard realtime        | Live session dùng smart polling khoảng 5 giây; không có WebSocket/SSE hoàn chỉnh   | Chọn polling hoặc realtime transport theo SLA; đo tải khi trạng thái thay đổi đồng loạt     |
| Sizing production         | Chưa có số user/phiên thực tế, CPU/RAM/IOPS production và network topology         | Thu thập dữ liệu vận hành, chạy máy phát tải riêng và lập sizing theo percentile            |
| API/Admin còn placeholder | Một số trang `/users`, `/statistics` chưa hoàn chỉnh                               | Đóng UI hoặc loại khỏi phạm vi chức năng được tuyên bố                                      |

Monorepo hiện có các thành phần cốt lõi cho một hệ thống điểm danh đa nền tảng: API NestJS, client Expo, dashboard React/Vite, shared contracts, PostgreSQL/Prisma, Redis queue, policy JSONC, backpressure, Event Loop/Prometheus metrics, worker shard, cấu hình Sentinel, CI và backup/restore workflow.

Các hạng mục cần hoàn thiện trước khi tuyên bố sẵn sàng triển khai toàn trường:

1. Chạy benchmark lặp trên Linux native với k6 ở host riêng; profile Event Loop, CPU, Redis và PostgreSQL; xác nhận p95 theo từng mức tải.
2. Triển khai/diễn tập Sentinel failover, kiểm tra persistence, network partition, phục hồi và bảo mật secret/TLS.
3. Nghiệm thu Play Integrity và Apple App Attest với token/assertion thiết bị thật trên staging; lưu bằng chứng và kiểm tra verifier end-to-end.
4. Nối đầy đủ các policy fields còn chưa tác động runtime hoặc tài liệu hóa rõ trường nào chỉ dành cho tương lai.
5. Chạy lại toàn bộ E2E/backup-restore trước release và thực hiện diễn tập khôi phục có người chịu trách nhiệm.
6. Pilot 1–2 khoa/lớp học phần, theo dõi backlog, tỷ lệ VALID/REVIEW/REJECTED, khiếu nại, lỗi thiết bị và chất lượng GPS trước khi mở rộng.
7. Chỉ xem xét nhận diện khuôn mặt hoặc yếu tố sinh trắc học sau khi đánh giá pháp lý, quyền riêng tư, bảo mật dữ liệu và sự đồng thuận.

### 5.5. Tài liệu tham chiếu trong repository

- [Kiến trúc hệ thống](./docs/SYSTEM.md)
- [Quy ước API response](./docs/conventions/api-response.md)
- [Cấu trúc module](./docs/conventions/module-structure.md)
- [Auth guards và định danh](./docs/conventions/auth-guards.md)
- [Quy ước naming](./docs/conventions/naming.md)
- [Quy ước roles](./docs/conventions/roles.md)
- [Policy JSONC mẫu](./server/attendance/config/attendance-policy.example.jsonc)
- [Benchmark và hướng dẫn Linux native](./server/attendance/perf/README.md)
- [Pilot Runbook](./docs/PILOT_RUNBOOK.md)
- [Checklist App Attest/Play Integrity](./docs/ATTESTATION_STAGING_CHECKLIST.md)
- [Prometheus scrape config](./infra/monitoring/prometheus.yml)
- [Grafana dashboard mẫu](./infra/monitoring/grafana-dashboard.json)
- [Backup PostgreSQL](./scripts/backup-postgres.sh)
- [Restore PostgreSQL](./scripts/restore-postgres.sh)
- [CI workflow](./.github/workflows/ci.yml)
- [Backup/restore verification workflow](./.github/workflows/db-backup-verify.yml)

---

## PHỤ LỤC A. Danh mục API chi tiết

Các route bên dưới dùng prefix `/v0` trừ khi ghi khác. Static route của attendance-session được khai báo trước dynamic `:id` để tránh bắt nhầm route.

| Nhóm              | Method                | Route                                                                   | Quyền                 | Chức năng                           |
| ----------------- | --------------------- | ----------------------------------------------------------------------- | --------------------- | ----------------------------------- |
| Auth participant  | POST                  | `/v0/user/auth/login`, `/refresh`, `/logout`                            | Public/JWT            | Đăng nhập, refresh, logout          |
| Auth admin        | POST                  | `/v0/admin/auth/login`, `/refresh`, `/logout`                           | Public/JWT            | Đăng nhập quản trị/organizer        |
| User              | GET/PATCH             | `/v0/users/me`                                                          | JWT                   | Profile cá nhân                     |
| User              | GET                   | `/v0/users`, `/v0/users/:id`                                            | Admin                 | Danh sách/chi tiết                  |
| Account           | POST/GET              | `/v0/accounts`, `/v0/accounts/:id`                                      | Admin                 | Tạo/tra cứu tài khoản               |
| Unit              | GET/POST/PATCH        | `/units/*`                                                              | JWT/role              | Unit và unit tree                   |
| Tag               | GET/POST/PATCH/DELETE | `/tags/*`                                                               | JWT/role              | Tag và gắn tag cho user             |
| Session           | POST                  | `/v0/attendance-sessions`                                               | Organizer/admin       | Tạo session                         |
| Session           | GET                   | `/mine`, `/me`, `/teaching-sections`, `/created-by-me`, `/analytics`    | JWT/role              | Tra cứu session theo phạm vi        |
| Course            | POST/GET              | `/courses/import`, `/sections`, `/sections/:sectionId/roster`           | Admin/organizer       | Import course/section và xem roster |
| Timetable         | POST/PATCH/DELETE     | `/sections/:sectionId/timetable/*`                                      | Admin                 | Quản lý thời khóa biểu              |
| Session detail    | GET/PATCH/DELETE      | `/:id`, `/:id/detail`                                                   | JWT/ownership         | Chi tiết, cập nhật, xóa             |
| Session lifecycle | POST/PATCH            | `/:id/close`, `/:id/cancel`                                             | Creator/admin         | Đóng/hủy                            |
| Live/QR           | GET                   | `/:id/live-attendance`, `/:id/dynamic-qr`                               | Organizer owner/admin | Snapshot và QR động                 |
| Review            | POST/PATCH            | `/:id/attempts/:attemptId/review`, `/:sessionId/records/:userId/status` | Organizer owner/admin | Duyệt hoặc sửa attendance có audit  |
| Dual-Anchor       | POST                  | `/:id/lecturer-location-verification`                                   | Organizer/admin       | Gửi vị trí giảng viên               |
| Attestation       | POST                  | `/v0/attendance/attestation-challenge`, `/app-attest/register`          | Participant           | Challenge và đăng ký key            |
| Check-in          | POST                  | `/v0/attendance/check-in`                                               | Participant           | Gửi check-in                        |
| Attendance        | GET                   | `/v0/attendance/records/mine`, `/summary`, `/events/mine`, `/:id`       | JWT/ownership         | Record/history cá nhân              |
| Location          | GET/POST/PATCH        | `/v0/location-registry/campuses`, `/buildings`, `/rooms`                | JWT/role              | Quản lý địa điểm                    |
| Device            | GET/PATCH/POST        | `/v0/admin/devices/*`                                                   | Admin                 | Xem/trust/block/thay device         |
| Integration       | PUT                   | `/v1/integration/units`, `/users`                                       | API key               | Đồng bộ tổ chức/người dùng          |
| Integration       | POST/GET              | `/v1/integration/sessions/*`                                            | API key               | Tạo/tra cứu/hủy session và records  |
| Monitoring        | GET                   | `/`, `/health`, `/v0/health`, `/health/metrics`, `/health/alerts`       | Public/monitoring     | Liveness, health, alert, metrics    |
