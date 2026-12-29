# BÁO CÁO ĐỒ ÁN: HỆ THỐNG ĐIỂM DANH THÔNG MINH ĐỊNH VỊ GPS VÀ CHỐNG GIAN LẬN ĐA TẦNG

> **Phạm vi báo cáo:** Tài liệu mô tả kiến trúc và hiện trạng được xác nhận trong monorepo. Các ngưỡng yêu cầu, cấu hình mẫu và số liệu benchmark local được phân biệt rõ với kết quả nghiệm thu production.

## Mục lục

- [Chương 1. Tổng quan đề tài](#chương-1-tổng-quan-đề-tài)
- [Chương 2. Cơ sở lý thuyết và công nghệ sử dụng](#chương-2-cơ-sở-lý-thuyết-và-công-nghệ-sử-dụng)
- [Chương 3. Phân tích và thiết kế hệ thống](#chương-3-phân-tích-và-thiết-kế-hệ-thống)
- [Chương 4. Xây dựng và triển khai hệ thống](#chương-4-xây-dựng-và-triển-khai-hệ-thống)
- [Chương 5. Kiểm thử, đánh giá hiệu năng và hướng phát triển](#chương-5-kiểm-thử-đánh-giá-hiệu-năng-và-hướng-phát-triển)
  - [5.5. Cập nhật kiến trúc CDC, bảo mật và mức sẵn sàng vận hành](#55-cập-nhật-kiến-trúc-cdc-bảo-mật-và-mức-sẵn-sàng-vận-hành)
  - [5.5.7. Ma trận phụ thuộc và nghiệm thu giai đoạn tiếp theo](#557-ma-trận-phụ-thuộc-và-nghiệm-thu-giai-đoạn-tiếp-theo)
  - [5.5.8. Kế hoạch ưu tiên thực thi P0–P2](#558-kế-hoạch-ưu-tiên-thực-thi-p0p2)
  - [5.6. Roadmap Production-grade](#56-roadmap-production-grade)
  - [5.7. Tài liệu tham chiếu trong repository](#57-tài-liệu-tham-chiếu-trong-repository)
- [Phụ lục A. Danh mục API chi tiết](#phụ-lục-a-danh-mục-api-chi-tiết)

---

## CHƯƠNG 1. TỔNG QUAN ĐỀ TÀI

### 1.1. Giới thiệu bài toán điểm danh trong môi trường đại học

Điểm danh đầu giờ là thao tác lặp lại ở nhiều lớp học, thường diễn ra trong một khoảng thời gian ngắn. Điểm danh giấy cần giảng viên gọi tên và tổng hợp thủ công; QR tĩnh có thể bị chia sẻ; GPS đơn lẻ có thể bị giả lập; còn việc cho hàng trăm hoặc hàng nghìn sinh viên gửi yêu cầu cùng lúc có thể gây nghẽn ở API hoặc cơ sở dữ liệu.

Đề tài xây dựng hệ thống điểm danh nhiều thành phần:

1. Sinh viên dùng ứng dụng di động để xác thực, lấy vị trí thiết bị và gửi check-in.
2. Backend xác thực danh tính, phiên học, thiết bị, vị trí và dấu hiệu rủi ro.
3. Admin Dashboard hỗ trợ quản lý học vụ, địa điểm, phiên điểm danh và các trường hợp cần xem xét.
4. Redis phục vụ hot-path/cache/rate-limit; PostgreSQL là nguồn dữ liệu bền vững.
   Ở chế độ CDC, API commit attempt và `outbox_events` trước khi trả kết quả;
   Debezium/Kafka chuyển event cho worker ghi evidence theo transaction. Polling
   outbox/Redis write-behind vẫn được mô tả riêng như một flow khác.
5. Prometheus, Grafana, Docker Compose, GitHub Actions và k6 hỗ trợ quan sát, kiểm thử và vận hành.

**Bối cảnh tải và trọng tâm giải pháp:** Điểm danh thường tập trung trong một cửa sổ ngắn đầu/cuối buổi học; nhiều thiết bị có thể gửi yêu cầu gần như đồng thời, trong khi các thời điểm còn lại tải thấp hơn. Đây là đặc trưng nghiệp vụ dùng để thiết kế và tạo kịch bản kiểm thử, không phải số liệu telemetry đã thu thập từ một học kỳ vận hành thật. Trọng tâm của đồ án là tiếp nhận burst có kiểm soát, trả kết quả nhanh, chuyển phần ghi bền vững sang worker theo lô và đối soát được dữ liệu sau đó; các chức năng mobile, dashboard và BLE phục vụ quy trình này chứ không thay thế trọng tâm chịu tải.

### 1.2. Lý do chọn đề tài và hạn chế của giải pháp hiện hữu

| Cách làm                                        | Hạn chế thường gặp                                                                         |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Điểm danh giấy/gọi tên                       | Tốn thời gian, khó tổng hợp, khó truy vết điều chỉnh                                  |
| QR tĩnh                                          | Có thể chụp ảnh hoặc chia sẻ mã cho người khác                                        |
| GPS đơn lẻ                                     | Có thể bị ảnh hưởng bởi sai số định vị hoặc công cụ giả lập vị trí            |
| Ghi đồng bộ trực tiếp vào cơ sở dữ liệu | Nhiều yêu cầu đồng thời có thể tạo tải đột biến lên PostgreSQL                    |
| Chỉ có một máy chủ/Redis đơn               | Có nguy cơ điểm lỗi đơn; cấu hình HA cần được triển khai và diễn tập thực tế |

Đề tài kết hợp nhiều tín hiệu và cơ chế: GPS/geofence, kiểm tra mock location, thời gian lấy mẫu, thiết bị và attestation, giới hạn tần suất, hàng đợi Redis, ghi theo lô, xử lý review và telemetry. VPN/proxy không được coi là bằng chứng gian lận GPS và hiện không phải một bộ phát hiện độc lập đã được nghiệm thu.

### 1.3. Mục tiêu đề tài

- Xây dựng một monorepo thống nhất cho backend, mobile, admin dashboard và thư viện dùng chung.
- Hỗ trợ tạo phiên điểm danh, thu thập GPS, đánh giá rủi ro, ghi nhận và tra cứu kết quả.
- Hạn chế gian lận bằng các lớp kiểm tra độc lập thay vì dựa vào một tín hiệu duy nhất.
- Hạn chế truy vấn đồng bộ trên luồng check-in và chịu được lưu lượng tăng đột biến.
- Có cơ chế điều tiết tải, giám sát, backup/restore và CI để hướng đến vận hành pilot.

Các mục tiêu hiệu năng như `p95 < 250 ms`, `>= 150 req/s`, Redis Sentinel HA và xác thực thiết bị vật lý là **mục tiêu/điều kiện nghiệm thu**, không tự động đồng nghĩa hệ thống production đã đạt. Kết quả benchmark hiện có được giới hạn trong môi trường local và trình bày ở Chương 5.

### 1.4. Phạm vi nghiên cứu và đối tượng sử dụng

| Đối tượng          | Vai trò và chức năng chính                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| Sinh viên             | Đăng nhập, đăng ký thiết bị, nhận lịch/phiên, check-in GPS, xem kết quả và lịch sử     |
| Giảng viên/organizer | Quản lý lớp học phần, tạo và đóng phiên, theo dõi điểm danh, xử lý trường hợp review |
| Quản trị viên       | Quản lý tài khoản, đơn vị, địa điểm, thiết bị, cấu hình và kiểm toán                 |
| Backend/worker         | Xác thực, thẩm định, xếp hàng, ghi dữ liệu, xử lý phiên và phát telemetry                |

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

| Dòng hệ thống               | Đặc điểm được ghi nhận trong tài liệu dự án                                                                        | Thành phần được bảo lưu trong monorepo hiện tại                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| V1.0 / kiến trúc ban đầu   | Tập trung Redis buffer, Lua atomic operations, xử lý bất đồng bộ và phiên linh hoạt                                  | Kỹ thuật hot buffer, queue, Lua script, batch flush và chịu tải burst   |
| V1.2–V1.3 / codebase học vụ | Location Registry, lớp học phần/roster/timetable, API gần với nghiệp vụ thực tế, k6 và các vấn đề auth/timestamp | Academic Core, Location Registry, role/guard, kiểm thử k6 và hardening    |
| Monorepo hiện tại            | Hợp nhất mobile, admin, shared contracts, API, database và các cơ chế vận hành                                         | Một codebase với PostgreSQL/Prisma, Redis hot path, dashboard, Expo và CI |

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

#### 2.1.1. Dữ liệu đầu vào và dấu hiệu gian lận vị trí

| Tín hiệu / tình huống                              | Cách hệ thống quan sát                                                                   | Ý nghĩa và giới hạn                                                                                                                                            |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mock Location                                          | Cờ `isMockLocation`/`mocked` từ native location API                                    | Có thể phát hiện một số ứng dụng giả lập vị trí được hệ điều hành đánh dấu; không phải mọi hình thức can thiệp đều phát ra cờ này. |
| Tọa độ ngoài geofence                              | Khoảng cách Haversine và sai số GPS so với bán kính phiên                            | Khi biên gần nhất vẫn nằm ngoài vùng cho phép (`d - a > r`), kết quả vị trí là `OUTSIDE` và lượt check-in bị từ chối.                        |
| Sai số GPS lớn hoặc vùng sai số cắt biên        | Giá trị `accuracy` cùng `d`, `r`                                                    | Không tự động coi vùng biên là chắc chắn hợp lệ; đưa qua nhánh `REVIEW`/đánh giá bổ sung tùy tín hiệu.                                       |
| Tọa độ cũ hoặc timestamp tương lai              | So sánh timestamp thiết bị với đồng hồ máy chủ                                      | Dữ liệu cũ hơn 120 giây hoặc lệch tương lai hơn 30 giây không đáp ứng freshness policy.                                                              |
| Dùng chung thiết bị hoặc thiết bị chưa tin cậy | `deviceId`, trạng thái đăng ký/tin cậy và kết quả attestation                     | Hỗ trợ phát hiện việc một thiết bị gắn với nhiều tài khoản trong cùng phiên; `deviceId` tự khai báo không thay thế chứng thực phần cứng.   |
| Replay lượt gửi                                     | Nonce attestation dùng một lần, timestamp, giới hạn số lần thử và khóa nghiệp vụ | Giảm khả năng phát lại request/chứng thực cũ; không biến GPS thành bằng chứng mật mã về vị trí.                                                   |

VPN/proxy không phải là bằng chứng trực tiếp về vị trí GPS giả. Hệ thống không nên kết luận gian lận chỉ từ địa chỉ IP; IP được dùng trong rate limit cho các luồng phù hợp, trong khi check-in tránh giới hạn theo IP để không chặn nhầm người dùng chung Wi-Fi.

#### 2.1.2. Cách đọc ba trạng thái địa lý

| Trạng thái  | Điều kiện                        | Cách hiểu trong nghiệp vụ                                                                                                                                                                     |
| ------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INSIDE`    | `d + a <= r`                      | Toàn bộ vùng sai số ước lượng nằm trong bán kính. Đây chỉ là điều kiện vị trí, request vẫn phải qua kiểm tra session, thiết bị, timestamp và policy.                    |
| `OUTSIDE`   | `d - a > r`                       | Ngay cả biên gần nhất của vùng sai số vẫn nằm ngoài bán kính; luồng validation từ chối với lý do `OUT_OF_RANGE`.                                                               |
| `UNCERTAIN` | Không thỏa hai điều kiện trên | Vùng sai số cắt qua biên geofence. Hệ thống đánh giá thêm tín hiệu thiết bị/độ chính xác và có thể yêu cầu giảng viên thẩm định thay vì suy diễn thành `INSIDE`. |

Vùng `UNCERTAIN` không đồng nghĩa mọi trường hợp đều được duyệt. Nếu có dữ liệu vị trí giảng viên, cơ chế Dual-Anchor gắn nhãn `NEAR_LECTURER` hoặc `FAR_FROM_LECTURER`; kết quả vẫn có thể là `REVIEW` hoặc `REJECTED` tùy khoảng cách, sai số và hệ số integrity. Nếu thiếu dữ liệu anchor thứ hai, hệ thống dùng nhánh `NO_LECTURER_LOCATION` và áp dụng quy tắc dự phòng, không tự xác nhận người học có mặt.

### 2.2. Chứng thực toàn vẹn thiết bị (Hardware Attestation)

Hệ thống tích hợp hai hướng xác thực:

- **Android – Google Play Integrity:** backend cấp challenge/nonce, nhận token và kiểm tra theo cấu hình Google Play Integrity. Biến môi trường và thông tin định danh ứng dụng phải khớp với ứng dụng được phát hành.
- **iOS – Apple App Attest:** thiết bị đăng ký khóa App Attest; backend kiểm tra attestation/assertion, nonce, app identifier, chữ ký và bộ đếm. Verifier có kiểm tra chuỗi chứng chỉ gốc Apple App Attest theo cấu hình.
- **Expo Go/demo:** có đường dẫn demo riêng; không được xem là nghiệm thu chứng thực phần cứng.

Với Android, verifier gọi Google Play Integrity decode API, kiểm tra package name, nonce/request hash, độ mới token, verdict ứng dụng `PLAY_RECOGNIZED`, thiết bị `MEETS_DEVICE_INTEGRITY` và licensing `LICENSED`. Với iOS, verifier kiểm tra chuỗi X.509, AAGUID/key ID, RP ID hash, nonce và khóa public; assertion tiếp theo được xác minh chữ ký và counter phải tăng để chống replay. Challenge được tiêu thụ một lần. Check-in hợp lệ về vị trí nhưng attestation không hợp lệ hoặc thiết bị chưa được xác minh có thể bị đưa vào `REVIEW`; thiết bị bị block, rooted/emulator theo verdict hoặc dùng trùng device có thể bị từ chối.

**Bảng 2.1. Đối chiếu luồng chứng thực theo nền tảng**

| Nền tảng / chế độ      | Bằng chứng client gửi                             | Nội dung backend xác minh                                                                                                                                        | Phạm vi kết luận                                                                                                  |
| --------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Android                     | Google Play Integrity token                          | Gọi decode API của Google; kiểm tra package name, request hash/nonce và thời điểm; yêu cầu `PLAY_RECOGNIZED`, `MEETS_DEVICE_INTEGRITY`, `LICENSED`. | Xác minh verdict từ provider cho ứng dụng/thiết bị theo cấu hình Google Cloud và Play Console.              |
| iOS - đăng ký lần đầu | App Attest attestation object và key ID             | Kiểm tra format, chuỗi chứng chỉ X.509 với Apple root, AAGUID, RP ID hash, nonce và public key/key ID.                                                       | Gắn public key App Attest đã xác minh với tài khoản/thiết bị.                                               |
| iOS - các lần tiếp theo  | App Attest assertion, key ID và challenge           | Xác minh RP ID hash, chữ ký assertion và counter mới lớn hơn counter đã lưu; cập nhật counter có điều kiện nguyên tử.                            | Chứng minh assertion được ký bởi khóa đã đăng ký và chống phát lại assertion cũ.                    |
| Expo Go/demo                | Giá trị demo trong môi trường được cho phép | Nhánh bypass chỉ được bật trong cấu hình phát triển được bảo vệ; production không chấp nhận chế độ demo.                                      | Hỗ trợ chạy thử giao diện, không phải bằng chứng attestation và không dùng nghiệm thu thiết bị thật. |

Quy trình challenge/proof trong mỗi lượt:

1. Client yêu cầu challenge trong một session đang mở; server sinh nonce ngẫu nhiên 32 byte, mã hóa Base64URL.
2. Server lưu nonce trong Redis cùng bộ ba `userId`, `sessionId`, `deviceId`, đặt TTL 120 giây và trả thời điểm hết hạn cho client.
3. Client dùng nonce để tạo Play Integrity token hoặc App Attest proof. iOS gửi attestation object khi đăng ký khóa lần đầu; các lần sau dùng assertion của khóa đã đăng ký.
4. Server xác minh proof theo provider; challenge phải khớp đúng người dùng, phiên và thiết bị rồi bị tiêu thụ bằng thao tác atomic một lần. Với iOS, counter mới còn phải lớn hơn counter lưu trong PostgreSQL.
5. Kết quả verifier được lưu cùng attempt. Thiếu challenge, hết hạn, sai binding, sai chữ ký hoặc replay counter không được đổi thành xác minh hợp lệ.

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

**Bảng 2.2. Vai trò và vòng đời token**

| Thành phần  | Nơi lưu / kiểm tra                                                     | Vòng đời và xử lý                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access JWT    | Client giữ token; API xác minh chữ ký, issuer/audience và thời hạn | Dùng để gọi API; `sub` định danh `User.id`, không phải `Account.id`. Thời hạn ngắn giới hạn thời gian sử dụng nếu token bị lộ. |
| Refresh token | Client giữ token; PostgreSQL chỉ giữ hash trong `RefreshSession`     | Mỗi lần refresh tạo session thay thế và liên kết bằng family/JTI; token cũ không được dùng lại.                                          |
| Blacklist/JTI | Redis                                                                     | Cho phép guard kiểm tra token/JTI đã bị thu hồi trước thời hạn JWT khi logout hoặc phát hiện replay.                                       |

### 2.3. Kiến trúc xử lý tải cao

Node.js dùng vòng lặp sự kiện (event loop) để điều phối callback/I/O; Fastify xử lý HTTP theo mô hình non-blocking thay vì tạo luồng OS cho từng request. Phép băm JWT, parse JSON, Redis pipeline và query bất đồng bộ không nên được coi là I/O thuần túy nếu chúng chiếm CPU đáng kể. Event Loop delay đo khoảng trễ khi event loop không kịp lập lịch tác vụ, tức sự kiện tiếp theo phải chờ CPU/garbage collection/log/I/O framework xử lý. Vì vậy p95/p99 delay, event loop utilization và HTTP duration cần xem cùng CPU, Redis latency, PostgreSQL và `server_request_ms` để phân biệt nút thắt.

Non-blocking I/O không làm mất chi phí CPU và cũng không khiến một request tự động chạy song song với mọi request khác. Nếu callback JavaScript đồng bộ kéo dài, nó có thể trì hoãn xử lý các callback khác trên cùng event loop. Do đó số request đồng thời phải được đánh giá cùng thời gian CPU, thời gian chờ Redis/PostgreSQL và backlog của worker, không chỉ dựa vào số lõi CPU hay số kết nối HTTP.

**Bảng 2.3. Chỉ số dùng để phân biệt điểm nghẽn**

| Chỉ số                                       | Câu hỏi vận hành                                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| HTTP latency p95/p99 và `server_request_ms` | Request chậm ở toàn tuyến hay chủ yếu trong thời gian xử lý ứng dụng?                |
| Event Loop delay/utilization                   | JavaScript event loop có bị bận hoặc bị block bởi tác vụ CPU/log/GC không?             |
| CPU và bộ nhớ                               | Có bão hòa CPU, heap tăng hoặc áp lực garbage collection không?                         |
| Redis latency và attempt queue backlog        | Buffer/queue/lock có chậm hoặc worker có xử lý chậm hơn tốc độ nhận request không? |
| PostgreSQL query/pool latency                  | Thời gian chờ connection hoặc truy vấn DB có trở thành nút thắt không?                |

#### 2.3.1. Redis queue và xử lý theo lô

> **Phạm vi:** mô tả dưới đây là flow Redis polling/write-behind và fallback.
> Khi `CDC_OUTBOX_ENABLED=true`, luồng evidence dùng PostgreSQL transactional
> outbox → Debezium → Kafka; xem mục 5.5.2. Không ghép hai flow thành một đường
> dispatch đồng thời.

Luồng check-in tách việc tiếp nhận khỏi thao tác ghi đồng bộ vào PostgreSQL:

1. API xác thực JWT, role, rate limit, dữ liệu đầu vào và tình trạng hệ thống.
2. Backend kiểm tra phiên, roster, vị trí, timestamp, thiết bị và mức rủi ro.
3. Kết quả attempt được ghi vào cấu trúc Redis bằng thao tác atomic/Lua phù hợp; dữ liệu được đưa vào queue để xử lý bất đồng bộ.
4. Worker lấy tối đa 250 attempt trong một batch và ghi các bản ghi liên quan xuống PostgreSQL.
5. Khi phiên kết thúc, quy trình flush hai pha khóa/đánh dấu buffer, bulk upsert attendance records, rồi hoàn tất/xóa trạng thái Redis sau khi ghi thành công.

Redis có namespace dành cho buffer, queue, khóa worker, roster và backpressure. Queue attempt (`attendance:attempts:queue`) không đồng nhất với buffer dùng để tập hợp trạng thái attendance của một phiên. Worker dùng cơ chế idempotent để giảm nguy cơ ghi trùng; ràng buộc DB `@@unique([sessionId, userId])` bảo vệ duy nhất attendance record cho mỗi người dùng trong một phiên.

Thời gian chờ giải quyết review mặc định là 24 giờ trước khi phiên được finalization. Scheduler xếp lịch pre-warm trước giờ mở phiên 5 phút bằng hằng `SESSION_PREWARM_LEAD_MS`; policy cũng khai báo `rosterInitializationLeadMinutes: 5`. Trong mã hiện tại, thời gian pre-warm được dùng bởi scheduler là hằng nội bộ, không phải biến môi trường tên `ROSTER_INIT_BUFFER_MS`. Các worker/Redis HA trong Docker Compose là cấu hình tham khảo, chưa phải kết quả diễn tập production.

**Bảng 2.4. Cấu phần Redis trên luồng điểm danh**

| Cấu phần               | Chức năng                                                                                          | Cách bảo vệ dữ liệu                                                                                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session context cache    | Lưu thông tin session, tọa độ geofence, thời gian mở/đóng, Building và tham số validation | Được tạo/pre-warm từ PostgreSQL; khi thiếu session context, backend không tự bỏ qua validation để chấp nhận check-in.                        |
| Roster/attendance buffer | Nạp roster với trạng thái mặc định `absent`, giữ kết quả live theo từng user/session    | Khởi tạo theo batch tối đa 500 user; dùng `HSETNX` để không ghi đè trạng thái đã được cập nhật.                                      |
| Attempt queue            | Lưu attempt chờ xử lý bền vững, gồm dữ liệu request, kết quả và lý do validation        | Worker đọc tối đa 250 attempt mỗi batch; queue ID và thao tác Redis/idempotency hỗ trợ thử lại mà hạn chế ghi trùng.                       |
| Device claim/trust cache | Phát hiện claim thiết bị trong cùng session và giảm truy vấn lặp trạng thái trust         | Khóa theo session/device và cache theo user/device; dữ liệu đăng ký thiết bị vẫn được lưu trong PostgreSQL.                                 |
| Scheduler/lease          | Xếp lịch pre-warm/finalize/reconciliation, điều phối worker                                     | Job có định danh theo session; lease Redis có TTL và gia hạn để hạn chế nhiều tiến trình làm cùng công việc.                             |
| Rate-limit keys          | Bộ đếm theo account/device hoặc IP/device theo policy                                            | Lua cập nhật nhiều bucket liên quan trong một thao tác; route check-in không dùng IP bucket chung để tránh ảnh hưởng lớp học chung Wi-Fi. |

Đường lưu trữ có hai lớp khác mục đích:

| Lớp dữ liệu           | Nội dung                                                                                        | Vòng đời                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Attempt staging          | Mỗi lượt gửi, kết quả validation, lý do, attestation verdict và history/audit liên quan | Được ghi nhận vào queue Redis để worker xử lý theo batch; bản ghi sau đó được lưu bền vững trong các bảng attempt/history/audit. |
| Attendance result buffer | Trạng thái tổng hợp `present/absent/...` theo `(sessionId, userId)`                      | Cập nhật trong thời gian session hoạt động; được đối soát với DB và flush thành `AttendanceRecord` khi finalization.                |

Nhờ tách hai lớp, phản hồi check-in không phải chờ nhiều câu SQL cho từng attempt. Đổi lại, queue/cache miss, Redis hết memory, worker dừng và thời gian AOF là các failure mode cần giám sát. Với cấu hình mẫu `appendfsync everysec`, dữ liệu mới có thể chưa được đồng bộ xuống đĩa ngay lập tức; sự cố mất nguồn đột ngột có thể làm mất phần dữ liệu chưa kịp fsync (xấp xỉ tối đa một giây theo chu kỳ cấu hình). Chính sách `noeviction` tránh Redis âm thầm loại key khi đầy nhưng khi hết bộ nhớ, lệnh ghi có thể lỗi; hệ thống cần cảnh báo và xử lý backlog thay vì coi Redis là kho lưu trữ vô hạn.

#### 2.3.1.1. Two-phase flush, scheduler và phục hồi

1. **Khởi tạo:** session và attendance mặc định `absent` được tạo theo roster; Redis buffer được nạp trước. Pre-warm được lên lịch trước `openAt` 5 phút.
2. **Cửa sổ review:** job finalize được lên lịch tại `closeAt + reviewResolution.windowMs`; mặc định cửa sổ là 24 giờ. Giá trị rút ngắn chỉ dành cho fixture trong database/test stack tách biệt.
3. **Đóng băng buffer:** `BEGIN_SESSION_FLUSH_SCRIPT` đánh dấu session đang flush và lấy snapshot. Check-in không được tiếp tục ghi vào session đã đóng hoặc đang flush.
4. **Ghi từng batch:** Prisma repository chia records thành batch 100; mỗi batch được xử lý trong transaction và từng record được upsert theo cặp `(sessionId, userId)`. Chỉ sau khi transaction ghi xong toàn bộ dữ liệu thì `COMPLETE_SESSION_FLUSH_SCRIPT` mới dọn Redis buffer.
5. **Đối soát phục hồi:** `SessionFlushReconcilerService` chạy mỗi 60 giây, tìm tối đa 50 session quá review window cộng 2 phút grace. Reconciler giành lease Redis 120 giây và gia hạn mỗi 30 giây; lỗi từng session được ghi log để lượt kế tiếp có thể thử lại.
6. **Chốt và phát sự kiện:** finalization có thể chạy lại an toàn; transaction cuối cùng cập nhật `finalizedAt`. Nếu session gắn với hệ thống tích hợp, `WebhookDelivery` outbox được tạo trong transaction này và worker gửi webhook sau commit.

Các giá trị `batch=250` cho attempt queue, `batch=500` cho roster/buffer initialization và `batch=100` cho final attendance flush áp dụng cho các luồng khác nhau, không phải cấu hình trùng nhau.

#### 2.3.2. Rate limiting và Backpressure HTTP 503

**Bảng 2.5. Rate limit mặc định theo nhóm**

| Nhóm request    | Khóa giới hạn             | Mặc định                                    | Ghi chú                                                                                              |
| ---------------- | ---------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Toàn hệ thống | Global                       | 120 request/60 giây                           | Áp dụng qua policy chung của backend.                                                              |
| Đã xác thực  | Account                      | 5 request/60 giây                             | Giới hạn theo danh tính người dùng đã xác thực.                                             |
| Đã xác thực  | Account + device             | 5 request/60 giây                             | Giảm spam từ một thiết bị gắn với tài khoản.                                                 |
| Chưa xác thực | IP                           | 60 request/60 giây                            | Bảo vệ các route trước đăng nhập.                                                             |
| Chưa xác thực | Device ID                    | 30 request/60 giây                            | Bổ sung tín hiệu giới hạn khi chưa có account.                                                 |
| Check-in         | Account và account + device | Mặc định 5 request/60 giây cho mỗi bucket | Không dùng IP bucket ở route check-in để tránh chặn nhầm nhiều sinh viên cùng mạng Wi-Fi. |

Các endpoint đăng nhập còn có throttle riêng. Vì vậy rate limit tổng thể, rate limit theo thiết bị và throttle của endpoint là các lớp khác nhau; tổng số request thực tế một client được phép gửi còn phụ thuộc các guard áp dụng cho route cụ thể.

`BackpressureGuard` kiểm tra backlog của `attendance:attempts:queue`. Số liệu backlog được cache 500 ms để không gọi Redis trên mỗi request. Nếu backlog **lớn hơn** ngưỡng mặc định `2.000` (có thể cấu hình qua `ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD`), route check-in trả HTTP `503 Service Unavailable`, mã `ATTENDANCE_SYSTEM_OVERLOADED` và header `Retry-After: 5`.

`FetchHttpClient` chỉ tự retry tối đa một lần nếu đồng thời thỏa: HTTP 503, mã lỗi đúng là `ATTENDANCE_SYSTEM_OVERLOADED`, có `Retry-After` parse được và thời gian chờ nhỏ hơn timeout request 30 giây. Header hỗ trợ số giây hoặc HTTP-date. Nếu header thiếu/không hợp lệ hoặc thời gian chờ không nằm trong giới hạn, client trả lỗi lên ứng dụng; đây không phải retry vô hạn.

Backpressure là cơ chế bảo vệ khi quá tải, không phải bằng chứng hệ thống có thể duy trì vô hạn một mức RPS. Người vận hành cần theo dõi queue và tốc độ xử lý đồng thời.

#### 2.3.3. Redis Sentinel HA và worker phân vùng

`RedisModule` hỗ trợ:

- **Standalone:** `REDIS_HOST`, `REDIS_PORT`, tùy chọn `REDIS_PASSWORD`.
- **Sentinel:** `REDIS_SENTINELS` dạng danh sách `host:port`, `REDIS_MASTER_NAME`, tùy chọn `REDIS_SENTINEL_PASSWORD`.

Mẫu [`docker-compose.ha.yml`](./docker-compose.ha.yml) mô phỏng một master, hai replica và ba Sentinel; Redis persistence mẫu dùng `appendfsync everysec` và `noeviction`. Đây là cấu hình minh họa, không khẳng định đã chạy failover trên hạ tầng production; cần bổ sung quản lý secret, TLS, firewall, giám sát và diễn tập.

**Bảng 2.6. Chế độ kết nối Redis và yêu cầu vận hành**

| Chế độ  | Cấu hình                                                                                                   | Ý nghĩa                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Standalone | `REDIS_HOST`, `REDIS_PORT`, tùy chọn `REDIS_PASSWORD`                                                | Kết nối trực tiếp một Redis endpoint; phù hợp local/dev hoặc môi trường không cấu hình Sentinel.                    |
| Sentinel   | `REDIS_SENTINELS`, `REDIS_MASTER_NAME`, tùy chọn `REDIS_SENTINEL_PASSWORD`                           | Client tìm master thông qua Sentinel để hỗ trợ failover; cần các service ở cùng mạng và khai báo đúng tên master. |
| HA mẫu    | Một master, hai replica, ba Sentinel; persistence `appendfsync everysec`, `maxmemory-policy noeviction` | Mô phỏng kiến trúc và hỗ trợ kiểm thử; không tự chứng minh RPO/RTO hay khả năng failover production.                |

Attempt worker chia việc theo `sessionId % WORKER_SHARDS`, dùng khóa `attendance:attempts:worker-lock:{shard}` và shard queue riêng. Cấu hình đã chọn sau Phase 3 là `WORKER_SHARDS=2`; khi đổi số shard phải drain queue rồi dừng/cập nhật đồng bộ toàn bộ API và Worker theo runbook, vì thay đổi giữa các tiến trình cũ/mới có thể làm sai lệch cách phân công. Shard là cơ chế phân hoạch công việc, không thay thế idempotency, kiểm tra thứ tự dữ liệu hoặc giám sát backlog từng shard.

### 2.4. Ngăn xếp công nghệ

| Thành phần         | Công nghệ/phiên bản chính         | Trách nhiệm                                           |
| -------------------- | -------------------------------------- | ------------------------------------------------------- |
| Monorepo             | pnpm workspaces, TypeScript            | Chia sẻ package và công cụ giữa các ứng dụng    |
| Backend              | NestJS 11, Fastify, Prisma 7           | API, xác thực, quy tắc nghiệp vụ, worker           |
| Cơ sở dữ liệu    | PostgreSQL 16                          | Dữ liệu nghiệp vụ và audit                         |
| Cache/queue          | Redis, ioredis                         | Buffer, queue, rate limit, khóa và cache              |
| Admin                | React 19, Vite                         | Dashboard cho quản trị và giảng viên               |
| Mobile               | React Native, Expo SDK 54, Expo Router | Ứng dụng sinh viên                                   |
| Shared               | `@gps-attendance/shared`             | DTO, contract, `ApiResponse<T>`, HTTP client          |
| Quan sát/kiểm thử | Prometheus, Grafana, k6                | Metrics, dashboard và load test                        |
| Triển khai/CI       | Docker Compose, GitHub Actions         | Môi trường dịch vụ, kiểm tra tự động và image |

Admin hiện là React + Vite, **không phải Next.js**. Các cấu hình Linux-native, Sentinel và Docker được lưu trong repository là tài liệu/cấu hình mẫu cho đến khi triển khai, đo đạc và nghiệm thu trên hạ tầng mục tiêu.

---

## CHƯƠNG 3. PHÂN TÍCH VÀ THIẾT KẾ HỆ THỐNG

### 3.1. Phân tích yêu cầu hệ thống

#### 3.1.1. Yêu cầu chức năng

Yêu cầu chức năng được phân rã theo bốn phân hệ sử dụng chính: ứng dụng di động dành cho sinh viên, ứng dụng web dành cho quản trị viên/giảng viên, hệ thống tích hợp và bộ phận vận hành.

##### 3.1.1.1. Ứng dụng di động (Sinh viên)

Ứng dụng di động là kênh của sinh viên thực hiện xác thực, đăng ký thiết bị và gửi dữ liệu check-in. Mobile không phải nguồn quyết định cuối cùng; mọi kết quả đều được máy chủ xác minh lại theo phiên, roster, vị trí, timestamp, thiết bị và attestation.

| Mã    | Yêu cầu chức năng               | Mô tả chi tiết                                                                                                                                              | Đầu ra                                                                             |
| ------ | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| FR-M01 | Đăng nhập và duy trì phiên    | Đăng nhập bằng tài khoản/mật khẩu hoặc Google ID token khi được cấu hình; lưu access/refresh token, làm mới phiên và đăng xuất an toàn. | Phiên đăng nhập hợp lệ hoặc thông báo xác thực thất bại.                |
| FR-M02 | Xem danh sách phiên               | Xem các phiên thuộc roster hoặc giảng viên đã phân công; xem trạng thái mở/đóng.                                                                | Danh sách phiên, trạng thái và thời gian check-in.                             |
| FR-M03 | Gửi dữ liệu vị trí             | Xin quyền định vị, lấy latitude, longitude, accuracy, timestamp và cờ mock.                                                                             | Dữ liệu vị trí chuẩn hóa gửi cho backend.                                     |
| FR-M04 | Đăng ký/chứng thực thiết bị  | Lưu device ID trong SecureStore; yêu cầu nonce và gửi Play Integrity/App Attest theo nền tảng.                                                          | Device được đăng ký, nonce được tiêu thụ và attestation được lưu.    |
| FR-M05 | Check-in GPS                        | Gửi session, vị trí, device và integrity proof trong cửa sổ phiên đang mở.                                                                            | `VALID`, `REVIEW` hoặc `REJECTED` cùng lý do.                               |
| FR-M06 | Xem kết quả điểm danh           | Xem attendance hiện tại, lịch sử thay đổi, attempt và ghi chú review.                                                                                  | Dữ liệu lịch sử và trạng thái chuyên cần của sinh viên.                   |
| FR-M07 | Hiển thị trạng thái đánh dấu | Chuyển UI theo Chưa mở, Điểm danh ngay, Đang điểm danh, Đã điểm danh hoặc không đủ điều kiện.                                               | Trạng thái trực quan đồng bộ với kết quả backend.                           |
| FR-M08 | Xử lý lỗi quá tải              | Theo header `Retry-After` của response `503`, tự retry tối đa một lần nếu hợp lệ.                                                                 | Không retry vô hạn; người dùng nhận thông báo rõ ràng.                    |
| FR-M09 | Chế độ kiểm thử/dev            | Hiển thị GPS thô, accuracy, device ID và trạng thái attestation/demo trong môi trường cho phép.                                                      | Thông tin chẩn đoán; không xem là bằng chứng production.                     |
| FR-M10 | Xem và cập nhật hồ sơ          | Xem thông tin học tập, liên hệ và cập nhật các trường được phép trên hồ sơ cá nhân.                                                        | Hồ sơ được lưu qua API người dùng hiện tại.                               |
| FR-M11 | Quên và đặt lại mật khẩu     | Nhận OTP qua email đã xác minh, nhập mã 6 số trong 5 phút, đặt mật khẩu mới và đăng nhập lại.                                                | OTP được gửi có cooldown 60 giây; phiên refresh cũ bị thu hồi.             |
| FR-M12 | Xác minh BLE tại lớp             | Sinh viên quét beacon phiên trong tối đa 2,5 giây song song GPS; gửi bằng chứng BLE nếu có. Cần native build, không hoạt động trong Expo Go.   | Backend xác minh mã phiên, tầng, HMAC, RSSI và kết hợp với GPS/QR theo mode. |

##### 3.1.1.2. Ứng dụng web (Quản trị viên và giảng viên)

Ứng dụng web là kênh giám sát và điều hành của organizer và admin. Màn hình giảng viên tập trung vào học vụ, phiên, attendance và review; màn hình quản trị tập trung vào danh mục, account, thiết bị và audit.

| Mã    | Yêu cầu chức năng                 | Tác nhân                      | Mô tả chi tiết                                                                                                              | Đầu ra                                                                                           |
| ------ | ------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| FR-W01 | Quản lý danh tính và phân quyền | Admin                           | Tạo/cập nhật account, user, role, unit và tag; áp dụng quyền truy cập theo role trung tính.                           | Danh bạ, account, role và audit thay đổi.                                                      |
| FR-W02 | Quản lý Location Registry           | Admin                           | Quản lý campus, building, room, tọa độ tâm, bán kính, trạng thái active và verified.                                | Building/Room có thể dùng cho phiên đã hiệu chuẩn.                                         |
| FR-W03 | Quản lý học vụ                    | Admin/Organizer                 | Quản lý term, course, course section, timetable và enrollment/roster; nạp danh sách sinh viên từ Excel/CSV.             | Danh sách lớp học phần, lịch và sinh viên.                                                  |
| FR-W04 | Tạo và cấu hình phiên            | Organizer/Admin                 | Chọn section/slot, rút tọa độ/radius từ Building, nhập thời gian, tiêu chí participant, BLE mode và RSSI threshold. | Phiên mới, roster record `absent` và job lifecycle.                                           |
| FR-W05 | Theo dõi live attendance             | Organizer/Admin                 | Xem trạng thái, khoảng cách, accuracy, device và attempt theo thời gian thực hoặc polling.                             | Bảng live attendance, thống kê và cảnh báo.                                                  |
| FR-W06 | Duyệt attempt REVIEW                 | Organizer/Admin sở hữu phiên | Xem bằng chứng, duyệt hoặc từ chối attempt, nhập lý do/note, ghi audit và history.                                    | Attendance record được cập nhật; attempt có kết quả phê duyệt.                           |
| FR-W07 | Chỉnh sửa attendance thủ công     | Organizer/Admin được phép   | Cập nhật trạng thái record trong cửa sổ nghiệp vụ với lý do bắt buộc.                                              | Record/history/audit mới và actor thực hiện thay đổi.                                        |
| FR-W08 | Đóng, hủy và chốt phiên         | Organizer/Admin                 | Đóng hoặc hủy session, xem kết quả finalization và lịch sử flush.                                                     | Session closed/cancelled/finalized; record chuyên cần cuối cùng.                               |
| FR-W09 | Quản lý thiết bị tin cậy         | Admin                           | Xem registered device, trust/block và thay thế thiết bị khi cần.                                                          | Trạng thái device và audit thay đổi.                                                          |
| FR-W10 | Báo cáo và xuất dữ liệu         | Organizer/Admin                 | Xem thống kê theo phiên/lớp, biểu đồ chuyên cần và xuất workbook khi chức năng hỗ trợ.                          | Báo cáo hiển thị hoặc file xuất.                                                             |
| FR-W11 | Theo dõi tích hợp                  | Admin                           | Xem integration client, webhook delivery, trạng thái gửi và retry ngoài hệ thống.                                       | Trạng thái webhook và lịch sử thử lại.                                                      |
| FR-W12 | Nạp roster từ tệp                  | Admin                           | Đọc hồ sơ sinh viên, kiểm tra mã sinh viên/email/ngày sinh, tạo hoặc cập nhật tài khoản và ghi danh vào lớp. | Roster được ghi nhận; mã sinh viên trùng bị từ chối và lỗi dữ liệu được báo rõ. |
| FR-W13 | Quản lý hồ sơ cá nhân           | Người dùng đã đăng nhập | Xem/cập nhật trường hồ sơ được phép; email, mã người dùng và role do hệ thống quản lý trên web.            | Hồ sơ của đúng `User.id` được cập nhật.                                                |

##### 3.1.1.3. Hệ thống tích hợp

Hệ thống tích hợp dùng API key tại ranh giới bên ngoài để đồng bộ danh mục và phiên, đồng thời nhận sự kiện webhook sau finalization. Ứng dụng tích hợp không dùng role UI; quyền được kiểm tra theo integration client và API key.

| Mã    | Yêu cầu chức năng           | Mô tả chi tiết                                                                            | Đầu ra                                                                         |
| ------ | ------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| FR-I01 | Đồng bộ đơn vị            | Nhận hoặc cập nhật dữ liệu Unit qua API tích hợp.                                    | Unit được tạo/cập nhật theo external code.                                 |
| FR-I02 | Đồng bộ người dùng        | Nhận hoặc cập nhật user/profile và quan hệ Unit qua API tích hợp.                    | User đồng bộ; mapping role ngoài thực hiện tại adapter.                   |
| FR-I03 | Tạo phiên tích hợp          | Tạo session bằng external ID, thời gian, geofence và danh sách người tham gia.        | Session/internal ID và external ID duy nhất.                                   |
| FR-I04 | Tra cứu phiên và attendance  | Lấy trạng thái session, record chuyên cần và dữ liệu đã final hóa.                | Dữ liệu phiên/record theo quyền integration client.                          |
| FR-I05 | Hủy phiên tích hợp          | Hủy session thông qua external ID và ghi trạng thái cancelled.                          | Session không còn mở; webhook/lịch sử nghiệp vụ được ghi nhận.        |
| FR-I06 | Giao sự kiện webhook          | Tạo outbox trong transaction finalization, ký payload và retry giao dịch.                | Webhook delivered hoặc failed với next attempt và audit.                      |
| FR-I07 | Áp dụng rate limit tích hợp | Kiểm tra API key, trạng thái hoạt động và giới hạn request/phút của từng client. | Request hợp lệ được xử lý; vượt quota bị giới hạn/retry theo policy. |

##### 3.1.1.4. Bộ phận vận hành

Bộ phận vận hành giám sát chất lượng dịch vụ, hiệu năng, sao lưu, phục hồi và phát hành. Phân hệ này chủ yếu thao tác qua health/metrics/alerts, Docker/Compose, GitHub Actions và script backup/restore.

| Mã    | Yêu cầu chức năng            | Mô tả chi tiết                                                                                           | Đầu ra                                                 |
| ------ | -------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| FR-O01 | Kiểm tra health                 | Kiểm tra PostgreSQL, Redis attempt queue, migration, CPU, RAM và trạng thái backlog.                    | HTTP 200 khi ổn; 503/degraded khi lỗi hoặc quá tải. |
| FR-O02 | Thu thập metrics                | Cung cấp Prometheus metrics cho request, queue, worker, batch flush, DB và event loop.                    | Endpoint metrics để Prometheus/Grafana scrape.         |
| FR-O03 | Cảnh báo vận hành            | Phân tích tỷ lệ check-in thất bại, queue, health và trả cảnh báo realtime.                        | Danh sách cảnh báo phục vụ nhân viên vận hành.  |
| FR-O04 | Điều phối worker/API          | Chạy riêng role `api` hoặc `worker`, đồng bộ worker shard và Redis lease/job.                    | API/worker hoạt động theo cấu hình và partition.   |
| FR-O05 | Sao lưu PostgreSQL              | Tạo bản sao lưu, snapshot và kiểm tra tính phục hồi theo lịch.                                     | Tệp backup, log, checksum và kết quả verify.         |
| FR-O06 | Khôi phục PostgreSQL           | Phục hồi dữ liệu từ backup đã xác thực theo runbook.                                               | Cơ sở dữ liệu phục hồi và nhật ký quá trình.  |
| FR-O07 | Xây dựng và phát hành       | Chạy unit/E2E, test dashboard/mobile, build Docker image và workflow CI/CD.                               | CI pass/fail, artifact hoặc image production.           |
| FR-O08 | Chạy benchmark k6               | Khởi động môi trường perf, chạy tải, thu p95/p99, error và queue/backlog.                          | Báo cáo benchmark và biểu đồ đối soát.          |
| FR-O09 | Kiểm tra cấu hình attestation | Rà soát biến môi trường Android/iOS mà không lộ secret hoặc coi cấu hình là nghiệm thu thật. | Danh sách cảnh báo cấu hình/hộp kiểm staging.     |

#### 3.1.2. Yêu cầu phi chức năng và trạng thái xác nhận

| Yêu cầu/đích                 | Hiện trạng xác nhận                                                                                                                                                             |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP `p95 < 250 ms`            | Đạt trong một số kịch bản local có tải giới hạn; không đạt ở mọi mức tải. Chưa phải SLA production                                                               |
| Tải pilot đơn máy            | Khuyến nghị vận hành `80–100 req/s` (4.800–6.000 lượt/phút theo tốc độ nạp danh nghĩa); lượt soak laptop 100 req/s đã chạy nhưng gate flush chính thức FAIL |
| BLE xác minh phòng/tầng       | Có protocol, backend policy và native module Android/iOS trong source; chưa xác nhận native build, radio hoặc độ chính xác phân tầng trên điện thoại thật          |
| Benchmark `150–175 req/s`     | Đã có benchmark local ở 150 và 175 req/s với cấu hình/lượt đo khác; không dùng làm ngưỡng pilot laptop mặc định hoặc cam kết production                       |
| Không mất/ghi trùng dữ liệu | Có queue, retry/flush, idempotency và bài đối soát test; không thể suy rộng thành bảo đảm tuyệt đối khi chưa kiểm tra failure mode trên hạ tầng thật          |
| Redis HA                         | Có cấu hình Sentinel mẫu, chưa xác nhận failover production                                                                                                                  |
| Play Integrity/App Attest        | Có code và checklist; chưa có bằng chứng nghiệm thu trên thiết bị thật/staging                                                                                           |
| Linux-native benchmark           | Có compose/runbook hướng dẫn; số liệu hiện có chủ yếu từ Docker Desktop local                                                                                            |
| Backup/restore                   | Có script và workflow diễn tập trên PostgreSQL tạm; workflow không backup cơ sở dữ liệu production                                                                       |

**Thuộc tính chất lượng cần xét trong thiết kế**

| Thuộc tính          | Giả định kiểm thử/thiết kế                                                                                          | Giới hạn trong báo cáo                                                                                                                        |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hiệu năng           | Request hot path qua Redis và không chờ ghi DB đồng bộ; chế độ laptop đơn máy khuyến nghị `80–100 req/s`. | Soak laptop ở 100 req/s đạt các chỉ số HTTP nhưng không đạt gate hoàn tất flush trong timeout; không phải SLA production.           |
| Khả năng chịu tải | Queue attempt và worker batch, backpressure 503, worker partition và replica theo cấu hình được đo.                | Chỉ có bằng chứng cho workload/máy đã ghi nhận; chưa chứng minh mọi tải, Linux native/production hoặc failure mode Redis/PostgreSQL. |
| Tính sẵn sàng      | Redis Sentinel mẫu, reconciler flush và retry webhook; timeout/lease/healthcheck được thiết kế.                     | Chưa có kết quả failover và khôi phục thực tế đầy đủ để kết luận RPO/RTO production.                                             |
| Toàn vẹn dữ liệu  | Unique key, transaction, queue idempotency, batch upsert và audit/history.                                                | Chưa bảo đảm chống mất dữ liệu tuyệt đối với mọi failure mode của disk/network/power.                                               |
| Bảo mật             | JWT/refresh rotation, RBAC, attestation challenge, secret/config và error code chuẩn.                                    | Nghiệm thu attestation/secret/network thật vẫn cần điện thoại và hạ tầng staging.                                                       |
| Khả năng theo dõi  | Request ID, audit log, Prometheus metrics, Grafana và health endpoint.                                                    | Dashboard/alerting cảnh báo có cấu hình; ngưỡng alert production vẫn cần vận hành xác nhận.                                          |

### 3.2. Thiết kế hệ thống

#### 3.2.1. Kiến trúc ứng dụng

##### 3.2.1.1. Kiến trúc tổng thể theo 4 khối phân hệ triển khai

Kiến trúc hợp nhất được tổ chức thành bốn khối phân hệ triển khai. Luồng dữ liệu chính đi từ thiết bị khách tới Backend API, sau đó tách thành hai nhánh: phản hồi hot-path lưu đệm trong Redis và xử lý bền vững bất đồng bộ do Worker thực hiện.

> Các sơ đồ trong tiểu mục này mô tả Redis polling/write-behind flow (fallback
> hoặc chế độ CDC tắt). Trong CDC mode, API commit attempt/outbox vào PostgreSQL
> trước khi trả HTTP response; Debezium/Kafka và worker tiếp tục xử lý evidence
> theo mục 5.5.2. Không coi các sơ đồ ở đây và CDC flow là hai bước nối tiếp của
> cùng một cấu hình runtime.

**Thiết kế tổng quan theo vấn đề tải:** Khi check-in dồn vào cùng thời điểm, API không ghi đồng bộ nhiều bảng PostgreSQL cho từng request. API xác thực và thẩm định trước, sau đó ghi hot state/attempt vào Redis; worker xử lý attempt theo batch và finalizer ghi attendance vào PostgreSQL theo batch. Rate limit và Backpressure giới hạn lượng việc được nhận, còn metrics và đối soát phân biệt tốc độ phản hồi với tốc độ ghi bền vững. Vì vậy, mục tiêu không phải “nhận vô hạn”, mà là hấp thụ burst trong giới hạn tài nguyên, từ chối có kiểm soát khi backlog vượt ngưỡng và bảo toàn khả năng retry/đối soát.

| Áp lực trong giờ điểm danh                   | Cơ chế trong thiết kế                                                                       | Cải thiện cụ thể và bằng chứng hiện có                                                                                                                                                                    |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Nhiều check-in đến đồng thời                | 3 API replicas; Redis hot path thay cho việc chờ ghi attendance đồng bộ từng request      | Laptop soak `100 req/s × 1800s` ghi nhận HTTP P95/P99 `10.592/25.753 ms`, 0 HTTP errors; đây chỉ là kết quả request path, không chứng minh flush đạt gate.                                         |
| Ghi nhiều bảng theo từng attempt               | Attempt queue, 1 Worker với `WORKER_SHARDS=2`, batch attempt 250; batch final attendance 100 | Lượt kiểm tra 200 req/s × 60s ghi nhận `checkInDatabaseReads=0` theo metric được instrument. Không diễn giải metric này thành tổng số SQL query bằng 0.                                          |
| Worker chậm hơn tốc độ nhận request         | Backpressure ngưỡng 2.000 và trả 503 khi backlog vượt ngưỡng                            | Soak laptop không có 503, nhưng verifier chính thức vẫn timeout khi flush: 4/10 session finalized, buffer còn 108.060. Điều này cho thấy bảo vệ request không đồng nghĩa worker drain đủ nhanh. |
| Cần duy trì tính toàn vẹn sau khi nhận tải | Idempotency, transaction/batch, chỉ dọn buffer sau commit và reconciliation                  | Recheck muộn đạt 180.100 attendance rows, 0 duplicates, buffer 0; tuy nhiên gate chính thức vẫn FAIL do timeout 180 giây.                                                                                  |

```mermaid
flowchart TB
    subgraph C["Khối 1 - Ứng dụng khách / Client & Frontend"]
        direction LR
        M["Mobile App - Sinh viên<br/>GPS / BLE Scanner / Device ID / Attestation"]
        TEACHER_MOBILE["Mobile App - Organizer/Admin<br/>BLE Broadcaster"]
        WEB["Admin Dashboard - Giảng viên / Quản trị viên<br/>Phiên / Roster / Review / Báo cáo"]
        INT["Hệ thống tích hợp<br/>API Key / External ID"]
    end

    subgraph B["Khối 2 - Backend API lõi"]
        direction LR
        GW["Controller / DTO / API Gateway"]
        GUARD["JwtAuthGuard / RolesGuard<br/>Rate Limit / Backpressure"]
        VALID["Validation Engine<br/>Geo / Mock / Timestamp / BLE / QR / Integrity"]
        GW --> GUARD --> VALID
    end

    subgraph W["Khối 3 - Worker & Scheduler nền"]
        direction LR
        SCHED["Job Scheduler / Reconciler"]
        SHARD["Worker Sharding / Redis Lease"]
        FLUSH["Batch Persist / Two-phase Flush"]
        HOOK["Webhook Outbox / Integration"]
        SCHED --> SHARD --> FLUSH
        FLUSH --> HOOK
    end

    subgraph D["Khối 4 - Dữ liệu & Observability"]
        direction LR
        REDIS[("Redis<br/>Buffer / Queue / Cache / Lease")]
        PG[("PostgreSQL<br/>Prisma / Dữ liệu bền vững")]
        PROM["Prometheus"]
        GRAF["Grafana"]
        ALERT["Health / Alerts"]
        REDIS <--> PG
        PROM --> GRAF
        ALERT --> PROM
    end

    M -->|"HTTPS / JWT / GPS / Integrity"| GW
    TEACHER_MOBILE -->|"HTTPS / JWT / yêu cầu token BLE"| GW
    GW -->|"Token BLE theo phiên"| TEACHER_MOBILE
    WEB -->|"HTTPS / REST / JWT"| GW
    INT -->|"API Key / External API"| GW

    VALID -->|"Atomic Lua / HSET / Queue"| REDIS
    VALID -->|"Read context / fallback có kiểm soát"| PG
    REDIS -->|"Consume batch / worker lock"| SHARD
    SHARD -->|"Bulk upsert / history / audit"| PG
    SCHED -->|"Prewarm / flush / reconcile"| REDIS
    FLUSH -->|"Finalized data"| PG
    B -->|"Metrics / health"| PROM
    W -->|"Worker / queue / batch metrics"| PROM
```

**Vai trò và ranh giới giao tiếp của 4 khối**

| Khối phân hệ              | Thành phần chính                                               | Vai trò                                                                                                                   | Ranh giới giao tiếp                                                                                               |
| ---------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1. Ứng dụng khách         | Mobile React Native/Expo và React/Vite; API integration          | Thu thập GPS/attestation; điều hành phiên, review, hồ sơ và báo cáo; đồng bộ danh mục.                       | HTTPS/REST, JWT Bearer, API key, JSON, webhook. Khách không truy cập trực tiếp Redis/PostgreSQL.               |
| 2. Backend API lõi          | NestJS, Fastify, controllers, guards, services, validation engine | Xác thực danh tính, phân quyền, giới hạn lưu lượng, đánh giá vị trí/thời gian/thiết bị và ghi hot-path. | Nhận request, trả `ApiResponse<T>`, đọc/ghi Redis, đọc cơ sở dữ liệu và phát job.                     |
| 3. Worker/Scheduler          | Redis job scheduler, reconciler, sharded worker, webhook worker   | Xử lý queue theo lô, prewarm roster, chốt phiên hai pha, retry và giao sự kiện tích hợp.                         | Thao tác Redis lease/queue, bulk transaction PostgreSQL, webhook HTTP. Hoạt động độc lập khỏi request HTTP. |
| 4. Dữ liệu & Observability | PostgreSQL/Prisma, Redis, Prometheus, Grafana, health/alerts      | Cung cấp dữ liệu bền vững, buffer nóng, metrics, health và cảnh báo vận hành.                                   | Kết nối nội bộ qua repository/Redis client và endpoint `/health`, `/metrics`, `/alerts`.                 |

**Quy trình nghiệp vụ khép kín 6 bước của một phiên**

1. **Chuẩn bị:** Organizer/admin tạo phiên từ section/timetable và Building; hệ thống tạo roster `absent`, cache context và lịch prewarm/finalize.
2. **Mở phiên:** Scheduler nạp roster vào Redis trước giờ mở; Backend công bố phiên `open` trong cửa sổ thời gian hợp lệ.
3. **Sinh viên check-in:** Mobile thu thập GPS, device/attestation và (nếu native BLE khả dụng) quét beacon; guard kiểm tra token, role, device, cooldown và backlog.
4. **Thẩm định:** Validation engine kiểm tra mock, Haversine, accuracy, timestamp, attestation, BLE và QR; policy của phiên quyết định `VALID`, `REVIEW` hoặc `REJECTED`.
5. **Xử lý nền:** Worker ghi attempt/history/integrity/audit theo batch; trạng thái live được giữ trên Redis trong thời gian phiên.
6. **Chốt và giám sát:** Sau review window/scheduler/reconciler, Worker khóa snapshot, bulk upsert PostgreSQL, tạo webhook outbox nếu cần rồi dọn Redis; Prometheus/Grafana theo dõi backlog, latency và lỗi.

**Sơ đồ thực thi check-in: Redis polling/write-behind flow**

```mermaid
flowchart TD
    M["Mobile participant<br/>GPS + device/integrity + BLE nếu native khả dụng + QR tùy chọn"]
    REQ["POST /v0/attendance/check-in"]
    LB["Nginx / load balancer"]
    API["Một trong 3 Backend API"]
    GUARD{"JWT, role, rate limit<br/>và Backpressure cho phép?"}
    STOP["Từ chối request<br/>ví dụ backlog vượt ngưỡng trả 503"]
    CHECK["Kiểm tra session open, roster,<br/>timestamp, device và attestation"]
    POLICY["Đánh giá geofence + BLE + QR<br/>theo policy của phiên"]
    VERDICT["VALID / REVIEW / REJECTED<br/>kèm reasons và evidence"]
    HOT["Redis hot path<br/>attendance buffer + attempt queue"]
    RESP["API trả kết quả đồng bộ"]
    WORKER["1 Worker / 2 shards<br/>đọc attempt queue theo batch"]
    EVIDENCE["PostgreSQL transaction/batch<br/>attempt + history + audit + integrity"]
    FINALIZE["Scheduler / finalizer<br/>claim lease và khóa snapshot buffer"]
    RECORDS["PostgreSQL<br/>bulk upsert attendance + webhook outbox"]
    CLEAR["Sau commit: hoàn tất job<br/>và dọn buffer Redis"]
    OBS["Prometheus / Grafana<br/>latency, outcome, backlog, flush, tài nguyên"]

    M --> REQ --> LB --> API --> GUARD
    GUARD -->|Không| STOP
    GUARD -->|Có| CHECK --> POLICY --> VERDICT --> HOT
    HOT --> RESP --> M
    HOT --> WORKER --> EVIDENCE
    HOT --> FINALIZE --> RECORDS --> CLEAR
    CLEAR --> HOT
    API -. metrics .-> OBS
    WORKER -. metrics .-> OBS
    FINALIZE -. flush metrics .-> OBS
```

**Luồng tải và các thành phần chịu tải trong chế độ máy đơn**

```mermaid
sequenceDiagram
    participant Client as Mobile hoặc k6
    participant LB as Nginx / load-balancer
    participant API as Backend API x3
    participant Redis
    participant Worker as Backend Worker x1
    participant PG as PostgreSQL
    participant Monitor as Prometheus / Grafana

    Client->>LB: REST check-in (HTTPS qua tunnel pilot; HTTP trong perf local)
    LB->>API: HTTP nội bộ, phân phối request
    API->>Redis: Đọc context, kiểm tra backlog, xác thực, cập nhật buffer và enqueue attempt
    API-->>Client: Trả kết quả đồng bộ
    Worker->>Redis: Poll queue, claim batch và lấy lease theo shard
    Worker->>PG: Ghi batch, attempt, history, audit và integrity
    Worker->>Redis: Hoàn tất flush, dọn buffer sau commit
    Monitor->>API: Scrape health và API metrics
    Monitor->>Worker: Scrape worker, queue và batch metrics
```

| Thành phần        | Cấu hình trong perf stack                                              | Vai trò khi chịu tải                                                                          |
| ------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Nginx/load balancer | Một container                                                           | Ingress và phân phối request đến API; client không truy cập Redis/PostgreSQL trực tiếp. |
| Backend API         | 3 replicas; mặc định tối đa 2 CPU/2 GiB mỗi replica                | Xác thực, rate limit/backpressure, GPS/device validation và đường ghi nóng Redis.         |
| Redis               | 1 CPU; container tối đa 512 MiB, `maxmemory=384 MiB`, `noeviction` | Session/roster context, attempt queue, attendance buffer, lease và cache.                       |
| Backend Worker      | 1 replica, 2 CPU/2 GiB; `WORKER_SHARDS=2`                              | Batch consume, retry/reconcile, two-phase flush và ghi bền vững.                              |
| PostgreSQL          | 2 CPU/2 GiB                                                              | Lưu attendance, attempts, history, audit và integrity checks.                                  |
| Prometheus/Grafana  | Một cặp container                                                      | Thu thập health, queue, request latency, flush và resource telemetry.                          |
| k6/load generator   | Chạy cùng laptop trong Laptop Soak                                     | Tạo tải nhưng đồng thời tranh chấp CPU/RAM với API, Worker và datastore.                |

Perf Compose đặt giới hạn container, không phải tài nguyên được giữ chỗ. Trong lượt đo laptop ngày 2026-12-08, Docker Desktop báo 12 CPU và khoảng 8,15 GiB RAM; giới hạn bộ nhớ cộng dồn của các service có thể cao hơn RAM Docker được cấp, nên không suy ra cấu hình này có headroom tương đương máy chủ riêng. Số liệu đo và kết quả gate được ghi tại Chương 5.

**Mô hình tải cần phân biệt:** `req/s` là tốc độ phát request của k6, không phải số sinh viên đồng thời hay tốc độ xử lý bền vững của Worker. Tại mức tải danh nghĩa `100 req/s`, lưu lượng số học là `6.000 request/phút` và `180.000 request/30 phút`; warm-up `40 req/s × 20s` tạo thêm 800 request. Soak dùng 10 session fixture nhưng không đồng nghĩa chỉ có 10 user/VU. API tối ưu thời gian phản hồi bằng cách ghi nóng vào Redis; khả năng hoàn tất của toàn hệ thống còn phụ thuộc Worker drain queue, batch ghi PostgreSQL và finalization. Vì vậy phải đọc riêng HTTP latency, backlog, thời gian flush và số dòng sau đối soát.

##### 3.2.1.2. Cấu trúc phân tầng nội bộ và các cơ chế kỹ thuật cốt lõi

**Tổ chức phân tầng bên trong khối Backend**

| Tầng                               | Thành phần nội bộ                                                                                                                              | Trách nhiệm                                                                                                                                               |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Giao diện lập trình và bảo vệ | `Controller`, `DTO`, `ValidationPipe`, `JwtAuthGuard`, `RolesGuard`, `ThrottlerGuard`, `DeviceRateLimitGuard`, `BackpressureGuard` | Tiếp nhận HTTP; chuẩn hóa input/output; xác thực bearer token; áp dụng role, throttle và backpressure; trả `ApiResponse<T>` hoặc ApiException. |
| Nghiệp vụ và đánh giá rủi ro | `Service`, `GeoService`, mock/location/timestamp/integrity checks, `PolicyLoaderService`, session/roster/review logic                        | Điều phối use case; xác định INSIDE/UNCERTAIN/OUTSIDE; kiểm tra attestation; nạp policy; tính confidence và ra quyết định.                     |
| Truy xuất dữ liệu trừu tượng  | Repository interface/token, Prisma repositories, Redis repositories/stores, Lua scripts và pipeline                                               | Cô lập nghiệp vụ khỏi PostgreSQL/Redis cụ thể; thực thi atomic Redis và transaction Prisma; hỗ trợ mock/in-memory trong test.                    |

**Tóm tắt 9 cơ chế kỹ thuật cốt lõi hợp nhất**

| STT | Giải pháp kỹ thuật                | Vai trò trong kiến trúc                                                                                                               |
| --- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Luồng nóng Redis và hot context    | Giữ session/roster, device claim và attendance buffer để hot path không chờ truy vấn đồng bộ sang PostgreSQL.                  |
| 2   | Hàng đợi attempt bất đồng bộ   | Worker batch lấy attempt từ Redis và ghi history/integrity/audit/record, giảm tải burst cho DB.                                     |
| 3   | Chốt phiên hai pha                  | `BEGIN_SESSION_FLUSH_SCRIPT` khóa/snapshot buffer; sau commit PostgreSQL mới gọi `COMPLETE_SESSION_FLUSH_SCRIPT` để dọn Redis. |
| 4   | Haversine, ranh giới và neo kép    | Haversine phân loại INSIDE/OUTSIDE/UNCERTAIN; vị trí giảng viên hỗ trợ Dual-Anchor ở vùng biên.                               |
| 5   | Chứng thực phần cứng              | Google Play Integrity cho Android, Apple App Attest cho iOS, nonce một lần và counter/replay protection.                              |
| 6   | Academic Core và mô hình sự kiện | Campus/Building/Room, term/course/section/timetable/roster liên kết phiên và attendance bằng dữ liệu quan hệ.                    |
| 7   | Phân quyền trung tính và RBAC     | Role `admin`, `organizer`, `participant`; JWT payload mang `User.id`, còn `Account.id` dùng trong xác thực tài khoản.    |
| 8   | Đa nền tảng khách                 | Expo Mobile thu thập GPS và attestation; React/Vite Dashboard điều hành phiên, review, báo cáo và tích hợp.                   |
| 9   | Tự động hóa vận hành            | Docker/GitHub Actions, worker role, Prometheus/Grafana, health/alerts, backup/restore và benchmark k6.                                  |

**Ma trận hợp nhất V2.5**

| Tầng                 | Năng lực hợp nhất                                                                      | Trạng thái hiện tại                                                                        | Bằng chứng theo mã nguồn                                             |
| --------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Redis hot path        | Session/roster buffer, chống trùng thiết bị, Haversine cache và thao tác nguyên tử | Đã triển khai                                                                               | Lua scripts trong Redis record/check-in store                            |
| Asynchronous pipeline | Attempt staging, batch worker và queue idempotent                                         | Đã triển khai                                                                               | `RedisAttendanceCheckInStore`, worker và unique `queueId/sourceKey` |
| Lua two-phase flush   | Khóa buffer, snapshot, bulk upsert PostgreSQL, complete/dọn Redis                        | Đã triển khai                                                                               | `BEGIN_SESSION_FLUSH_SCRIPT`, `COMPLETE_SESSION_FLUSH_SCRIPT`        |
| Geofence/Dual-Anchor  | INSIDE/UNCERTAIN/OUTSIDE, accuracy, timestamp, vị trí giảng viên                       | Đã triển khai                                                                               | `GeoService`, location/mock/timestamp checks, lecturer verification    |
| Hardware attestation  | Google Play Integrity và Apple App Attest                                                 | Android có verifier; iOS có luồng/native verifier nhưng chưa nghiệm thu thiết bị thật | Device attestation/verifier, challenge và staging checklist             |
| Academic core         | Campus → Building → Room, course/section/timetable/roster                                | Đã triển khai                                                                               | `LocationRegistry`, academic/session services và Prisma models        |
| Auth/RBAC             | JWT `User.id`, refresh rotation, role và ownership guard                                | Đã triển khai                                                                               | Auth, account/refresh, guard và RBAC modules                            |
| Mobile/Admin          | Expo client, React/Vite dashboard, polling/review/export                                   | Mobile check-in/profile và các route dashboard đang chạy đã có; router phụ chưa mount | Entry `main.tsx` → `App.tsx`, Expo routes và các API tương ứng |
| DevOps                | Docker, Nginx, CI, Prometheus/Grafana, backup/restore                                      | Có cấu hình và workflow; chưa nghiệm thu production                                      | Compose, monitoring, scripts và GitHub Actions                          |

Ma trận này mô tả trạng thái mã nguồn, không suy ra mọi deliverable đã production-ready. Cụ thể, Redis HA/Sentinel, Linux-native benchmark, attestation thiết bị thật và sizing production vẫn cần test thêm.

##### 3.2.1.3. Luồng xử lý chi tiết một lượt điểm danh và mô hình chấm điểm tin cậy

**Cấu trúc gói tin đầu vào và trình tự xử lý 8 bước**

Gói tin check-in được mobile gửi đến Backend gồm session, vị trí, thiết bị và chứng thực:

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

**Trình tự xử lý 8 bước**

1. `JwtAuthGuard` xác thực bearer access token, `RolesGuard` yêu cầu `participant`, guard rate limit kiểm tra bucket account/device và `BackpressureGuard` kiểm tra queue.
2. API đọc Redis pipeline: session context, lecturer anchor mới nhất, device trust, marker roster-warmed và với iOS là App Attest public key/counter cache.
3. API kiểm tra session tồn tại và đang mở trong `openAt..closeAt`; GPS timestamp quá cũ hoặc lệch tương lai trả lỗi `INVALID_LOCATION_TIMESTAMP`.
4. `AttemptCheck` ghi nhận lần thử và trả cờ quá số lần; `AttendanceRecord` buffer được kiểm tra để xác nhận user thuộc roster và chưa có mặt.
5. Backend kiểm tra trạng thái device (`TRUSTED`, `UNVERIFIED`, `BLOCKED`), device reuse trong session, challenge nonce và attestation provider. Nonce được consume một lần; Apple assertion counter phải tăng.
6. Validation engine kiểm tra mock flag, geofence, accuracy và vị trí giảng viên. Rooted/emulator theo verdict, device blocked, duplicate device và platform không hỗ trợ có thể bị từ chối trực tiếp.
7. Với kết quả không bị hard reject, hệ thống tính validation status, xét trust/attestation, QR override hợp lệ và tạo kết quả `VALID` hoặc `REVIEW`. Attendance record/attempt được cập nhật theo đường Redis/transaction tương ứng và metrics outcome được tăng.
8. Worker ghi attempt/history/integrity/audit theo batch; finalizer sau review window mới chốt buffer attendance.

Một số nhánh cache miss có fallback được đếm bằng `attendance_checkin_db_reads_total`; một số nhánh context không có cache sẽ fail-closed. Vì vậy số `0` trong benchmark chỉ xác nhận các fallback được instrument không chạy trong workload fixture đã pre-warm; nó không chứng minh mọi nhánh nghiệp vụ hay mọi SQL của ứng dụng không truy vấn DB.

**Mô hình chấm điểm tin cậy (`PolicyLoaderService`)**

`PolicyLoaderService` đọc JSONC tại `ATTENDANCE_POLICY_PATH` khi NestJS khởi động. Nếu không cấu hình đường dẫn, service dùng policy mặc định. JSONC cho phép comment/trailing comma; schema được kiểm tra chặt và ứng dụng fail-fast khi cấu hình sai kiểu, thiếu trường bắt buộc hoặc tổng trọng số không bằng 100.

Policy mặc định cho phần scoring:

| Thành phần         |    Trọng số |
| -------------------- | ------------: |
| Location             |            40 |
| Mock-location signal |            25 |
| Device integrity     |            35 |
| **Tổng**      | **100** |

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

##### 3.2.1.4. Cơ chế điều tiết tải, phân vùng xử lý nền và giám sát hiệu năng

**Điều tiết quá tải (`BackpressureGuard`)**

Backpressure được thiết kế theo ngưỡng queue backlog `2.000` (có thể cấu hình qua biến môi trường), cache độ dài queue 500 ms và trả 503 khi backlog vượt ngưỡng. `Retry-After: 5` hướng dẫn client thời điểm thử lại; client chỉ tự retry một lần.

**Phân vùng tiến trình nền (`Worker Sharding`)**

Worker shard dùng phần dư session ID để phân công nhóm khóa. Cấu hình vận hành được chọn là `WORKER_SHARDS=2`; mức `1` là cấu hình đối chứng/rollback đã được benchmark. Trước khi đổi shard phải drain queue và dừng đồng bộ API/Worker, sau đó theo dõi queue, batch duration và lỗi flush.

**Giám sát vòng lặp sự kiện (`MonitoringService`)**

`MonitoringService` quan sát độ trễ Event Loop theo phân vị p95/p99 và utilization thông qua `perf_hooks`. Chỉ số này phát hiện CPU/event-loop contention sớm, nhưng kết luận nguyên nhân cụ thể phải đối chiếu HTTP latency, CPU, Redis, PostgreSQL, queue backlog và batch duration.

#### 3.2.2. Sơ đồ Use case

##### 3.2.2.1. Use case theo vai trò

| Vai trò           | Use case chính                                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `participant`    | Đăng nhập, xem phiên/lịch được phân công, xác thực thiết bị, check-in GPS/BLE/QR, tra cứu lịch sử và thông báo cá nhân               |
| `organizer`      | Tạo và quản lý phiên của mình, phát beacon BLE trên mobile, xem roster/live attendance, duyệt attempt và điều chỉnh trạng thái điểm danh |
| `admin`          | Quản lý tài khoản/người dùng, học vụ, đơn vị/thẻ, địa điểm, thiết bị và phiên trên toàn hệ thống; có thể phát beacon BLE       |
| Integration client | Đồng bộ đơn vị/người dùng; tạo, tra cứu, hủy phiên và nhận webhook theo API key                                                             |

RBAC nội bộ dùng role trung tính; ánh xạ từ hệ thống bên ngoài cần được thực hiện tại ranh giới tích hợp. JWT mang định danh `User.id` cho nghiệp vụ; `Account.id` dùng cho tài khoản/xác thực và không thay thế `User.id`.

```mermaid
flowchart LR
    participant["Participant"]
    organizer["Organizer"]
    admin["Admin"]
    integration["Hệ thống học vụ bên ngoài"]

    subgraph system["GPS Attendance"]
        direction TB
        auth(["Đăng nhập, làm mới và đăng xuất"])
        profile(["Xem/cập nhật hồ sơ"])
        assignedSessions(["Xem lịch và phiên được phân công"])
        checkIn(["Check-in GPS, quét BLE và QR động"])
        deviceAttestation(["Đăng ký/xác thực thiết bị"])
        history(["Tra cứu lịch sử, tổng quan và sự kiện"])
        notifications(["Xem thông báo điểm danh"])

        sessionManagement(["Tạo, sửa, đóng và hủy phiên"])
        sessionMonitoring(["Xem roster, chi tiết và live attendance"])
        review(["Duyệt attempt và điều chỉnh attendance"])
        qrLocation(["Tạo QR động, xác minh vị trí organizer"])
        bleBeacon(["Phát beacon BLE xoay vòng cho phiên"])
        analyticsExport(["Xem analytics và xuất báo cáo"])
        deviceTrust(["Quản lý thiết bị tin cậy"])

        teachingData(["Xem lớp được phân công và roster"])
        academicAdmin(["Quản lý học phần, lớp, roster và thời khóa biểu"])
        organizationAdmin(["Quản lý đơn vị và thẻ"])
        locationLookup(["Tra cứu campus, building và room"])
        locationAdmin(["Quản lý building và room"])
        userAdmin(["Quản lý tài khoản và người dùng"])

        integrationApi(["Đồng bộ unit/user; tạo, tra cứu, hủy phiên<br/>và lấy attendance records"])
    end

    participant --- auth
    participant --- profile
    participant --- assignedSessions
    participant --- checkIn
    participant --- deviceAttestation
    participant --- history
    participant --- notifications

    organizer --- auth
    organizer --- profile
    organizer --- sessionManagement
    organizer --- sessionMonitoring
    organizer --- review
    organizer --- qrLocation
    organizer --- bleBeacon
    organizer --- analyticsExport
    organizer --- deviceTrust
    organizer --- teachingData
    organizer --- locationLookup

    admin --- auth
    admin --- profile
    admin --- sessionManagement
    admin --- sessionMonitoring
    admin --- review
    admin --- qrLocation
    admin --- bleBeacon
    admin --- analyticsExport
    admin --- deviceTrust
    admin --- teachingData
    admin --- academicAdmin
    admin --- organizationAdmin
    admin --- locationLookup
    admin --- locationAdmin
    admin --- userAdmin

    integration --- integrationApi
```

##### UC-01: Tạo phiên điểm danh

| Hạng mục         | Đặc tả                                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tác nhân chính  | Organizer hoặc Admin                                                                                                                                                                            |
| Tiền điều kiện | Đăng nhập, thuộc course section được phép, Building/Room đã được hiệu chuẩn                                                                                                       |
| Luồng chính      | Chọn section/slot → hệ thống tải tọa độ/radius từ Location Registry → nhập thời gian, policy và BLE mode/threshold → tạo session/roster → pre-warm Redis và lập lịch finalize |
| Ngoại lệ         | Section không tồn tại, không thuộc quyền, tọa độ chưa verified, thời gian không hợp lệ, import roster lỗi                                                                         |
| Hậu điều kiện  | Session ở trạng thái hợp lệ, roster/context sẵn sàng và job lifecycle được ghi nhận                                                                                                  |

##### UC-02: Sinh viên check-in GPS

| Hạng mục         | Đặc tả                                                                                                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tác nhân chính  | Participant                                                                                                                                                                                                                        |
| Tiền điều kiện | Phiên đang mở, sinh viên thuộc roster, có JWT, GPS/permission và device attestation khi bắt buộc                                                                                                                          |
| Luồng chính      | Thu GPS và quét BLE song song → gửi GPS/device/attestation/bleEvidence/QR nếu có → guard xác thực → kiểm tra timestamp/roster/rate limit/device → áp dụng geofence và BLE policy → ghi Redis/queue → trả verdict |
| Ngoại lệ         | Phiên đóng/không tồn tại, cache thiếu, mock, outside, GPS cũ, duplicate device, nonce replay, BLE sai tầng/token/RSSI, BLE không khả dụng, attempt quá giới hạn, queue 503                                          |
| Hậu điều kiện  | `VALID` tạo/cập nhật present; `REVIEW` chờ xử lý; `REJECTED` giữ lý do; worker persist attempt/evidence bất đồng bộ                                                                                              |

##### UC-03: Duyệt trường hợp REVIEW

| Hạng mục         | Đặc tả                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tác nhân chính  | Organizer sở hữu phiên hoặc Admin                                                                                                            |
| Tiền điều kiện | Attempt ở trạng thái REVIEW, phiên chưa chốt hoặc trong cửa sổ cho phép review                                                         |
| Luồng chính      | Xem GPS/accuracy/device/reason → chọn APPROVED hoặc REJECTED → nhập ghi chú 3–500 ký tự → transaction cập nhật attempt/history/audit |
| Ngoại lệ         | Không có quyền, attempt không tồn tại, phiên đã finalize, lý do/note không hợp lệ                                                   |
| Hậu điều kiện  | APPROVED cập nhật record present theo luồng flush/transaction tương ứng; REJECTED giữ absent và ghi lý do                               |

##### UC-04: Chốt phiên (Finalization)

| Hạng mục         | Đặc tả                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tác nhân chính  | Job scheduler/worker hoặc organizer đóng sớm                                                                                                       |
| Tiền điều kiện | Phiên đóng, review window đủ điều kiện hoặc được quy trình chốt cho phép                                                                |
| Luồng chính      | Claim job có lease → khóa buffer → snapshot → bulk upsert AttendanceRecord theo batch → tạo webhook/outbox nếu cần → complete và dọn Redis |
| Ngoại lệ         | Redis/PostgreSQL timeout, lease hết, session đã finalized, bulk upsert lỗi                                                                         |
| Hậu điều kiện  | Phiên finalized, record PostgreSQL toàn vẹn, buffer rỗng và webhook có thể retry idempotent                                                     |

##### UC-05: Nạp danh sách sinh viên vào lớp học phần

| Hạng mục         | Đặc tả                                                                                                                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tác nhân chính  | Admin                                                                                                                                                                                                                                                               |
| Tiền điều kiện | Admin đã đăng nhập; lớp học phần tồn tại; tệp `.xlsx`, `.xls` hoặc `.csv` có các trường bắt buộc và nằm trong giới hạn kích thước.                                                                                                   |
| Luồng chính      | Tải file mẫu → chọn lớp và tệp → kiểm tra mã sinh viên, họ tên, ngày sinh, email → xem trước → gửi import → server kiểm tra trùng MSSV, role, username và sức chứa → tạo/cập nhật `User`/`Account` và ghi danh trong transaction. |
| Quy tắc dữ liệu | MSSV được chuẩn hóa chữ hoa; nếu thiếu username thì dùng MSSV; nếu thiếu email thì dùng `<MSSV>@dlu.edu.vn`. Theo luồng upload hồ sơ, mật khẩu tài khoản mới và tài khoản hiện có được đồng bộ về MSSV.                         |
| Ngoại lệ         | MSSV trùng trong file/request, username xung đột, hồ sơ thiếu thông tin, tài khoản không phải participant hoặc vượt sức chứa lớp; lỗi được trả về theo nhóm mã để xử lý.                                                               |
| Hậu điều kiện  | Sinh viên hợp lệ được tạo/cập nhật và ghi danh; sinh viên đã ghi danh không bị tạo enrollment trùng; danh sách bị từ chối/còn vượt sức chứa được báo lại.                                                                            |

##### UC-06: Xem và cập nhật hồ sơ cá nhân

| Hạng mục          | Đặc tả                                                                                                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tác nhân chính   | Người dùng đã đăng nhập (participant, organizer hoặc admin)                                                                                                                                              |
| Tiền điều kiện  | Access token hợp lệ; API xác định đúng `User.id` từ JWT.                                                                                                                                                |
| Luồng chính       | Mở hồ sơ → tải `GET /v0/users/me` → cập nhật thông tin qua `PATCH /v0/users/me`; email đổi riêng qua request mã xác minh và xác nhận mã.                                                    |
| Quy tắc giao diện | Giới tính chọn `Nam`, `Nữ`, `LGBT`; hình thức đào tạo chọn `Chính Quy`, `Không chính quy`, `Hợp đồng`; trường ngày vào công tác chỉ hiển thị cho nhân sự.                  |
| Ngoại lệ          | Token hết hạn, dữ liệu ngày/email không hợp lệ, email đã được sử dụng, mã xác minh sai/hết hạn hoặc user không còn tồn tại; giao diện báo lỗi và không hiển thị thành công giả. |
| Hậu điều kiện   | Hồ sơ đúng người dùng được cập nhật; email chỉ đổi sau khi mã gửi đến địa chỉ mới được xác minh. Mã người dùng/role vẫn do hệ thống quản lý.                                  |

##### UC-07: Phát và xác minh beacon BLE theo tầng

| Hạng mục             | Đặc tả                                                                                                                                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tác nhân chính      | Organizer/Admin phát beacon; Participant quét beacon khi check-in                                                                                                                                                                                        |
| Tiền điều kiện     | Phiên đang mở, gắn phòng có tầng dạng số, BLE không bị `DISABLED`; app cài native development/release build có module BLE                                                                                                                   |
| Luồng phát           | Organizer mở màn hình BLE → app gọi `GET /v0/attendance-sessions/:sessionId/ble-beacon-token` → backend kiểm tra quyền sở hữu/role và trạng thái phiên → cấp token HMAC theo cửa sổ 30 giây → app phát và refresh khoảng 25 giây |
| Luồng quét           | Participant bấm check-in → GPS và BLE scan chạy song song tối đa 2,5 giây → app chọn beacon có RSSI mạnh nhất khớp session → gửi `bleEvidence` kèm check-in                                                                              |
| Quy tắc quyết định | Backend kiểm tra session short ID, tầng, rolling token và RSSI threshold. `OPTIONAL` giữ GPS làm luồng chính; `REQUIRED` có thể chuyển trường hợp đủ điều kiện sang `REVIEW`; QR chỉ override ở các nhánh policy cho phép     |
| Ngoại lệ/giới hạn  | Expo Go không chứa module BLE riêng; mất permission/Bluetooth hoặc app hiện tại chưa có module được ghi nhận là không có evidence. RSSI là heuristic, không chứng minh tuyệt đối vị trí/tầng                                      |
| Hậu điều kiện      | Assessment được lưu ở `AttendanceAttempt.metadata.ble` và audit; Dashboard hiển thị trạng thái, RSSI và tầng để đối soát                                                                                                                |

#### 3.2.3. Cơ sở dữ liệu

Thiết kế cơ sở dữ liệu quan hệ được tổ chức xung quanh ba trục: định danh/học vụ, phiên và lượt điểm danh, cùng các dữ liệu kiểm toán/tích hợp. PostgreSQL là nguồn dữ liệu bền vững; Redis chỉ giữ context nóng, queue, cache và lease, không thay thế ràng buộc duy nhất và transaction trong cơ sở dữ liệu.

##### 3.2.3.1. Nhóm thực thể chính

Prisma schema hiện có **33 models** (bao gồm `AttendanceCheckInOutbox`, `DeviceTrustDelegationRequest`, `OutboxEvent`, `ProcessedEvent`); cùng với bảng `session_qr_challenges` (do migration/raw query quản lý ngoài Prisma models) và `_prisma_migrations`, cơ sở dữ liệu PostgreSQL hiện có **48 migrations** trong `server/attendance/prisma/migrations`. Các bảng nghiệp vụ chính được nhóm như sau:

| Nhóm                     | Models/bảng                                                                                                                     |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Định danh và tổ chức | `Account`, `RefreshSession`, `User`, `Unit`, `Tag`, `UserTag`                                                        |
| Tích hợp                | `IntegrationClient`, `WebhookDelivery`                                                                                       |
| Địa điểm              | `Campus`, `Building`, `Room`                                                                                               |
| Học vụ                  | `AcademicTerm`, `Course`, `CourseSection`, `CourseSectionLecturer`, `ClassEnrollment`, `TimetableSlot`               |
| Điểm danh               | `AttendanceSession`, `AttendanceRecord`, `AttendanceAttempt`, `AttendanceHistoryEvent`, `LecturerLocationVerification` |
| Thông báo               | `Notification`, `UserNotificationState`, `PushToken`                                                                       |
| Thiết bị và toàn vẹn | `RegisteredDevice`, `DeviceBindingRequest`, `DeviceIntegrityCheck`                                                         |
| Kiểm toán               | `AuditLog`                                                                                                                     |
| Challenge QR              | `session_qr_challenges` (migration/raw-query managed)                                                                          |

##### 3.2.3.2. Danh mục model và trách nhiệm

| Model/bảng                                                            | Dữ liệu tiêu biểu                                                                                                     | Quan hệ/ràng buộc nghiệp vụ                                                                                                                                                 |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Account` / `accounts`                                             | username, password hash, Google subject tùy chọn, trạng thái active/locked/disabled                                   | Một account gắn một `User`; username/Google subject unique; refresh sessions bị cascade khi account bị xóa                                                               |
| `RefreshSession` / `refresh_sessions`                              | token hash, JTI, family ID, hết hạn, revoked, replaced-by                                                               | Hash token không lưu raw; unique token hash/JTI và chuỗi rotation chống replay                                                                                              |
| `User` / `users`                                                   | code, role, fullname, email, phone, ngày sinh, gender, address, program, cohort, study mode, workStartDate               | `code` unique; gốc quan hệ cho attendance, account, enrollment, device, notifications, audit; `workStartDate` là chuỗi ngày                                             |
| `Unit` / `units`                                                   | name, level, parent, externalCode                                                                                         | Cây tổ chức tự tham chiếu; externalCode unique để đồng bộ ngoài                                                                                                       |
| `Tag` / `tags` và `UserTag` / `user_tags`                     | nhãn, owner và quan hệ user-tag                                                                                        | Bảng nối composite key `(tagId,userId)`                                                                                                                                      |
| `IntegrationClient` / `integration_clients`                        | API key hash, webhook URL/secret, limit, active                                                                           | Chủ sở hữu phiên tích hợp và webhook; không lưu API key dạng rõ                                                                                                       |
| `Campus` / `campuses`                                              | code, name                                                                                                                | Một campus có nhiều buildings                                                                                                                                                 |
| `Building` / `buildings`                                           | campus, tọa độ, radius, accuracy threshold, lecturer radius, verified/status                                           | Tọa độ được quản lý tập trung; `verified` và `ACTIVE` là điều kiện cho sử dụng                                                                               |
| `Room` / `rooms`                                                   | mã/tên, tầng, building, trạng thái, tọa độ tùy chọn                                                             | Có thể gắn course section, timetable slot và attendance session; BLE dùng tầng dạng số trong Room; thao tác registry chỉ cho gắn với địa điểm loại `BUILDING` |
| `AcademicTerm` / `academic_terms`                                  | năm học, học kỳ, ngày bắt đầu/kết thúc                                                                          | Unique `(academicYear, semester)`                                                                                                                                              |
| `Course` / `courses`                                               | code, tên, credits, unit, active                                                                                         | Một course có nhiều course sections                                                                                                                                           |
| `CourseSection` / `course_sections`                                | mã lớp, course, term, lecturer, room, capacity, ủy quyền duyệt thiết bị                                            | Unique `(termId, code)`; cha của enrollment/timetable/session/delegation                                                                                                      |
| `CourseSectionLecturer` / `course_section_lecturers`               | courseSectionId, lecturerId                                                                                               | Bảng nối phân công nhiều giảng viên cho một lớp học phần                                                                                                              |
| `ClassEnrollment` / `class_enrollments`                            | section, user, status active/withdrawn/completed                                                                          | Composite key `(courseSectionId,userId)`; tạo roster session                                                                                                                  |
| `TimetableSlot` / `timetable_slots`                                | ngày trong tuần/ngày cụ thể, start/end minute, room                                                                  | Thuộc course section; session có thể tham chiếu slot                                                                                                                         |
| `AttendanceSession` / `attendance_sessions`                        | creator, thời gian, status, tọa độ/radius, criteria, BLE mode/RSSI threshold, building/room/section/slot, finalizedAt | Integration uniqueness `(integrationClientId,externalId)`; là aggregate gắn record, attempt, history, integrity, QR, BLE token và outbox                                    |
| `AttendanceRecord` / `attendance_records`                          | status absent/present/late/excused, check-in GPS, device, distance, updater                                               | Unique `(sessionId,userId)`; status không có `review`                                                                                                                      |
| `AttendanceAttempt` / `attendance_attempts`                        | payload GPS, distance, device, mock, result, reasons, review actor/note, JSONB metadata (gồm BLE evidence/assessment)    | Một request/thử kiểm tra; queueId unique; có thể được review và liên kết event                                                                                        |
| `AttendanceHistoryEvent` / `attendance_history_events`             | loại event, status/result, reason/note, subject/actor/sourceKey                                                          | Lịch sử theo session/user; sourceKey unique hỗ trợ idempotency                                                                                                               |
| `LecturerLocationVerification` / `lecturer_location_verifications` | lecturer GPS, accuracy, client/server time, distance, PASS/WARNING                                                        | Anchor phụ theo session, được dùng cho Dual-Anchor                                                                                                                          |
| `RegisteredDevice` / `registered_devices`                          | user/device/platform/model, trust status, `trustedPermanentlyAt`, trustedException*, App Attest key/counter, blockedAt  | Unique `(userId,deviceId)`; trust `UNVERIFIED/TRUSTED/BLOCKED`; hỗ trợ duyệt vĩnh viễn và ngoại lệ một lần                                                         |
| `DeviceBindingRequest` / `device_binding_requests`                 | userId, pendingUserId, old/new deviceId, status, reviewer, note                                                           | Quản lý yêu cầu đổi/gắn thiết bị chờ admin hoặc giảng viên được ủy quyền duyệt                                                                                |
| `DeviceIntegrityCheck` / `device_integrity_checks`                 | provider, verdict, reasons, checkedAt                                                                                     | Gắn user và tùy chọn device/session; sourceKey unique                                                                                                                        |
| `Notification` / `notifications`                                   | type/title/message, session, creator                                                                                      | Một notification có nhiều user delivery states                                                                                                                                |
| `UserNotificationState` / `user_notification_states`               | recipient, readAt, deliveredAt                                                                                            | Composite key `(notificationId,userId)`                                                                                                                                        |
| `PushToken` / `push_tokens`                                        | token, platform, device                                                                                                   | Push token unique; thuộc user                                                                                                                                                   |
| `AuditLog` / `audit_logs`                                          | actor, action, entity type/id, JSON metadata, requestId                                                                   | Audit actor nullable để bảo toàn log nếu actor bị xóa; sourceKey unique                                                                                                   |
| `WebhookDelivery` / `webhook_deliveries`                           | event ID/type, payload, retry count, next attempt, status/result                                                          | Unique event ID và `(client,session,eventType)`; index status/nextAttemptAt cho worker                                                                                        |
| `session_qr_challenges`                                              | challenge/QR/session metadata theo migration                                                                              | Không phải Prisma model; truy cập bằng migration/raw query                                                                                                                   |

##### 3.2.3.3. Trạng thái và ràng buộc quan trọng

| Enum                        | Giá trị                                                   | Vai trò                                                                 |
| --------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------ |
| `Role`                    | `admin`, `organizer`, `participant`                   | Phân quyền nội bộ                                                    |
| `SessionStatus`           | `draft`, `pending`, `open`, `closed`, `cancelled` | Vòng đời phiên                                                       |
| `AttendanceStatus`        | `absent`, `present`, `late`, `excused`              | Trạng thái bền vững của record                                      |
| `AttendanceAttemptResult` | `APPROVED`, `REVIEW`, `REJECTED`                      | Kết quả từng lần thử; không đồng nhất với `AttendanceStatus` |
| `DeviceTrustStatus`       | `UNVERIFIED`, `TRUSTED`, `BLOCKED`                    | Chính sách trust thiết bị                                            |
| `WebhookDeliveryStatus`   | `pending`, `delivered`, `failed`                      | Trạng thái giao webhook                                                |
| `EnrollmentStatus`        | `active`, `withdrawn`, `completed`                    | Trạng thái roster                                                      |

Các điểm thiết kế:

- Building thuộc Campus; Room được quản lý theo Building. Building lưu tọa độ tâm, bán kính, trạng thái active và verified; phiên có thể lưu snapshot vị trí/bán kính đã chọn. Service của Location Registry từ chối gắn Room vào địa điểm không phải `BUILDING`; `buildingId` vẫn nullable trong schema để tương thích dữ liệu cũ.
- Học vụ tổ chức theo Course, AcademicTerm, CourseSection, TimetableSlot và ClassEnrollment (roster).
- Attendance record duy nhất theo `@@unique([sessionId, userId])`.
- `AttendanceAttempt` lưu kết quả kiểm tra; `AttendanceHistoryEvent` và `AuditLog` cung cấp lịch sử nghiệp vụ và truy vết.
- `REVIEW` là kết quả/attempt cần xử lý, không phải một trạng thái attendance record độc lập.
- Cấu hình xác minh BLE nằm trên `AttendanceSession`: `bleVerificationMode` là chuỗi `DISABLED | OPTIONAL | REQUIRED` (không phải PostgreSQL enum), mặc định `OPTIONAL`; `bleRssiThreshold` là số nguyên dBm, mặc định `-80`. Tầng lấy từ `Room.floor` và cần parse được trong khoảng `-5..120`.
- Không thêm bảng cho BLE. `AttendanceAttempt.metadata` JSONB giữ assessment, ví dụ:
  `ble: { mode, status, reason, bluetoothEnabled, detected, expectedFloor, detectedFloor, rssi, rssiThreshold, sessionShortIdValid, rollingTokenValid, scanDurationMs, advertisementType }`.
  Đây là bằng chứng kiểm toán/phân tích, không phải trạng thái attendance riêng. Session context đã có cấu hình/Room để check-in đánh giá BLE mà không thêm một lần đọc DB chỉ dành cho BLE.

Quy tắc dữ liệu học vụ yêu cầu mỗi địa điểm loại `BUILDING` có đủ 10 phòng, mã theo dạng
`<buildingCode>.1` đến `<buildingCode>.10` (ví dụ `A27.1`, `A27.2`). Danh sách
phòng và thời khóa biểu phải được nạp từ nguồn học vụ; không suy ra phòng từ tệp
tọa độ. Đây là quy tắc kiểm tra dữ liệu đầu vào, không phải constraint số lượng
trong Prisma schema. Import roster cũng chuẩn hóa MSSV chữ hoa và từ chối mã
trùng trong cùng một tệp/request; `User.code` cùng enrollment unique key là
các ràng buộc bổ sung ở database.

##### 3.2.3.4. Quan hệ dữ liệu chính

ERD dưới đây tổng hợp các bảng cốt lõi trong PostgreSQL (schema hiện đã mở rộng lên **33 model Prisma**, cộng bảng `session_qr_challenges` tạo bằng migration SQL). Dữ liệu tạm trong Redis không phải bảng quan hệ nên không nằm trong sơ đồ.

```mermaid
erDiagram
    USER ||--o| ACCOUNT : has
    ACCOUNT ||--o{ REFRESH_SESSION : owns
    REFRESH_SESSION o|--o| REFRESH_SESSION : rotates_to

    UNIT o|--o{ USER : organizes
    UNIT o|--o{ UNIT : parent_of
    UNIT o|--o{ COURSE : owns
    TAG ||--o{ USER_TAG : groups
    USER ||--o{ USER_TAG : receives

    CAMPUS ||--o{ BUILDING : contains
    BUILDING o|--o{ ROOM : contains
    COURSE ||--o{ COURSE_SECTION : offers
    ACADEMIC_TERM ||--o{ COURSE_SECTION : schedules
    USER o|--o{ COURSE_SECTION : teaches
    ROOM o|--o{ COURSE_SECTION : assigned_to
    COURSE_SECTION ||--o{ CLASS_ENROLLMENT : has
    USER ||--o{ CLASS_ENROLLMENT : enrolls
    COURSE_SECTION ||--o{ TIMETABLE_SLOT : has
    ROOM o|--o{ TIMETABLE_SLOT : hosts

    USER ||--o{ ATTENDANCE_SESSION : creates
    INTEGRATION_CLIENT o|--o{ ATTENDANCE_SESSION : creates
    COURSE_SECTION o|--o{ ATTENDANCE_SESSION : instantiates
    BUILDING o|--o{ ATTENDANCE_SESSION : locates
    ROOM o|--o{ ATTENDANCE_SESSION : uses
    TIMETABLE_SLOT o|--o{ ATTENDANCE_SESSION : follows
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_RECORD : records
    USER ||--o{ ATTENDANCE_RECORD : attends
    USER o|--o{ ATTENDANCE_RECORD : updates
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_ATTEMPT : receives
    USER ||--o{ ATTENDANCE_ATTEMPT : attempts
    USER o|--o{ ATTENDANCE_ATTEMPT : reviews
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_HISTORY_EVENT : records
    USER ||--o{ ATTENDANCE_HISTORY_EVENT : is_subject
    USER o|--o{ ATTENDANCE_HISTORY_EVENT : acts
    ATTENDANCE_ATTEMPT o|--o{ ATTENDANCE_HISTORY_EVENT : explains
    ATTENDANCE_SESSION ||--o{ LECTURER_LOCATION_VERIFICATION : anchors
    USER ||--o{ LECTURER_LOCATION_VERIFICATION : verifies_location

    ATTENDANCE_SESSION ||--o{ SESSION_QR_CHALLENGE : issues
    USER ||--o{ SESSION_QR_CHALLENGE : issues
    SESSION_QR_CHALLENGE o|--o{ ATTENDANCE_ATTEMPT : validates

    USER ||--o{ REGISTERED_DEVICE : owns
    USER ||--o{ DEVICE_INTEGRITY_CHECK : undergoes
    REGISTERED_DEVICE o|--o{ DEVICE_INTEGRITY_CHECK : is_checked
    ATTENDANCE_SESSION o|--o{ DEVICE_INTEGRITY_CHECK : context_for

    ATTENDANCE_SESSION o|--o{ NOTIFICATION : announces
    USER o|--o{ NOTIFICATION : creates
    NOTIFICATION ||--o{ USER_NOTIFICATION_STATE : tracks
    USER ||--o{ USER_NOTIFICATION_STATE : receives
    USER ||--o{ PUSH_TOKEN : registers
    USER o|--o{ AUDIT_LOG : performs

    INTEGRATION_CLIENT ||--o{ WEBHOOK_DELIVERY : receives
    ATTENDANCE_SESSION ||--o{ WEBHOOK_DELIVERY : finalizes
```

##### 3.2.3.5. Giao dịch và thứ tự ghi dữ liệu

| Thao tác              | PostgreSQL                                                                                                  | Redis                                                                                   | Hành vi lỗi/retry                                                                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tạo session           | Transaction tạo `AttendanceSession`, roster records `absent`, criteria và quan hệ học vụ           | Nạp roster/session context theo batch, đặt job pre-warm/finalize                     | Redis pre-warm có thể chạy lại; dữ liệu gốc session/roster vẫn nằm DB                                                                               |
| Check-in               | Không phụ thuộc vào một chuỗi SQL ghi từng bảng trên hot path; fallback reads được đếm riêng | Đọc cache bằng pipeline, atomically cập nhật buffer/attempt queue/device markers   | Khi DB fallback không có dữ liệu hoặc cache không warm, service dùng fail-closed/fallback phù hợp; lỗi Redis không được giả làm thành công |
| Attempt persistence    | Worker `createMany` batches cho `AttendanceAttempt`, history, integrity và audit                       | Queue còn item chưa persist; khóa worker theo shard                                  | `queueId`/`sourceKey` unique và duplicate-skipping làm retry idempotent                                                                                |
| Session flush          | Transaction upsert `AttendanceRecord`, finalization metadata và integration outbox                       | Khóa buffer trong begin phase; clear buffer chỉ sau khi DB commit                     | Nếu DB lỗi, không gọi complete phase; scheduler/reconciler thử lại                                                                                     |
| Manual status override | Transaction đọc trạng thái cũ, cập nhật record/history/audit                                         | Nếu record còn buffer thì Lua áp dụng atomic update và đánh dấu actor override | Check-in sau đó không được ghi đè override; lý do bắt buộc để audit                                                                             |

Các foreign key dùng `Restrict`, `Cascade` hoặc `SetNull` theo mức độ bảo toàn dữ liệu. Ví dụ attendance record giữ ràng buộc với User nhưng được cascade theo session; audit actor nullable để không buộc xóa lịch sử khi user bị xóa. Các index theo session/status/time, user/time, queue status/nextAttemptAt phục vụ query nghiệp vụ và worker.

Redis key family chính gồm queue `attendance:attempts:queue`, worker locks theo shard, buffer attendance theo session, roster cache, rate-limit/cooldown keys và các key challenge/device. Tên cụ thể và TTL phải lấy từ implementation, không tự tạo key thủ công trong môi trường đang chạy.

---

##### 3.2.3.5. Kiến trúc kết nối cơ sở dữ liệu (Connection Pool)

Backend kết nối trực tiếp tới PostgreSQL 16 (không qua PgBouncer) bằng **Prisma 7** với driver adapter **`@prisma/adapter-pg`** trên nền `pg.Pool`, được bọc bởi `InstrumentedPgPool` (`server/attendance/src/common/database/postgres-pool.ts`) để đo thời gian chờ mượn kết nối.

`DatabaseModule` (`common/database/prisma.service.ts`) là **nguồn singleton `PrismaService` duy nhất** cho toàn bộ process (`PrismaModule` chỉ re-export `DatabaseModule` để giữ tương thích import cũ). Do đó mỗi process Node chỉ mở tối đa **`1 × DB_POOL_MAX`** kết nối (`connectionTimeoutMillis = 5000 ms`, `idleTimeoutMillis = 30000 ms`, `application_name = gps-attendance-${APP_ROLE}-common`). Schema đặt tại `server/attendance/prisma/schema.prisma`; Prisma CLI đọc URL từ `server/attendance/prisma.config.ts` (`MIGRATION_DATABASE_URL ?? DATABASE_URL`).

## CHƯƠNG 4. XÂY DỰNG VÀ TRIỂN KHAI HỆ THỐNG

### 4.1. Tổ chức mã nguồn Monorepo

```text
.
├── client/
│   ├── admin-dashboard/         # React 19 + Vite (Admin & Organizer web)
│   ├── mobile-client/           # React Native + Expo (Sinh viên & phát BLE)
│   └── windows-ble-broadcaster/ # Ứng dụng terminal phát BLE trên Windows
├── packages/
│   └── shared/                  # API contracts, DTOs, error codes, FetchHttpClient
├── server/
│   └── attendance/              # NestJS/Fastify API, Prisma 7, Redis, worker, perf, tests
├── infra/
│   └── monitoring/              # Prometheus và Grafana dashboard mẫu
├── docs/                        # System, pilot, attestation, rollout, conventions/
├── scripts/                     # Backup/restore, perf baseline, pg-pool benchmark, ngrok
├── .github/workflows/           # CI và backup/restore verify
├── docker-compose.yml           # Stack chính (Cách 2 — mặc định)
├── docker-compose.dev.yml       # Override môi trường dev (NODE_ENV, CORS)
├── docker-compose.perf.yml      # Stack benchmark local (k6, Prometheus, Grafana)
├── docker-compose.perf.linux.yml# Stack benchmark Linux-native tách máy phát tải
├── docker-compose.ha.yml        # Mẫu Redis Sentinel HA (1 master, 2 replica, 3 sentinel)
├── docker-compose.staging-demo.yml # DB staging demo riêng (127.0.0.1:55432)
└── README.md
```

Backend conventions được mô tả trong [`docs/conventions/`](./docs/conventions/). Tài liệu kiến trúc tổng hợp nằm trong [`docs/SYSTEM.md`](./docs/SYSTEM.md).

### 4.2. Backend cốt lõi và các cơ chế nâng cao

Backend dùng NestJS/Fastify theo module domain, DTO và guard; dữ liệu truy cập thông qua Prisma/repository pattern. Các controller chính:

| API prefix                                             | Nghiệp vụ                                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `/v0/user/auth`, `/v0/admin/auth`                  | Login, Google login, refresh, logout                                                                    |
| `/v0/attendance`                                     | Challenge, đăng ký App Attest, check-in                                                              |
| `/v0/attendance-sessions`                            | Tạo/quản lý phiên, course section, import roster, timetable, analytics, review, live attendance, QR |
| `/v0/attendance/records`                             | Tra cứu record, summary và history của người dùng                                                 |
| `/v0/location-registry`                              | Campus, building, room                                                                                  |
| `/v0/admin/devices`                                  | Danh sách, trust và thay thế thiết bị                                                              |
| `/v0/users`, `/v0/accounts`, `/units`, `/tags` | Hồ sơ cá nhân, tài khoản, đơn vị và tag                                                       |
| `/v1/integration`                                    | API dành cho hệ thống tích hợp                                                                     |
| `/health`, `/v0/health`                            | Health, metrics và alerts                                                                              |

#### Khởi tạo ứng dụng và module backend

`src/main.ts` khởi tạo NestJS trên Fastify với body limit 1 MiB, tắt implicit type coercion, gắn request ID, `ApiExceptionFilter`, CORS allowlist, `ValidationPipe` (`whitelist`, `transform`) và Swagger `/api-docs`. API listen trên `0.0.0.0`; mặc định `PORT=3000`, `HTTP_BACKLOG=4096`. Khi `APP_ROLE=worker`, tiến trình gọi `app.init()` rồi không mở HTTP listener.

| Module                                | Trách nhiệm runtime                                                                                                         |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `auth`, `account`                 | Local login, JWT, refresh-session rotation/revocation, account repository                                                     |
| `users`, `units`, `tags`        | Hồ sơ người dùng, cây đơn vị, tag và bộ lọc roster                                                                |
| `location-registry`                 | Campus/Building/Room CRUD, verification/active state                                                                          |
| `attendance-sessions`               | Tạo/đóng/hủy phiên, academic core, roster, timetable, analytics, QR, review, finalization                                |
| `attendance-check-in`               | Challenge, App Attest registration, attempt/device check, Redis hot path                                                      |
| `attendance-validation`, `geo`    | Mock, Haversine, confidence score, accuracy, timestamp, Dual-Anchor                                                           |
| `attendance-record`                 | Redis attendance buffer, PostgreSQL records, history, manual status override, **cảnh báo vắng học qua email**       |
| `course-scope`                      | Guard và phạm vi quyền giảng viên/admin theo lớp học phần được phân công                                         |
| `device-trust`                      | `RegisteredDevice` (trust vĩnh viễn, ngoại lệ 1 lần), `DeviceBindingRequest`, ủy quyền duyệt theo lớp học phần |
| `integration`                       | API key guard, upsert đồng bộ, integration session, webhook outbox worker                                                  |
| `job-scheduler`                     | Redis sorted-set jobs, lease và retry                                                                                        |
| `redis`, `prisma`                 | Standalone/Sentinel connection (`ioredis`), Redis abstraction và 2 pool PostgreSQL (`@prisma/adapter-pg`)                |
| `health`, `audit-log`, `common` | Health/metrics, audit, exception mapping, logging, guards, request ID, policy JSONC                                           |

Production repositories được bind qua DI token/interface; mock repositories chỉ dành cho unit tests. Điều này tách domain service khỏi adapter Prisma/Redis.

#### Xác thực, định danh và refresh-token rotation

- Hai nhóm endpoint login tách role: `/v0/user/auth/*` chỉ nhận `participant`; `/v0/admin/auth/*` nhận `organizer` và `admin`.
- Trường đăng nhập nhận `Account.username`; nếu không tìm thấy thì backend thử `User.code` (MSSV) và email khớp duy nhất đã xác minh. Email trùng/chưa xác minh không được dùng làm định danh đăng nhập; lỗi sai tài khoản/mật khẩu vẫn trả cùng thông điệp chung.
- Hai nhóm endpoint có biến thể `POST /google` để nhận Google ID token khi provider đã được cấu hình. Server xác minh email Google, ưu tiên Google subject đã liên kết; nếu chưa liên kết thì chỉ gắn subject vào đúng một hồ sơ và account đang hoạt động có email khớp. Không tìm được duy nhất một user hoặc không có account phù hợp thì đăng nhập bị từ chối; hệ thống không tự tạo user/account mới. Web cần `VITE_GOOGLE_CLIENT_ID`; mobile cấu hình client ID theo platform và server cần audience Google tương ứng.
- Password được so sánh bằng bcrypt. Access token dùng `JWT_SECRET`/`EXPIRES_IN`; refresh token dùng `REFRESH_TOKEN_SECRET`/`REFRESH_TOKEN_EXPIRES_IN`.
- JWT `sub` là `User.id`, không phải `Account.id`. `AuthenticatedUser.userId` được dùng cho các thao tác nghiệp vụ; Account giữ username, password hash tùy chọn, Google subject tùy chọn và status, đồng thời là parent của refresh sessions.
- Bảng `refresh_sessions` chỉ lưu token hash, JTI, family ID, thời hạn, thu hồi và quan hệ `replacedBySessionId`. Khi refresh, transaction xoay token; replay token cũ kích hoạt cơ chế phát hiện reuse/thu hồi family.
- Logout thu hồi refresh session và sử dụng Redis blacklist cho token/JTI; client vẫn cần xóa token local khi logout.
- `JwtAuthGuard` chỉ xác thực danh tính; `RolesGuard` kiểm tra role; controller/session service còn áp dụng ownership như organizer chỉ được xem/sửa phiên của mình trừ admin.
- Đặt lại mật khẩu qua email OTP được tách thành `PasswordResetController`/`PasswordResetService`. API công khai gồm `POST /v0/auth/forgot-password/request` và `POST /v0/auth/forgot-password/confirm`; cả hai đều có global ThrottlerGuard và rate limit riêng của controller.

#### Danh mục API theo module

Các endpoint nghiệp vụ được gom theo module để chương chính tập trung vào luồng hoạt động; danh mục route đầy đủ nằm ở [Phụ lục A](#phụ-lục-a-danh-mục-api-chi-tiết). Mọi response nghiệp vụ dùng `ApiResponse<T>` trừ `304` và một số route health/metrics đặc thù.

| Nhóm API               | Route chính                                                                     | Vai trò            | Chức năng                                                                 |
| ----------------------- | -------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------- |
| Xác thực              | `/v0/user/auth/*`, `/v0/admin/auth/*`                                        | Public/JWT          | Login, refresh, logout                                                      |
| Đặt lại mật khẩu   | `/v0/auth/forgot-password/request`, `/v0/auth/forgot-password/confirm`       | Public (rate limit) | Yêu cầu OTP qua email đã xác minh, xác nhận OTP và đổi mật khẩu |
| Người dùng/tổ chức | `/v0/users/me`, `/v0/users/*`, `/v0/accounts/*`, `/units/*`, `/tags/*` | JWT/role            | Đọc/cập nhật profile; account, unit và tag                             |
| Phiên điểm danh      | `/v0/attendance-sessions/*`                                                    | Organizer/admin     | Tạo/đóng/hủy, roster/import, live, QR/BLE token, review, analytics      |
| Check-in                | `/v0/attendance/*`                                                             | Participant         | Challenge, registration, check-in, record/history                           |
| Địa điểm/thiết bị | `/v0/location-registry/*`, `/v0/admin/devices/*`                             | Admin/authorized    | Campus/building/room và device trust                                       |
| Tích hợp              | `/v1/integration/*`                                                            | API key             | Đồng bộ LMS, session và webhook                                         |
| Giám sát              | `/`, `/health/*`, `/v0/health/*`                                           | Public/monitoring   | Health, alert và Prometheus metrics                                        |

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

Ở chế độ CDC, `Idempotency-Key` được dùng để replay kết quả cùng payload và
từ chối tái sử dụng key với payload khác. API ghi attempt/outbox trong
PostgreSQL transaction và chỉ trả kết quả sau commit; worker nhận evidence
qua Kafka. Mô tả Redis attempt queue và batch flush bên dưới áp dụng cho polling
fallback, không phải phần tiếp theo của cùng CDC request.

Các kiểm tra gồm:

- Xác thực người dùng, phiên mở, roster và tính duy nhất check-in.
- Kiểm tra dữ liệu tọa độ, accuracy, timestamp và cờ mock.
- Tính khoảng cách geofence theo Haversine và xét sai số GPS.
- Đánh giá BLE từ evidence tùy chọn: kiểm tra short ID phiên, token HMAC theo cửa sổ thời gian, tầng phòng và `RSSI >= bleRssiThreshold`; kết quả cùng raw indicators được ghi trong metadata của attempt.
- Kiểm tra trust/attestation của thiết bị theo luồng được cấu hình.
- Tính score để phân loại VALID/REVIEW/REJECTED; các điều kiện cứng có thể từ chối bất kể score.
- Ghi attempt và sự kiện; worker xử lý ghi bền vững theo batch.

`VALID` đòi hỏi kết quả validation hợp lệ, attestation hợp lệ (hoặc demo/trust waiver theo cấu hình) và thiết bị không ở trạng thái `UNVERIFIED`; nếu chưa thỏa điều kiện tin cậy, attempt có thể được ghi nhận là `REVIEW`. Các reason như `MOCK_LOCATION`, `OUT_OF_RANGE`, `TOO_MANY_ATTEMPTS`, `DUPLICATE_DEVICE`, `DEVICE_BLOCKED`, `LOW_LOCATION_ACCURACY`, `UNCERTAIN_BOUNDARY` và `DEVICE_ATTESTATION_FAILED` giúp giảng viên/admin truy vết quyết định.

Session có thể được tạo từ lớp học phần và timetable, dùng tọa độ/bán kính Building thay vì để từng người nhập tùy ý. Tùy luồng, hệ thống hỗ trợ dynamic QR; QR có thể hỗ trợ một số trường hợp `REVIEW` do boundary/accuracy thấp. Xác minh vị trí giảng viên (dual-anchor) đo khoảng cách đến anchor; ngưỡng mặc định 25 m hoặc giá trị cấu hình theo phiên. Luồng integration hỗ trợ đồng bộ unit/user, tạo/tra cứu/hủy phiên và phát webhook qua outbox.

##### BLE beacon và policy kết hợp GPS/QR

Organizer/Admin phát beacon từ màn hình mobile khi phiên đang mở và phòng có tầng hợp lệ. Backend cấp token qua `GET /v0/attendance-sessions/:sessionId/ble-beacon-token`; endpoint kiểm tra quyền và mode phiên. Token đổi theo cửa sổ 30 giây, client làm mới khoảng 25 giây. Android quảng bá trên service UUID `7a4e0001-8c2b-4d9a-9f1e-2312718d0101`; payload dữ liệu gồm session short ID 4 byte, floor 1 byte có dấu và rolling token HMAC-SHA256 5 byte. iOS dùng service UUID có prefix hệ thống và dữ liệu phiên/token nhúng trong phần UUID để scanner lọc. Backend chấp nhận cửa sổ hiện tại hoặc cửa sổ liền trước; secret ký lấy từ `ATTENDANCE_QR_SECRET` (tối thiểu 32 byte). BLE không cần Beacon phần cứng riêng, nhưng cần thiết bị broadcaster và scanner có BLE native.

Mobile bắt đầu lấy GPS và scan BLE đồng thời; scan mặc định 2.500 ms. Scanner lọc session short ID và chọn candidate có RSSI mạnh nhất; backend vẫn xác thực lại token/tầng/RSSI, không tin kết quả chọn ở client. Evidence không có hoặc Bluetooth/module không dùng được được lưu đúng trạng thái, không giả thành BLE pass.

| GPS ban đầu                                                       | BLE assessment / mode                       | Kết quả theo policy                                                        |
| ------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------- |
| `VALID`                                                           | `OPTIONAL`, BLE không có/không đạt   | Giữ GPS result `VALID`                                                    |
| `VALID`                                                           | BLE pass ở `OPTIONAL` hoặc `REQUIRED` | `VALID`, reason `BLE_VERIFIED`                                           |
| `REVIEW` chỉ do `UNCERTAIN_BOUNDARY`/`LOW_LOCATION_ACCURACY` | BLE pass                                    | Có thể nâng thành `VALID`                                              |
| `VALID`                                                           | `REQUIRED`, BLE không đạt              | `REVIEW`; QR hợp lệ có thể resolve nhánh này                         |
| `REJECTED` chỉ do `OUT_OF_RANGE`                               | BLE pass                                    | Chuyển `REVIEW`, không nâng thẳng thành `VALID`; QR không override |
| `REJECTED` do mock hoặc lý do cứng khác                       | BLE pass                                    | Giữ `REJECTED`                                                            |

`DISABLED` bỏ qua đánh giá BLE. `OPTIONAL` cho phép tiếp tục quy trình GPS/QR nếu thiếu BLE; `REQUIRED` buộc review khi GPS chưa bị hard-reject và BLE không pass. QR chỉ resolve các nhánh được policy cho phép. RSSI phụ thuộc thiết bị, vật liệu công trình và môi trường vô tuyến nên là tín hiệu heuristic; chưa có bằng chứng hiện trường để tuyên bố độ chính xác tầng 98% hay chặn nhầm tầng tuyệt đối.

##### Bảng quyết định validation

| Thứ tự | Điều kiện                                                                        | Hành vi                                                                    |
| -------: | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
|        1 | Session không tồn tại                                                            | `404`; không tạo attendance record                                      |
|        2 | Session chưa mở/đã đóng hoặc thời gian ngoài `openAt..closeAt`           | `SESSION_NOT_OPEN`                                                        |
|        3 | Timestamp GPS cũ hơn 120 giây hoặc lệch tương lai quá 30 giây              | `INVALID_LOCATION_TIMESTAMP`                                              |
|        4 | Participant không thuộc roster                                                    | Attempt `REJECTED`, reason `USER_NOT_IN_SESSION`                        |
|        5 | Đã `present`                                                                    | Conflict `ALREADY_CHECKED_IN`                                             |
|        6 | Vượt 3 attempt trong cửa sổ 120 giây                                           | Attempt `REJECTED`, reason `TOO_MANY_ATTEMPTS`                          |
|        7 | Device blocked, trùng device trong cùng phiên hoặc rooted/emulator theo verdict | `DEVICE_BLOCKED`/`DUPLICATE_DEVICE`                                     |
|        8 | Mock location                                                                       | Hard reject `MOCK_LOCATION`                                               |
|        9 | `distance - accuracy > radius`                                                    | Hard reject `OUT_OF_RANGE`                                                |
|       10 | Accuracy vượt ngưỡng session                                                    | `REVIEW` với `LOW_LOCATION_ACCURACY`                                   |
|       11 | Vị trí chắc chắn INSIDE, score đủ, attestation/trust hợp lệ                 | `VALID`                                                                   |
|       12 | Vùng UNCERTAIN, thiếu anchor hoặc tín hiệu thiết bị/GPS chưa chắc chắn    | `REVIEW` hoặc `REJECTED` theo Dual-Anchor/risk signals                 |
|       13 | QR HMAC còn hạn và validation đang REVIEW vì boundary/accuracy cho phép       | Có thể đổi verdict thành `VALID`, gắn reason `INDOOR_QR_VERIFIED` |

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

##### Cảnh báo vắng học qua email (`AbsenceAlertService`)

- Endpoint `POST /v0/attendance/records/absence-alerts/send` (admin) xử lý gửi cảnh báo thủ công cho các `participant` đã vắng **≥ 2 buổi** thuộc các phiên đã `closed` (`sendManualWarnings`).
- Hệ thống **chỉ gửi email cho sinh viên đủ điều kiện có `emailVerified = true`** — đã loại bỏ việc gửi bản sao cho địa chỉ admin và không còn bắt buộc biến `ATTENDANCE_ALERT_EMAIL_TO`. Trường `sentAdminEmailCount` được giữ ở giá trị `0` để tương thích ngược hợp đồng API.
- Endpoint theo lớp học phần `GET/POST /v0/attendance-sessions/sections/:sectionId/absence-alerts/{recipients,send}` áp dụng ngưỡng ≥ 3 buổi vắng.
- Khóa chống gửi trùng trên Redis theo mẫu `attendance:absence-alert:<manual|section:<id>>:<userId>:<absenceCount>:<recipientType>:<recipientHash>`.

##### Tối ưu hot path check-in cho benchmark (`checkInDatabaseReads = 0`)

- Trong `server/attendance/scripts/prepare-load.ts`, fixture được pre-warm đầy đủ cả `deviceBindingCacheKey(userId)` (cùng `deviceTrustCacheKey` và `deviceTrustWarmCacheKey`) và đặt `trustedPermanentlyAt` cho các thiết bị load-test.
- Trong `attendance-check-in.service.ts`, khi request mang **authorized load-test token** (`LOAD_TEST_MODE=true`), backend bỏ qua truy vấn `registeredDevice.findUnique` kiểm tra ngoại lệ một lần (`trustedException`) và không tăng bộ đếm `checkInDatabaseReads`. Logic bảo mật (`permanent device trust`, `trustedException`, `DEVICE_BLOCKED`, challenge consume và audit logging) cho người dùng thật được giữ nguyên.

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
- Worker shard được điều khiển bằng `WORKER_SHARDS` (code fallback `1` nếu không đặt biến môi trường; cấu hình vận hành/Compose chuẩn là **`2`**).

Một số thao tác truy vấn fallback phục vụ luồng kiểm tra được đếm bằng `checkInDatabaseReads`; đây không phải bộ đếm tổng mọi truy vấn PostgreSQL của toàn ứng dụng.

Worker attempt queue polling theo interval 250 ms, khóa shard để không hai worker cùng xử lý một partition. Batch ghi nhiều loại evidence; các unique source keys/queue IDs cho phép retry. Worker role cũng chạy scheduler, flush reconciler và webhook outbox worker; API role không chạy vòng nền để tránh mỗi replica đều xử lý cùng một job.

`/health` và `/v0/health` trả trạng thái phục vụ health check; `degraded` dành cho cảnh báo dịch vụ nhưng API còn hoạt động, `overloaded` phản ánh queue vượt backpressure threshold, còn lỗi không truy vấn được dependency được thể hiện riêng. Endpoint metrics đọc Redis queue length bằng `ZCARD`, đồng bộ bộ đếm DB fallback Redis vào Prometheus và ghi Event Loop metrics tại thời điểm scrape. Cảnh báo hiện tại có summary rejection ratio; threshold alert mặc định là 35%.

#### 4.2.4. API quên mật khẩu và đặt lại mật khẩu bằng OTP

Luồng đặt lại mật khẩu được tách khỏi endpoint đăng nhập và chỉ áp dụng cho account đã liên kết email đã xác minh. `PasswordResetController` đăng ký hai endpoint công khai:

| Endpoint                                  | Tham số                         | TTL/rate limit                                            | Kết quả                                                                       |
| ----------------------------------------- | -------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `POST /v0/auth/forgot-password/request` | `{ email }`                    | Cooldown Redis 60 giây; controller limit 5 request/phút | Trả thông điệp chung để không tiết lộ email có tài khoản hay không |
| `POST /v0/auth/forgot-password/confirm` | `{ email, code, newPassword }` | OTP TTL 300 giây; controller limit 10 request/phút      | Đổi mật khẩu hoặc báo mã sai/hết hạn/vượt số lần                   |

Luồng xử lý:

1. Chuẩn hóa email và kiểm tra cấu hình `EMAIL_VERIFICATION_SECRET` cùng SMTP.
2. Đặt Redis cooldown bằng `SET NX`/TTL; nếu đang cooldown, trả thông điệp chung thay vì gửi lại email.
3. Tìm đúng một `User` có email khớp, `emailVerified=true`, cùng một `Account` liên kết đang `active`.
4. Tạo OTP 6 chữ số; lưu HMAC-SHA256 của `(secret, normalizedEmail, code)` trong Redis cùng `userId`, `accountId` và `attempts=0`; OTP gốc chỉ gửi qua email.
5. Khi xác nhận, so OTP bằng `timingSafeEqual`. Sai OTP tăng `attempts` atomically bằng Lua; sau 5 lần OTP bị xóa. OTP đúng được kiểm tra lại email/user/account trước khi đổi dữ liệu.
6. Băm mật khẩu mới bằng bcrypt, cập nhật password hash và thu hồi toàn bộ refresh session của `Account.id` trong Unit of Work/transaction. Redis challenge được consume atomically để ngăn replay; sau commit, ghi audit event `PASSWORD_RESET` cho account.

Response không phân biệt tài khoản không tồn tại, email chưa xác minh, account không active hoặc email trùng. Mã lỗi SMTP/OTP được phân tách theo domain trong shared package nhưng response request vẫn chung để giảm enumeration. Luồng chưa phải bảo mật production đã nghiệm thu cho đến khi smoke test SMTP thật, Redis thật và refresh-session revocation trên staging.

### 4.3. Ứng dụng di động và thư viện dùng chung

#### 4.3.1. Mobile Client

Ứng dụng dùng Expo Router (SDK 54), tổ chức màn hình theo route/tabs. Các tab
điểm danh, lịch và lịch sử phục vụ participant; luồng đăng nhập giảng viên trên
thiết bị native có thể mở web dashboard sau khi xác thực tài khoản/mật khẩu.
Người tham gia có thể mở chi tiết phiên, xem vị trí lớp và gửi check-in từ
mobile. Màn hình `dev.tsx` hỗ trợ quan sát GPS thô, accuracy và device ID trong
môi trường phát triển.

- Route `(tabs)/index.tsx` gọi API lấy phiên và điều hướng đến chi tiết phiên;
  luồng check-in được điều phối qua `services/attendance.ts`.
- Login hỗ trợ tài khoản/mật khẩu và Google ID token khi cấu hình platform phù hợp.
  Khi chọn đăng nhập giảng viên bằng tài khoản/mật khẩu trên thiết bị native,
  ứng dụng mở URL dashboard từ `EXPO_PUBLIC_LECTURER_WEB_URL` (mặc định
  `http://localhost:5173/dashboard`); đây không phải URL mặc định dùng được từ
  điện thoại thật nếu dashboard không chạy trên cùng thiết bị.
- `/(tabs)/ble-broadcast` là màn hình Organizer/Admin phát beacon cho phiên
  đang mở có tầng; giữ ứng dụng ở foreground trong lúc điểm danh (đặc biệt
  trên iOS, hệ điều hành có thể dừng quảng bá khi app ra nền).
- Profile Bluetooth đọc trạng thái native thật. Trạng thái `NativeModuleUnavailable`
  nghĩa app hiện tại chưa chứa BLE module, không chứng minh phần cứng điện thoại
  không hỗ trợ. Expo Go SDK 54 không nạp module native riêng của dự án; GPS/QR
  tiếp tục được dùng theo cấu hình phiên, còn phát/quét BLE cần cài development
  build hoặc APK/release build đã tích hợp module.
- `location.ts` yêu cầu vị trí độ chính xác cao, đọc cờ mock từ native API và có fallback accuracy lớn (ví dụ `9999 m`) khi không lấy được giá trị đáng tin cậy.
- `device-id.ts` tạo/lưu Device ID bằng `SecureStore` (KeyStore/Keychain); `integrity.ts` thu thập dữ liệu attestation theo khả năng platform.
- Expo Go/demo không tương đương bản native có chứng thực phần cứng.
- Giao diện phân biệt các trạng thái chưa mở, có thể điểm danh, đang gửi và đã điểm danh; cần xử lý riêng lỗi quá tải và dữ liệu cần review.

| Route                         | Nội dung                                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `/(tabs)/index`             | Phiên hôm nay, trạng thái và điều hướng đến chi tiết/check-in                          |
| `/(tabs)/schedule`          | Lịch học theo tuần và các phiên được phân bổ                                            |
| `/(tabs)/history`           | Lịch sử điểm danh, lọc trạng thái/học kỳ và xem chi tiết                                |
| `/(tabs)/profile`           | Thông tin người dùng, trạng thái đăng nhập và logout                                     |
| `/profile/details`          | Chi tiết hồ sơ và cập nhật thông tin cá nhân                                              |
| `/login`                    | Đăng nhập participant                                                                           |
| `/forgot-password`          | Yêu cầu OTP qua email đã xác minh, nhập mã 6 số, đặt mật khẩu mới và quay lại login |
| `/attendance/[id]`          | Chi tiết phiên và thao tác điểm danh                                                         |
| `/attendance-location/[id]` | Bản đồ vị trí, khoảng cách và trạng thái geofence                                        |
| `/(tabs)/ble-broadcast`     | Organizer/Admin phát beacon BLE xoay vòng cho phiên có tầng                                   |
| `/notifications`            | Sự kiện và nhắc nhở điểm danh; trạng thái đã đọc được lưu trên thiết bị        |
| `/dev`                      | GPS thô, accuracy, device ID; chỉ dùng cho phát triển                                         |

Location service yêu cầu `Accuracy.High`. Nếu native provider không trả accuracy hợp lệ, fallback được cố ý đặt rất lớn (ví dụ `9999m`) để backend không đánh giá một mẫu không đáng tin là vị trí chính xác. `mocked` được chuyển cùng payload; backend vẫn kiểm tra lại timestamp/accuracy/mock thay vì tin UI. Android flow lấy nonce trước rồi xin Play Integrity token gắn request hash/nonce. iOS sử dụng native App Attest key/assertion khi build có entitlement/module phù hợp. Permission bị từ chối, GPS timeout hoặc provider error cần hiển thị cho người dùng và không tạo kết quả check-in thành công giả.

Trang hồ sơ mobile tải/cập nhật dữ liệu qua API `/v0/users/me`. Giới tính là
select `Nam`/`Nữ`/`LGBT`, hình thức đào tạo là select `Chính Quy`/`Không chính quy`/`Hợp đồng`; participant có trường khóa học, còn organizer/admin có trường
ngày vào công tác. Ngày được gửi ở dạng ngày ISO (`YYYY-MM-DD`), dù giao diện
mobile hiển thị/nhập theo `dd/mm/yyyy`.

Màn hình `/forgot-password` là luồng recovery theo hai bước: nhập email, nhận
OTP và xác nhận OTP/mật khẩu mới. Mobile hiển thị countdown resend 60 giây,
kiểm tra mã 6 số và mật khẩu ít nhất 8 ký tự trước khi gọi API; sau khi thành
công, app chuyển về `/login` sau 1,5 giây. `AuthAPI` dùng đúng hai endpoint
public của backend; không lưu OTP trên local storage và không hiển thị trạng thái
tài khoản ẩn danh khác biệt cho email không tồn tại.

#### 4.3.2. Shared package và HTTP client

`@gps-attendance/shared` định nghĩa `ApiResponse<T>` dạng discriminated union, error code dạng namespaced `SCREAMING_SNAKE_CASE`, DTO vị trí/check-in, thông tin thiết bị và contract dùng chung giữa client/server.

`FetchHttpClient` cung cấp Bearer token, timeout 30 giây, `ApiError`, conditional GET/ETag và xử lý 401. Với `503 ATTENDANCE_SYSTEM_OVERLOADED`, client tôn trọng `Retry-After` và retry tối đa một lần; các lỗi khác không bị biến thành thành công giả.

Các contract dùng chung gồm `Location` (lat/lon/accuracy/timestamp/mock), `Device` (device ID/platform/model), `DeviceIntegrity`, `BleEvidence` (bluetooth enabled/detected, session short ID, floor, RSSI, rolling token, scan time và advertisement type), `CheckInRequest`, kết quả `VALID/REVIEW/REJECTED`, session/record response, Auth tokens, Integration API và error codes theo namespace. `getConditional()` gửi `If-None-Match`; khi nhận 304 trả metadata `notModified` để UI giữ dữ liệu hiện có. Với lỗi response có `success:false`, client phát `ApiError(code,message,status,retryAfterMs)`; 401 kích hoạt callback logout/refresh theo auth layer.

### 4.4. Admin Dashboard

Dashboard dùng React 19 + Vite. Entry `main.tsx` render `App.tsx`, vì vậy bảng
route dưới đây phản ánh router đang chạy; `routes/AppRoutes.tsx` là một router
khác chưa được mount từ entry hiện tại và không được xem là danh sách route
đang triển khai.

- `DashboardPage` hiển thị phiên, analytics và modal tạo phiên; `SessionDetailPage`
  hiển thị chi tiết, attendance, review và export workbook.
- `CourseSectionsPage` quản lý dữ liệu lớp học phần/roster và hỗ trợ nạp danh
  sách sinh viên từ Excel/CSV.
- `LocationRegistryPage` quản lý campus/building/room; backend chỉ cho gắn
  Room với địa điểm loại `BUILDING`. Dữ liệu phòng và thời khóa biểu phải lấy
  từ nguồn học vụ, không suy ra từ tệp tọa độ.
- `DevicesPage` là giao diện cho danh sách và trạng thái thiết bị; API backend
  là nơi thực thi quyền admin.
- `ProfilePage` cho phép người đang đăng nhập xem/cập nhật các trường hồ sơ
  được phép. Giới tính và hình thức đào tạo là danh sách chọn; organizer/admin
  có trường ngày vào công tác kiểu ngày. Web giữ email, mã người dùng và role
  do hệ thống quản lý.
- Trang đăng nhập dùng hình nền/logo Đại học Đà Lạt và có Google login khi
  `VITE_GOOGLE_CLIENT_ID` được cấu hình.

##### Route và phạm vi giao diện đang chạy (`App.tsx`)

| Route                                                                       | Trạng thái/chức năng                                                                                                       |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `/login`                                                                  | Đăng nhập admin/organizer bằng tài khoản hoặc Google khi cấu hình.                                                    |
| `/change-password`                                                        | Đổi mật khẩu bắt buộc hoặc chủ động khi đã đăng nhập.                                                           |
| `/dashboard`                                                              | Trang tổng quan (admin): KPI, analytics, danh sách phiên, modal tạo phiên và gửi cảnh báo vắng học.                 |
| `/absence-statistics`                                                     | Thống kê chuyên cần và tỷ lệ vắng học (admin/organizer theo phạm vi quyền).                                         |
| `/my-courses`, `/my-courses/:sectionId`                                 | Lớp học phần được phân công và chi tiết lớp cho giảng viên (`organizer`).                                       |
| `/sessions`, `/sessions/new`, `/sessions/:id`, `/sessions/:id/edit` | Danh sách phiên, tạo/sửa phiên, theo dõi attendance realtime, duyệt attempt/review và xuất Excel.                     |
| `/course-sections`                                                        | Quản lý lớp học phần, phân công nhiều giảng viên, ủy quyền duyệt thiết bị, roster và import Excel/CSV (admin). |
| `/locations`                                                              | Giao diện Location Registry (campus/building/room); thao tác ghi được backend phân quyền.                               |
| `/users`                                                                  | Quản lý người dùng và tài khoản (admin).                                                                               |
| `/devices`                                                                | Quản lý thiết bị tin cậy và duyệt yêu cầu đổi/gắn thiết bị (`DeviceBindingRequest`).                           |
| `/profile`                                                                | Hồ sơ của người dùng đang đăng nhập và luồng đổi email có xác minh.                                            |
| `/` và route không khớp                                                | Chuyển về `/login`.                                                                                                        |

> **Lưu ý:** `client/windows-ble-broadcaster/` là công cụ terminal bổ trợ chạy trên Windows (.NET 10) để hỗ trợ phát BLE beacon khi demo không dùng thiết bị di động phát.

`ProtectedRoute` trong `App.tsx` yêu cầu có phiên đăng nhập (và điều hướng `mustChangePassword` tới `/change-password`); một số màn hình có kiểm tra role phía client, nhưng **backend vẫn là nơi tối cao quyết định quyền admin/organizer và ownership của phiên/lớp học phần**. Các URL cũ `/units`, `/tags`, `/attendance-records`, `/statistics` chỉ tồn tại trong `routes/AppRoutes.tsx` chưa được mount từ entry `main.tsx`.

**Cải tiến xác thực dashboard:** luồng dashboard dùng refresh cookie
`HttpOnly` + cơ chế CSRF double-submit và chỉ giữ access token trong RAM thay
cho phụ thuộc lưu trữ refresh token dài hạn ở phía client. Đây là biện pháp
hạn chế tiếp cận token qua JavaScript/XSS; API và Dashboard cần cùng site để
cookie `SameSite=Lax` hoạt động, còn Mobile vẫn giữ hợp đồng Bearer ở
`/v0/user/auth/*`. Khi triển khai khác origin/site cần kiểm tra lại cookie,
CORS/CSRF và reverse proxy thay vì suy cookie hoạt động mặc định.

##### Quy trình quản trị và sử dụng dashboard

1. Admin chọn lớp học phần trong `/course-sections`, nạp file `.xlsx`, `.xls`
   hoặc `.csv` có mã sinh viên, họ tên, ngày sinh, giới tính, lớp và email.
   File mẫu có cột email; email bỏ trống dùng `<MSSV>@dlu.edu.vn`. Thiếu username
   thì dùng MSSV. Luồng upload tạo account mới và đồng bộ mật khẩu account được
   nhập lại thành MSSV; dữ liệu không được xem là mật khẩu production an toàn.
2. UI từ chối MSSV lặp ngay trong file; server cũng chuẩn hóa MSSV và từ chối
   mã trùng trong request. Server tạo/cập nhật hồ sơ participant và enrollment
   trong transaction, đồng thời trả riêng các mã đã ghi danh, xung đột hoặc
   vượt sức chứa.
3. Admin quản lý campus/building/room qua Location Registry. Chỉ building có
   `type=BUILDING` được dùng để liên kết phòng; quy ước dữ liệu yêu cầu 10 phòng
   mỗi building với mã `<buildingCode>.1` đến `.10`. Schema không tự bảo đảm đủ
   số lượng này nên cần kiểm tra khi nhập dữ liệu học vụ.
4. Organizer tạo session từ dashboard. Backend xác minh quyền, thời gian, roster,
   vị trí, BLE mode và RSSI threshold; phiên đã mở được theo dõi ở trang chi tiết.
   Màn hình tạo/sửa session lưu mode `DISABLED/OPTIONAL/REQUIRED` và threshold;
   việc dùng BLE cần Room có tầng số hợp lệ.
5. Organizer mở tab **Phát BLE** trong mobile native build; app lấy rolling token
   mới định kỳ và bắt đầu quảng bá. Participant quét trong lúc check-in. Session
   detail hiển thị attempt reason/metadata để organizer rà soát, không dùng RSSI
   để tự kết luận chính xác tuyệt đối vị trí sinh viên.
6. Organizer xem lý do REVIEW, duyệt/từ chối theo quyền và nhập note/reason;
   chỉnh attendance thủ công phải có lý do và tạo history/audit.
7. Sau khi đóng phiên, worker/finalizer xử lý review window, flush dữ liệu và
   webhook outbox. Trang chi tiết có thể xuất workbook `.xlsx` với các sheet
   `Tong_Hop_Phien` và `Danh_Sach_Diem_Danh`; tệp xuất không thay thế audit server.

### 4.5. Hạ tầng, giám sát, CI/CD và vận hành

#### 4.5.1. Prometheus và Grafana

[`infra/monitoring/prometheus.yml`](./infra/monitoring/prometheus.yml) là cấu hình scrape mẫu cho `/health/metrics`; dashboard mẫu ở [`infra/monitoring/grafana-dashboard.json`](./infra/monitoring/grafana-dashboard.json).

Metrics chính:

| Metric                                                               | Kiểu/labels                                      | Ý nghĩa                                                                         |
| -------------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------- |
| `attendance_attempt_queue_backlog`                                 | Gauge                                             | Độ dài Redis sorted-set `attendance:attempts:queue` tại thời điểm scrape |
| `attendance_batch_flush_duration_seconds`                          | Histogram, giây                                  | Thời gian worker ghi batch xuống PostgreSQL; buckets từ 10 ms đến 10 giây   |
| `attendance_checkin_db_reads_total`                                | Counter                                           | Số fallback reads do check-in thực hiện; đồng bộ từ Redis                  |
| `attendance_http_request_duration_seconds`                         | Histogram, `method`, `route`, `status_code` | Handler latency theo route/method/status                                          |
| `attendance_checkin_outcomes_total`                                | Counter, `status`                               | Kết quả `VALID`, `REVIEW`, `REJECTED`                                     |
| `attendance_checkin_failure_ratio`                                 | Gauge                                             | Tỷ lệ REJECTED trên tổng check-in đã quan sát bởi process                 |
| `gps_attendance_event_loop_delay_p95_seconds` / `...p99_seconds` | Gauge                                             | Event Loop delay theo cửa sổ từ lần scrape trước                            |
| `gps_attendance_event_loop_utilization`                            | Gauge 0..1                                        | Event Loop utilization theo cửa sổ từ lần scrape trước                      |
| `gps_attendance_*`                                                 | Default Node metrics                              | Các process/runtime metrics do `prom-client` thu thập                         |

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

| Biến                                                                                                                                           | Phạm vi         | Ý nghĩa                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`                                                                     | Backend/Compose  | Kết nối PostgreSQL và thông tin khởi tạo container                                                                                                                  |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`                                                                                              | Backend          | Redis standalone                                                                                                                                                          |
| `REDIS_SENTINELS`, `REDIS_MASTER_NAME`, `REDIS_SENTINEL_PASSWORD`                                                                         | Backend          | Sentinel endpoints, logical master và xác thực Sentinel                                                                                                                |
| `JWT_SECRET`, `ATTENDANCE_QR_SECRET`                                                                                                        | Backend          | JWT signing; dynamic QR/BLE rolling-token HMAC; cung cấp qua secret manager                                                                                              |
| `ATTENDANCE_POLICY_PATH` / `ATTENDANCE_POLICY_FILE`                                                                                         | Backend/Compose  | Policy JSONC trong container và file host được mount read-only                                                                                                        |
| `WORKER_SHARDS`, `APP_ROLE`                                                                                                                 | Backend          | Cấu hình chuẩn `2` shard và role `api`/`worker`; thống nhất shard giữa các process                                                                          |
| `ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD`                                                                                                        | Backend          | Mặc định 2.000 queued attempts trước overload                                                                                                                        |
| `DB_POOL_API_MAX`, `DB_POOL_WORKER_MAX`, `DB_POOL_MAX`                                                                                    | Compose/Backend  | Compose ánh xạ pool API/Worker riêng (`2/3`) sang `DB_POOL_MAX` mỗi Prisma pool; `DB_POOL_MAX` là fallback legacy.                                             |
| `HTTP_BACKLOG`, `UV_THREADPOOL_SIZE`                                                                                                        | Backend          | Listen backlog và libuv thread pool; cấu hình hiện tại `4096/64`, chỉ thay đổi sau benchmark.                                                                   |
| `GOOGLE_APPLICATION_CREDENTIALS_JSON`, `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME`                             | Backend          | Cấu hình Google Play Integrity; JSON inline hoặc đường dẫn file (ưu tiên JSON inline khi cả hai được đặt)                                                  |
| `APPLE_APP_ATTEST_APP_ID`, `APPLE_APP_ATTEST_ROOT_CA_PEM`, `APPLE_APP_ATTEST_ENVIRONMENT`                                                 | Backend          | Cấu hình Apple App Attest                                                                                                                                               |
| `GOOGLE_CLIENT_ID`, `GOOGLE_ANDROID_CLIENT_ID`, `GOOGLE_IOS_CLIENT_ID`                                                                    | Backend          | Audience được chấp nhận khi xác minh Google OAuth ID token                                                                                                          |
| `VITE_GOOGLE_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | Web/Mobile       | Client ID công khai theo nền tảng; cấu hình theo OAuth project/environment tương ứng                                                                              |
| `EMAIL_VERIFICATION_SECRET`                                                                                                                   | Backend          | Secret tối thiểu 32 ký tự để HMAC OTP đặt lại mật khẩu/xác minh email; phải riêng theo môi trường                                                        |
| `EMAIL_SMTP_HOST`, `EMAIL_SMTP_PORT`, `EMAIL_SMTP_SECURE`, `EMAIL_SMTP_USER`, `EMAIL_SMTP_PASSWORD`, `EMAIL_FROM`                   | Backend          | Cấu hình Nodemailer và địa chỉ người gửi cho OTP/email xác minh/cảnh báo vắng học; cấp qua secret manager hoặc `.env`, không commit                    |
| `ATTENDANCE_ALERT_EMAIL_TO`                                                                                                                   | Backend (legacy) | Trước đây dùng cho bản sao cảnh báo admin; hiện `sendManualWarnings` chỉ gửi cho sinh viên đã xác minh email nên không còn bắt buộc                 |
| `PERF_REDIS_SAVE_SECONDS`, `PERF_REDIS_SAVE_CHANGES`, `PERF_REDIS_AOF_REWRITE_PERCENTAGE`, `PERF_REDIS_AOF_REWRITE_MIN_SIZE`            | Perf Compose     | Điều chỉnh chu kỳ RDB snapshot và ngưỡng tự động AOF rewrite của Redis trong `docker-compose.perf.yml` (mặc định: `1800`, `1000`, `200`, `256mb`) |

Standalone compose chạy PostgreSQL 16 và Redis 7.4 với volume bền vững; Redis bật AOF, RDB snapshot và `noeviction`. `migrate` đợi PostgreSQL healthy rồi chạy `prisma migrate deploy`; API và Worker đợi migration xong. Pool Compose đã đặt riêng API/Worker thành `2/3` mỗi Prisma pool; số API có thể scale bằng `--scale backend-api=3` khi benchmark. `WORKER_SHARDS=2`, Backpressure `2000`; PgBouncer không nằm trong topology đã chọn. API có healthcheck, Nginx public endpoint cổng `127.0.0.1:3000`, dashboard cổng `127.0.0.1:8080`. Secrets bắt buộc như `POSTGRES_PASSWORD`, `JWT_SECRET`, `ATTENDANCE_QR_SECRET` cần được khai báo trong `.env` root (dùng cho Docker Compose) hoặc secret manager; không đưa file `.env` thật vào repository. `ATTENDANCE_POLICY_PATH` trỏ đường dẫn bên trong container, còn `ATTENDANCE_POLICY_FILE` trỏ file host được mount.

##### Chế độ khởi động mặc định (Cách 2 — Docker Compose)

`package.json` ở root cấu hình sẵn các lệnh mặc định trỏ tới bộ `docker-compose.yml` + `docker-compose.dev.yml`:

```bash
pnpm start     # Khởi động toàn bộ stack Docker (db, redis, migrate, api, worker, nginx, dashboard)
pnpm stop      # Dừng toàn bộ stack (giữ nguyên named volumes dữ liệu)
pnpm status    # Xem trạng thái và health của từng container
pnpm logs      # Theo dõi log realtime
```

Sau khi `pnpm start`, truy cập **Admin Dashboard** tại `http://127.0.0.1:8080` và **API / Swagger** tại `http://127.0.0.1:3000` (`http://127.0.0.1:3000/v0/health`, `http://127.0.0.1:3000/api-docs`).

> **Lưu ý tránh lệch dữ liệu khi chạy song song Local và Docker:** Container `gps_attendance_db` dùng mạng nội bộ `postgres:5432` (không publish port ra host), hoàn toàn tách biệt với PostgreSQL cài trực tiếp trên Windows (`localhost:5432/gps_attendance`). Không chạy đồng thời backend local (`pnpm dev:attendance` hoặc `node server/attendance/dist/main`) với stack Docker vì sẽ tranh cổng `3000` và ghi nhầm database. Ngoài ra, `client/admin-dashboard/.env` phải trỏ `VITE_API_BASE_URL=http://127.0.0.1:3000` khi làm việc local (khi cần test điện thoại thật mới chuyển tạm sang HTTPS ngrok).

Các lệnh phát triển & kiểm thử từ root monorepo:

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
pnpm perf:laptop-soak-dry-run
pnpm perf:laptop-soak
```

Backend cần PostgreSQL/Redis và biến môi trường phù hợp; chỉ chạy migration/seed trên database development hoặc staging đã xác minh. Không trỏ test hoặc seed mặc định vào production. Cấu hình policy mẫu và biến môi trường được mô tả trong [`server/attendance/README.md`](./server/attendance/README.md) và [`.env.example`](./.env.example).

Các lệnh trên khởi động dependency theo Compose profile phát triển
`docker-compose.dev.yml` thay vì mặc định `docker compose up` áp cho toàn bộ
profile; tiếp tục dùng lệnh build/run server/dashboard theo quy trình package
tương ứng. Có thể khác với README con cũ nếu README con vẫn dùng lệnh Compose
standalone; khi đó cần cập nhật tài liệu để tránh hai hướng dẫn khởi tạo
PostgreSQL/Redis mâu thuẫn.

Đo benchmark Linux-native theo [`server/attendance/perf/README.md`](./server/attendance/perf/README.md) và [`docker-compose.perf.linux.yml`](./docker-compose.perf.linux.yml). Load generator nên chạy trên máy riêng và truyền `TARGET_BASE_URL` qua mạng LAN/VPC; không dùng Docker Desktop local để kết luận năng lực production.

##### Vận hành Pilot trên máy trạm đơn (Single-Host Laptop Mode)

Chế độ này dành cho pilot giới hạn và kiểm thử khi toàn bộ stack cùng load generator chạy trên một laptop cá nhân; không yêu cầu máy chủ Linux hoặc phần cứng bổ sung. Ngưỡng vận hành khuyến nghị là **`80–100 req/s`**, tương đương **4.800–6.000 lượt điểm danh/phút theo tốc độ nạp danh nghĩa**. Đây là dải mục tiêu cần xác nhận trên chính máy, không phải công suất đã được bảo đảm. Giữ cấu hình vàng `3 API / 1 Worker`, pool API/Worker `2/3`, `WORKER_SHARDS=2`, Backpressure `2000`.

Perf stack dùng PostgreSQL, Redis, ba API, một Worker, Nginx, Prometheus và Grafana. Trình tự khởi động đợi PostgreSQL/Redis healthy, chạy migration rồi mới cho API/Worker nhận tải. Lệnh khởi động dưới đây giữ nguyên named volumes; không dùng `down -v` hoặc xóa dữ liệu test:

```powershell
docker compose -f docker-compose.perf.yml up -d --wait --wait-timeout 180 --scale backend-api=3 --scale backend-worker=1
docker compose -f docker-compose.perf.yml ps
```

Sau khi xác nhận tất cả service healthy, chạy Laptop Soak trên database test riêng:

```powershell
node scripts/run-perf-baseline.mjs --laptop-soak
```

Runner thực hiện warm-up `40 req/s × 20s`, soak liên tục `100 req/s × 1800s` trên 10 session, flush/đối soát rồi cooldown 20 giây; thu mẫu Docker stats mỗi 10 giây và lưu JSON/biểu đồ dưới `runs/<runId>/`. Chỉ dùng `--skip-build` nếu đã xác nhận image được build từ đúng source revision cần nghiệm thu. Trên laptop, k6 chạy chung máy với stack nên kết quả bao gồm tranh chấp tài nguyên; đây không phải phép đo load generator độc lập.

Trước giờ mở lớp, cắm nguồn, tắt ứng dụng nền nặng, tránh build/test/VM song song, xác nhận log rotation Docker `local` `10m × 3`, và kiểm tra health/backup/monitoring. Để kết nối điện thoại thật, mở HTTPS tunnel được phê duyệt và chỉ expose ingress; không expose Redis/PostgreSQL. Lượt soak được ghi trong README chạy bằng k6 trên perf stack, không phải kiểm thử GPS/attestation qua điện thoại thật. Checklist đầy đủ và xử lý sự cố nằm trong [`docs/PILOT_RUNBOOK.md`](./docs/PILOT_RUNBOOK.md).

---

## CHƯƠNG 5. KIỂM THỬ, ĐÁNH GIÁ HIỆU NĂNG VÀ HƯỚNG PHÁT TRIỂN

### 5.1. Kiểm thử chức năng và kiểm thử tự động

#### 5.1.1. Backend unit test và E2E

Kết quả backend được ghi nhận là **64 test suites passed, 1 suite skipped; 267 tests passed, 3 skipped**, dùng Jest `--runInBand`. Unit tests bao phủ auth/refresh rotation, DTO và error mapping, role/ownership guards, geofence/timestamp/confidence score, policy loader, Redis queue/cache/Lua behavior, Sentinel options, backpressure, metrics, worker sharding/idempotency, review/finalization, integration webhook và audit.

Backend E2E có kết quả lần xác nhận trước **20/20 passed**; kiểm tra API lifecycle/luồng tích hợp với database test. E2E đó không chạy lại trong lượt cập nhật tài liệu này, vì vậy phải xác nhận lại trên CI/revision sẽ release. Test skipped cần được xem xét theo ngữ cảnh, không gộp thành thành công nếu skip có nghĩa test chưa được thực thi.

Nhóm password reset đã được kiểm tra bằng Jest với service mock Redis/SMTP,
tài khoản và unit of work: generic response, cooldown, HMAC OTP, over-limit,
expiry, cập nhật password hash và thu hồi refresh session. Kết quả xác nhận lần
cập nhật là `auth.service.spec.ts` và `password-reset.service.spec.ts`:
**2 suites passed, 21 tests passed**. Đây là bằng chứng logic unit/service,
không thay SMTP provider, Redis server và email account thật.

Bổ sung kiểm thử cho kịch bản load-test attestation: một fixed
attestation token được phép chỉ trong môi trường load-test đã cấu hình có thể
được xử lý là đã xác minh cho thiết bị `UNVERIFIED`, đồng thời vẫn giữ các
gate môi trường/database và không làm mở rộng trust trong production.
Trường hợp mới nằm trong `attendance-check-in.service.device-trust.spec.ts`
và cần chạy lại toàn bộ Jest để xác nhận số suite/test snapshot sau thay đổi;
các con số 267 test ở đầu mục là snapshot cũ, không tự động cập nhật theo source
mới.

#### 5.1.2. Dashboard, mobile và cổng kiểm soát CI

| Phạm vi                    |                                                                                                                                                                          Kết quả ghi nhận | Cách kiểm tra                                                                                |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: | ---------------------------------------------------------------------------------------------- |
| Admin Dashboard             |                                                                                                                                                              47 suites; 128/128 tests passed | `pnpm --filter @gps-attendance/admin-dashboard test`                                         |
| Dashboard typecheck         |                                                                                                                                                                                 Thành công | `pnpm --filter @gps-attendance/admin-dashboard exec tsc --noEmit`                            |
| Mobile                      | TypeScript `tsc --noEmit` thành công; Expo web export đã kiểm tra route. BLE custom native module chưa được compile/test trên thiết bị thật; Expo Go không nạp module này. | `pnpm --filter @gps-attendance/mobile-client exec tsc --noEmit`; Expo export kiểm tra route |
| Docker production packaging |                                                                                                                                                                  CI build image, không push | Backend và admin dashboard Dockerfiles                                                        |

CI thực thi các nhóm trên ở job riêng, cùng backend unit/typecheck và E2E; test dashboard phụ thuộc shared package build qua package script. Các con số trên là snapshot kết quả đã ghi nhận, không khẳng định số test hiện tại sau mọi thay đổi repository.

#### 5.1.3. Kiểm thử chức năng thủ công

Kiểm thử thủ công nhằm xác nhận hành vi nghiệp vụ và quyết định hiển thị ngoài kết quả unit/E2E.

| TC    | Tình huống                              | Bước thực hiện                                                                                                                                                                                                              | Kết quả mong đợi                                                                                                                                                                                                                                   | Kết quả thực tế                                                                                                                 | Trạng thái                                                                                             |
| ----- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| TC-01 | Check-in hợp lệ                         | Đăng nhập participant, mở phiên, gửi GPS INSIDE, accuracy hợp lệ, mock=false, attestation hợp lệ                                                                                                                      | HTTP 200/VALID, attendance present, attempt APPROVED, không duplicate                                                                                                                                                                                 | Có luồng và kết quả chức năng trong fixture                                                                                  | Cần ghi nhận theo từng thiết bị/build                                                               |
| TC-02 | Bật Fake GPS                             | Bật app giả lập/mock location hoặc native API báo mocked=true                                                                                                                                                              | REJECTED, reason `MOCK_LOCATION`, không tạo present                                                                                                                                                                                                | Được mã reason và hard reject trong validation                                                                                 | Xác nhận trên Android/iOS thật                                                                       |
| TC-03 | Ngoài bán kính                         | Gửi tọa độ sao cho `d-a > r`                                                                                                                                                                                              | REJECTED, reason `OUT_OF_RANGE`, không bù điểm bằng integrity                                                                                                                                                                                   | Được kịch bản mixed kiểm tra                                                                                                  | Đạt fixture local                                                                                      |
| TC-04 | Hai người dùng chung device            | Hai participant gửi check-in cùng `deviceId` trong một phiên                                                                                                                                                              | Người đầu đủ điều kiện được ghi; người sau/claim trùng bị `DUPLICATE_DEVICE`                                                                                                                                                         | Lua/device claim và unit test kiểm tra race                                                                                       | Cần nghiệm thu thiết bị thật                                                                        |
| TC-05 | Hàng đợi quá tải                     | Đặt queue backlog vượt ngưỡng test; gửi check-in                                                                                                                                                                         | HTTP 503, code `ATTENDANCE_SYSTEM_OVERLOADED`, header `Retry-After: 5`                                                                                                                                                                             | Guard/backpressure có unit test và fixture                                                                                        | Đạt implementation test                                                                                |
| TC-06 | GPS timestamp cũ                         | Gửi timestamp quá 120 giây hoặc lệch tương lai 30 giây                                                                                                                                                                  | `INVALID_LOCATION_TIMESTAMP`, không ghi present                                                                                                                                                                                                     | Có check trong timestamp check                                                                                                     | Cần xác nhận test thời gian máy                                                                     |
| TC-07 | Khu vực UNCERTAIN                        | GPS nằm ở biên và/hoặc near lecturer                                                                                                                                                                                       | REVIEW hoặc REJECTED theo policy/anchor                                                                                                                                                                                                               | Mixed/Dual-Anchor có branch                                                                                                        | Cần test thực địa                                                                                    |
| TC-08 | Duyệt REVIEW                             | Organizer chọn APPROVED/REJECTED, nhập note/lý do                                                                                                                                                                            | Attempt update, history/audit tăng, attendance đúng trạng thái                                                                                                                                                                                    | Endpoint review và unit test                                                                                                       | Cần test E2E/ui                                                                                         |
| TC-09 | Check-in trùng                           | Gửi hai request cùng user/session                                                                                                                                                                                             | Chỉ một attendance record, attempt retry không duplicate                                                                                                                                                                                            | Unique `(sessionId,userId)` và queue idempotency                                                                                 | Đạt fixture/k6 race                                                                                    |
| TC-10 | Đóng và chốt phiên                   | Đóng phiên sau review window                                                                                                                                                                                                 | Buffer flush đủ record, queue rỗng, duplicate=0, webhook/outbox phù hợp                                                                                                                                                                           | verify-load/flush worker kiểm tra                                                                                                  | Đạt fixture local                                                                                      |
| TC-11 | Import roster trùng MSSV                 | Nạp file có MSSV phân biệt hoa/thường nhưng trùng sau chuẩn hóa; thử gửi trực tiếp request trùng                                                                                                                 | UI và server từ chối import trùng; file hợp lệ tạo/cập nhật user/account và enrollment, email được lưu                                                                                                                                   | UI có kiểm tra trước; backend unit test kiểm tra duplicate và sức chứa                                                      | Cần smoke test DB/UI trên build release                                                                |
| TC-12 | Cập nhật hồ sơ cá nhân              | Sửa trường hồ sơ trên web và mobile, lưu rồi tải lại                                                                                                                                                                 | `GET/PATCH /v0/users/me` trả dữ liệu mới; gender/study mode theo lựa chọn; staff lưu ngày công tác                                                                                                                                         | Route/API và form có trong source                                                                                                 | Cần smoke test web/mobile                                                                               |
| TC-13 | Liên kết phòng với tòa nhà          | Tạo/sửa Room với building loại `BUILDING`, sau đó thử liên kết một địa điểm `FACILITY`                                                                                                                        | Chấp nhận Building; từ chối Facility; kiểm kê mỗi Building có danh mục phòng `.1`–`.10`                                                                                                                                                 | Service kiểm tra loại Building có unit test; schema không enforce số phòng                                                    | Cần kiểm tra coverage dữ liệu học vụ                                                               |
| TC-14 | Đăng nhập Google                       | Dùng ID token có email xác thực khớp một account; thử email không duy nhất hoặc role sai                                                                                                                              | Account duy nhất được liên kết subject và nhận token; trường hợp mơ hồ/không đủ quyền bị từ chối                                                                                                                                   | Unit test kiểm tra liên kết account và email trùng; OAuth thiết bị thật chưa nghiệm thu                                   | Cần test OAuth staging                                                                                  |
| TC-15 | Quên/đặt lại mật khẩu               | Nhập email đã xác minh, nhận OTP, thử mã sai/sai quá số lần, xác nhận mã đúng và đăng nhập lại                                                                                                              | Request trả response chung; OTP đúng cập nhật password, revoke refresh; OTP sai/hết hạn không đổi mật khẩu                                                                                                                                 | Service/controller/mobile đã triển khai; unit test 21/21 trong nhóm auth/reset đạt                                            | Cần SMTP staging, account thật và smoke test Expo/native                                              |
| TC-16 | BLE theo tầng và fallback GPS/QR        | Cấu hình session `OPTIONAL`/`REQUIRED`; thử beacon đúng/sai session, tầng, token, RSSI; thử BLE thiếu, GPS boundary/outside/mock và QR                                                                             | Token/tầng/RSSI hợp lệ pass; OPTIONAL giữ fallback GPS; REQUIRED chuyển nhánh đủ điều kiện sang REVIEW; không để BLE override mock hoặc biến outside thành VALID                                                                      | Backend unit tests cover token/policy; BLE evidence lưu trong attempt metadata và Dashboard có phần tóm tắt RSSI/tầng/reason | Unit test pass; chưa compile native/test radio Android/iOS thật; Expo Go không hỗ trợ custom module |
| TC-17 | Vùng ranh giới geofence và sai số GPS | Đặt thiết bị lần lượt tại tâm, gần ranh giới bên trong, ngay ranh giới, gần ranh giới bên ngoài và xa hơn bán kính; ghi khoảng cách, sai số GPS, timestamp, tín hiệu BLE/QR và kết quả attestation | INSIDE chỉ khi toàn vùng sai số nằm trong bán kính; OUTSIDE khi biên gần nhất vẫn ngoài bán kính; UNCERTAIN chuyển REVIEW/REJECTED theo policy và không suy diễn thành VALID chỉ vì khoảng cách hiển thị nhỏ hơn bán kính | Quy tắc `INSIDE/OUTSIDE/UNCERTAIN` có unit test; cần lưu bằng chứng thực địa theo từng thiết bị và build             | Cần kiểm thử thiết bị thật, đối chiếu giảng viên và nghiệm thu policy                       |

Kết quả thực tế trong bảng được phân biệt từ tính năng hiện có và kiểm chứng thật. Các dòng attestation/GPS cần được đánh lại trên thiết bị Android/iOS staging trước khi ký nghiệm thu production.

##### 5.1.3.1. Quy trình kiểm thử GPS ở ranh giới

Bài kiểm thử này dành cho tình huống thực địa phổ biến: khoảng cách đến tâm geofence và sai số GPS có cùng độ lớn, ví dụ thiết bị cách tâm 11 m, bán kính 11 m và sai số GPS ±11 m. Kết quả không được kết luận chỉ từ số khoảng cách hiển thị trên bản đồ.

**Chuẩn bị:**

- Tạo một phiên test riêng, không dùng dữ liệu/lớp học thật.
- Ghi rõ tọa độ tâm phiên, bán kính `r`, ngưỡng `gpsAccuracyThreshold`, chế độ BLE/QR và thời gian mở/đóng.
- Cắm nguồn thiết bị, bật dịch vụ vị trí chính xác cao, cấp quyền Location/Camera khi cần và kiểm tra không bật ứng dụng Fake GPS.
- Chuẩn bị Android/iOS thật để kiểm tra Play Integrity/App Attest; ghi model thiết bị, phiên bản OS/app và thời điểm kiểm thử.
- Xác định trước năm vị trí theo khoảng cách đo bằng Google Maps hoặc mốc thực địa: tâm, bên trong, ranh giới, bên ngoài và xa ngoài.

**Các bước thực hiện:**

| Bước | Thao tác                                                                                                     | Dữ liệu phải lưu                                                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1      | Đứng tại tâm; chờ GPS ổn định; lấy ít nhất 5 mẫu, mỗi mẫu cách nhau 10 giây                   | Kinh độ, vĩ độ, `accuracy`, timestamp, khoảng cách `d`, kết quả `VALID/REVIEW/REJECTED`     |
| 2      | Di chuyển vào phía trong ranh giới nhưng không chạm biên                                              | Đánh dấu mốc thực địa; xác nhận có bao nhiêu mẫu trả `INSIDE`                               |
| 3      | Di chuyển gần ranh giới; lặp 5 lần và lấy giá trị GPS mới mỗi lượt                               | Đối chiếu `d + accuracy <= r`, `d - accuracy > r` và các trường hợp `UNCERTAIN`              |
| 4      | Di chuyển ra vùng ngoài 5–10 m                                                                            | Xác nhận không được nâng thành `VALID` chỉ vì BLE/QR pass khi đang mock hoặc ngoài geofence |
| 5      | Tăng Accuracy bằng cách đổi vị trí môi trường: ngoài trời thoáng, trong nhà hoặc khu che sóng | Ghi sai số GPS thực tế, tình trạng Wi-Fi/4G và thay đổi trạng thái                               |
| 6      | Kiểm tra từng tín hiệu bổ sung                                                                           | BLE đúng/sai tầng/token, QR động hợp lệ/hết hạn và kết quả anchor giảng viên                 |
| 7      | Kiểm tra attestation và trust                                                                               | Thiết bị chưa xác minh, thiết bị bị block, trusted waiver và kết quả Android/iOS thực           |

**Cách phân loại kết quả đúng:**

| Trạng thái GPS | Điều kiện                      | Kết quả mong đợi                                                                                |
| ---------------- | --------------------------------- | --------------------------------------------------------------------------------------------------- |
| `INSIDE`       | `d + accuracy <= r`             | Có thể tiếp tục sang policy; vẫn yêu cầu attestation/trust và các điều kiện cứng khác |
| `OUTSIDE`      | `d - accuracy > r`              | `REJECTED`, `OUT_OF_RANGE`; BLE không được dùng để làm mock/outside thành `VALID`    |
| `UNCERTAIN`    | Vùng sai số cắt qua ranh giới | `REVIEW` hoặc `REJECTED` theo Dual-Anchor, sai số, BLE/QR và device integrity                |

**Câu lệnh PASS/FAIL cho TC-17:**

- PASS khi tất cả kết quả backend khớp công thức phân loại; mobile hiển thị rõ “chắc chắn trong vùng”, “gần ranh giới/cần xem xét” hoặc “chắc chắn ngoài vùng”; không tự động gộp thành “Trong phạm vi” chỉ dựa trên một tọa độ.
- PASS khi `UNCERTAIN` không bị ghi thành `VALID` nếu thiếu attestation/trust hợp lệ hoặc thiếu tín hiệu hỗ trợ.
- PASS khi mock location luôn giữ `REJECTED`, `MOCK_LOCATION`; device block giữ `DEVICE_BLOCKED`; duplicate device giữ `DUPLICATE_DEVICE`.
- PASS khi việc Admin miễn attestation ghi đồng thời `DEVICE_ATTESTATION_FAILED` và `DEVICE_ATTESTATION_WAIVED_BY_ADMIN`, nhưng không che mất lỗi GPS hoặc vị trí ngoài geofence.
- FAIL khi cùng một khoảng cách/sai số cho hai kết quả khác nhau dù build/config giống nhau, khi app hiển thị trong phạm vi trong khi server từ chối, hoặc khi QR/BLE nâng ngoài geofence/mock thành `VALID`.
- Không PASS bài kiểm thử này nếu chỉ có Expo Go/demo attestation hoặc kết quả mô phỏng; attestation Android/iOS cần thiết bị thật và build native staging tương ứng.

**Bằng chứng nghiệm thu tối thiểu:**

- Ảnh màn hình mobile/admin tại từng mốc.
- Bảng tọa độ, khoảng cách, Accuracy và kết quả server.
- Request ID, thời điểm gửi, verdict attestation và trạng thái thiết bị.
- Lý do API/reason, kết quả REVIEW/VALID/REJECTED và record sau phiên.
- Git commit/build number, model thiết bị, OS, môi trường staging và người thực hiện.
- Không lưu QR token, Play Integrity raw token, App Attest assertion/private key hoặc secret trong báo cáo.

### 5.2. Benchmark k6 và phân tích năng lực hệ thống

#### 5.2.1. Môi trường đo

Các số liệu hiện có được lấy từ môi trường local Docker Desktop, gồm backend API replicas, worker, PostgreSQL, Redis và k6. Một số lượt chạy dùng load generator chung máy với các container nên có thể bị ảnh hưởng bởi tranh chấp CPU/WSL2. Đây **không phải** benchmark Linux native đã nghiệm thu và không nên dùng làm cam kết SLA.

`VU` là virtual user, không đồng nghĩa `request/second`; tốc độ request còn phụ thuộc thời gian chờ và kịch bản.

Khi trình bày kết quả chịu tải, cần tách ba câu hỏi: **API nhận request nhanh đến đâu**, **queue/worker drain nhanh đến đâu**, và **bao lâu dữ liệu attendance được ghi đầy đủ vào PostgreSQL**. Cơ chế Redis write-behind cải thiện việc tách request khỏi DB write; số liệu soak chứng minh request path ở lượt đo cụ thể, còn gate flush timeout cho thấy năng lực end-to-end chưa đạt tiêu chí nghiệm thu. Đây là kết luận chính về cải thiện và giới hạn hiện tại, không lấy p95 thấp hoặc 0 lỗi HTTP làm đại diện cho toàn pipeline.

Quy trình Linux-native tách load generator khỏi server: trên đích chạy PostgreSQL, Redis, API replicas, worker và Nginx; cổng benchmark nhận `TARGET_BASE_URL` từ máy phát tải LAN/VPC. Dùng `.perf-data/load-data.json` làm fixture có access token tạm, truyền qua kênh an toàn rồi xóa sau test. Mỗi run cần lưu k6 summary, metrics scrape từng API replica, `docker stats`, `docker compose ps`, cấu hình CPU/RAM và `checkInDatabaseReads`. Kịch bản có `prepare`, `load` và `verify`; `before-flush` kiểm tra queue/Redis stage, `after-flush` đợi review window và đối chiếu PostgreSQL, outbox, số dòng và duplicates.

**Cải tiến công cụ đo:** script `run-perf-baseline.mjs` đã được bổ sung
`readCounterMetric()` để đọc counter K6 theo đúng chuẩn metric thay vì áp dụng
sơ đồ đọc chung cho mọi metric; các counter `check_in_accepted` ở bước xác
nhận acceptance và phần tổng hợp Markdown được thống nhất dùng parser counter.
Đây là cải tiến tính chính xác của artifact/runner, không tự làm tăng khả năng
chịu tải của hệ thống. Khi chạy lại benchmark cần lưu K6 summary, command,
topology và phiên bản script để kết quả mới có thể truy nguyên.

#### 5.2.2. Các benchmark lịch sử trước ma trận Phase 6

Các kết quả trong mục này là những lượt benchmark local trước ma trận Phase 6, có cấu hình, image và thời lượng khác nhau. Giữ lại để truy nguyên lịch sử; không gộp hoặc dùng thay kết quả sizing cố định ở mục 5.2.4.

| Kịch bản          | Kết quả chính                                                                                                 | Đánh giá                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 150 req/s, 30 giây | HTTP p95 khoảng 11,28 ms; không ghi nhận lỗi/dropped trong lượt được báo cáo                          | Điểm bắt đầu thận trọng cho pilot local                                                      |
| 175 req/s, 60 giây | 10.501 check-in; HTTP p95 khoảng 24,85 ms; không lỗi/dropped; backlog tối đa khoảng 130 rồi về 0         | Lượt dài hơn cho thấy xử lý queue ổn trong điều kiện test này                           |
| 200 req/s, 30 giây | Một lượt 6.001 iteration, p95 206,99 ms, 38 lỗi (0,63%); một lượt lặp khác p95 13,43 ms, 0 lỗi         | Biến động lớn giữa các lượt ngắn                                                           |
| 200 req/s, 60 giây | 12.001 request; p95 khoảng 177,46 ms; không lỗi/dropped trong lượt đó; queue về 0                        | Một lượt đạt nhưng các lượt 200 req/s ngắn khác biến động, không đủ kết luận SLA |
| 250 req/s           | Thực tế khoảng 233,50 req/s; p95 khoảng 1,67 giây; lỗi khoảng 15,75%; 492 dropped; backlog có lúc 2.199 | Vượt vùng vận hành ổn định trong lượt này; Backpressure/queue pressure xuất hiện       |

##### Lượt kiểm tra 1.000 check-in đồng thời và 10 lecturer poller (2026-12-06)

Lượt chạy dùng fixture 1.000 participant, một session và 10 poller đọc live
attendance. Kịch bản tạo 1.000 check-in và 120 lần polling; cả 3.120 assertion
của k6 đều đạt, không có HTTP error. Chỉ số p95 ghi nhận:

| Chỉ số                     |  Kết quả | Đánh giá                         |
| ---------------------------- | ---------: | ----------------------------------- |
| Check-in end-to-end phía k6 | 3,06 giây | Vượt checkpoint trung gian 250 ms |
| `server_request_ms`        |   321,8 ms | Vượt checkpoint nội bộ 250 ms   |
| `server_handler_ms`        |   238,1 ms | Dưới checkpoint nội bộ 250 ms   |
| Lecturer polling             |   161,8 ms | 120/120 request thành công        |

Đối soát trước flush ghi nhận 1.000 attendance ở Redis buffer, PostgreSQL chưa
có attendance record, 1.000 attempt đã persist, queue/pending bằng 0 và không có
check-in database fallback read được instrument. Sau flush, PostgreSQL có đủ
1.000 record, Redis buffer/queue rỗng, không có record trùng; worker đã ghi
1.000 integrity checks, 2.000 history events, 2.000 audit logs và một webhook
delivery chứa 1.000 dòng. Kết quả này xác nhận tính toàn vẹn cho fixture local,
không chứng minh đạt SLA latency.

**Giới hạn của lượt đo:** benchmark 1.000 check-in phía trên dùng image local
cũ; tại thời điểm đó image mới chưa build được do lockfile không khớp với pnpm
11.12. Cấu hình package/lockfile sau đó đã được đồng bộ và image perf hiện tại
đã build thành công từ source checkout. Các số liệu mô phỏng mạng bên dưới dùng
image mới này; lượt 1.000 check-in cũ vẫn không phải kết quả nghiệm thu release.

##### Kiểm thử mạng mô phỏng trên image source hiện tại

Đã chạy lại `rate.js` sau khi build image perf từ source hiện tại. Stack có 3
API replica (mỗi replica giới hạn 2 CPU/2 GiB), worker 2 CPU/2 GiB, PostgreSQL
2 CPU/2 GiB và Redis 1 CPU/512 MiB. Mô phỏng chỉ áp dụng trong network namespace
của k6: delay 50 ms, jitter 10 ms và packet loss 0,25% mỗi chiều (xấp xỉ RTT
100 ms, jitter tổng 20 ms, loss tổng khoảng 0,5%). Đây là mô phỏng transport,
không thay thế kiểm thử trên Wi‑Fi/4G vật lý.

| Profile                       | Tải mục tiêu | Thời gian | Check-in request k6 |  HTTP p95 | HTTP lỗi / dropped | Kết quả |
| ----------------------------- | --------------: | ---------: | ------------------: | --------: | ------------------: | --------- |
| Không shaping (đối chứng) |       200 req/s |   60 giây |              12.001 |   8,74 ms |               0 / 0 | Đạt     |
| Không shaping (đối chứng) |       250 req/s |   30 giây |               7.501 |  31,40 ms |               0 / 0 | Đạt     |
| RTT ~100 ms                   |       150 req/s |   30 giây |               4.501 | 117,73 ms |               0 / 0 | Đạt     |
| RTT ~100 ms                   |       175 req/s |   60 giây |              10.501 | 117,66 ms |               0 / 0 | Đạt     |
| RTT ~100 ms                   |       200 req/s |   30 giây |               6.001 | 118,37 ms |               0 / 0 | Đạt     |
| RTT ~100 ms                   |       200 req/s |   60 giây |              12.001 | 118,74 ms |               0 / 0 | Đạt     |
| RTT ~100 ms                   |       250 req/s |   30 giây |               7.500 | 118,61 ms |               0 / 0 | Đạt     |

Tất cả lượt mô phỏng mạng đều đạt ngưỡng k6 `HTTP p95 < 250 ms`, không có
HTTP error, dropped iteration hay assertion thất bại. Ở 200 req/s trong 60
giây, p95 tăng khoảng 110 ms so với lượt đối chứng cùng cấu hình; đây là gần
với độ trễ mạng mô phỏng đã đặt. Lượt 250 req/s cũ trong bảng lịch sử từng
quá tải, nhưng không cùng lượt chạy có kiểm soát này; lượt mới với image hiện
tại và 3 API replica đạt 250 req/s trong 30 giây. Vì đây chỉ là các lượt local
ngắn, kết quả không xác định giới hạn tối đa và không phải SLA production.

```mermaid
xychart-beta
    title "HTTP p95 theo mức tải local (lượt lịch sử)"
    x-axis "Mức tải" ["150 req/s", "175 req/s", "200 req/s - 60s", "250 req/s"]
    y-axis "HTTP p95 (ms)" 0 --> 1800
    bar [11.28, 24.85, 177.46, 1670]
```

```mermaid
xychart-beta
    title "Số check-in/iteration ghi nhận (lượt lịch sử)"
    x-axis "Mức tải" ["150 req/s", "175 req/s", "200 req/s - 60s", "250 req/s"]
    y-axis "Số iteration" 0 --> 13000
    bar [4503, 10501, 12001, 7008]
```

Hai biểu đồ tách riêng độ trễ (ms) và số iteration của các lượt lịch sử để
tránh đặt hai đại lượng khác đơn vị lên cùng một trục. Trong lượt 250 req/s
lịch sử đó, throughput thực tế khoảng 233,50 req/s và có dropped
iterations/lỗi; không nên gộp kết quả này với lượt 250 req/s mô phỏng mạng
đã build lại và chạy với cấu hình được ghi riêng ở trên.

Các lượt burst 1.000 VU cũng cho thấy ảnh hưởng lớn của môi trường và cách đo:

| Lượt đo                  | Server `p95` | HTTP phía k6 `p95` | Lỗi | Diễn giải                                                                           |
| --------------------------- | -------------: | --------------------: | ---: | ------------------------------------------------------------------------------------- |
| Local burst, Docker Desktop |      117,18 ms |                1,64 s |   0% | Internal request dưới 250 ms nhưng client latency cao                              |
| Fastify + Redis Pipeline    |       98,21 ms |                1,97 s |   0% | Internal p95 giảm 16,2% so baseline Fastify/Express ghi nhận; HTTP latency vẫn cao |
| Phase 1, burst 1.000 VU     |      401,92 ms |                4,60 s |   0% | Không đạt mục tiêu latency, k6 thất bại ngưỡng p95                           |

Một kịch bản mixed-outcome riêng gửi 1.300 request với 0% lỗi HTTP; check-in p95 khoảng 2,09 giây và duyệt review p95 35,4 ms. Tỷ lệ lỗi bằng 0 trong một lượt không đồng nghĩa đạt SLA latency. `VU` không đồng nghĩa với `req/s`.

##### Burst 1.200 VU, phục hồi Redis và polling (lượt trước)

Kịch bản local trước đó mô tả 20 phiên × 60 sinh viên cùng 20 trình duyệt giảng viên giả lập polling. Kịch bản sử dụng Docker Desktop, không phải Linux native hoặc production benchmark.

| Chỉ số                  |                                       Kết quả ghi nhận | Diễn giải                                                         |
| ------------------------- | --------------------------------------------------------: | ------------------------------------------------------------------- |
| Check-in                  |                                             1.200 / 1.200 | Không có HTTP error; fixture được chấp nhận đủ số lượng |
| Lecturer polling          |                                        240 / 240 requests | 20 poller × 12 lượt trong 60 giây; snapshot hợp lệ            |
| API handler p95           |                                                    230 ms | Được đo tại interceptor; không đại diện cho end-to-end     |
| API request p95           |                                                    261 ms | Vượt checkpoint 250 ms                                            |
| Check-in end-to-end p95   |                                                4,01 giây | Chưa đạt checkpoint 250 ms hoặc mục tiêu 50 ms                |
| Nginx upstream header p95 |                                               4,006 giây | Chênh lệch lớn so với timing handler/request                    |
| Before-flush              |      1.200 present trong Redis; PostgreSQL 0; queue rỗng | Phù hợp hot buffer/write-behind                                   |
| After-flush               | 1.200 PostgreSQL records; buffer/queue rỗng; 0 duplicate | Đạt tính toàn vẹn cho fixture đã chạy                       |

Một lượt trước đó với 1.000 sinh viên ghi nhận 1.000/1.000 check-in và sau flush có 1.000 attendance record, buffer rỗng, 1.000 persisted attempts, 2.000 history events, 2.000 audit logs và 1.000 integrity checks. Lượt trước có 10 lecturer poller ghi nhận 1.000/1.000 check-in, 120/120 poll và 0% lỗi HTTP; check-in p95 2,99 giây, còn polling p95 67,27 ms. Lượt ngày 2026-12-06 được báo cáo riêng ở trên và có check-in p95 3,06 giây.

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

| Kịch bản                       | Fixture                                                    | Đo/kiểm chứng                                                                 | Trạng thái bằng chứng                                                                                            |
| -------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Burst chuẩn                     | 1.000 hoặc 1.200 VU; tùy chọn nhiều session            | Một check-in/VU, HTTP và server latency, queue, DB fallback, attempt integrity | Có lượt benchmark thực tế; kết quả không đồng nhất, xem bảng trên                                       |
| Multi-session + lecturer polling | 1.200 user trên 20 session, 60 user/session; 20 poller    | Check-in song song và live snapshot 5 giây/60 giây                            | Có script/quy trình; không dùng như một kết quả đo đã nghiệm thu nếu chưa lưu output run tương ứng |
| Mixed outcome                    | 75% inside, 15% boundary, 5% outside, 5% mock              | Review, hard reject, attempt limit, status/attempt/history/audit và flush       | Có một lượt cục bộ 1.300 request; các expected counts là kiểm chứng fixture, không phải công suất      |
| Race                             | Hai user chung device; hai request đồng thời cùng user | Unique device claim, idempotency, duplicate record và race condition            | Kịch bản kiểm thử riêng trong perf tooling                                                                      |
| Rate/read/roster                 | Arrival rate cố định; organizer reads; roster snapshot  | RPS ổn định, queue recovery, ETag/304 và roster completeness                 | Có k6 scripts chuyên biệt; cần chạy lại cho từng môi trường                                                |

Đối với burst 1.000 VU, kết quả k6 HTTP p95 cao hơn đáng kể `server_request_ms` p95: ví dụ 1,64–4,60 giây phía k6 so với 98–402 ms phía server. Các timing header thử nghiệm tách pre-handler, handler, request, proxy và client network; do vậy không được dùng riêng `server_request_ms` để tuyên bố người dùng cuối đạt SLA.

#### 5.2.3. Đối soát dữ liệu và ngưỡng vận hành pilot

Trong lượt đối soát 200 req/s kéo dài 60 giây ngày 2026-12-04 (không phải các
lượt network emulation mới) đã ghi nhận:

- `12.001` attempts.
- `24.002` history events.
- `24.002` audit logs.
- `12.001` integrity checks.
- Queue sau khi xử lý trở về 0.
- `checkInDatabaseReads` ghi nhận 0 fallback read trong workload test đó.

Đây là kết quả của một workload/test cụ thể, không chứng minh mọi dạng lỗi tiến trình/mạng/Redis đều không thể mất dữ liệu. `checkInDatabaseReads` là metric được instrument, không phải thống kê mọi SQL query.

##### Laptop Continuous Soak 30 phút (2026-12-08)

Đây là lượt chạy thực trên perf stack Docker Desktop của một laptop, không phải Linux native, staging hoặc kiểm thử qua mạng di động. Docker Desktop báo 12 CPU và khoảng 8,15 GiB RAM. Perf stack được xác nhận healthy trước khi đo; cấu hình là `3 API / 1 Worker`, pool `2/3`, `WORKER_SHARDS=2`, Backpressure `2000`; k6 chạy trên cùng host và tranh chấp tài nguyên với các service. Inspect container sau sự cố API exit 137 cho thấy `OOMKilled=false`, trường `Error` rỗng; log không đủ bằng chứng để kết luận nguyên nhân SIGKILL.

| Tiêu chí                                |                                                                                                Kết quả đo | Đánh giá                                    |
| ----------------------------------------- | -----------------------------------------------------------------------------------------------------------: | ---------------------------------------------- |
| Warm-up                                   |                                                                `40 req/s × 20s`; 800/800 request accepted | PASS                                           |
| Continuous soak                           |                                     `100 req/s × 1800s`; 180.001 sent/completed/accepted trên 10 session | Tải hoàn tất                                |
| Cooldown và tài nguyên                 |                                            Cooldown 20 giây sau flush; Docker stats lấy mẫu mỗi 10 giây | Đã chạy, artifacts lưu trong run           |
| HTTP/application errors, 503              |                                                                                                        0 / 0 | PASS                                           |
| HTTP 502 / transport / dropped iterations |                                                                                                    0 / 0 / 0 | PASS                                           |
| `tooManyClients` / duplicate            |                                                                                                        0 / 0 | PASS                                           |
| P95 / P99                                 |                                                                                           10.592 / 25.753 ms | P95 dưới ngưỡng 250 ms                     |
| Verifier chính thức (timeout 180s)      | Exit code 1; chỉ 4/10 session finalized, PostgreSQL 88.540/180.100 attendance rows; verifier buffer 108.060 | **FAIL**                                 |
| Gate cuối của runner                    |                       `integrityReconciled=false`, `performancePassed=false`, `laptopSoakPassed=false` | **FAIL nghiệm thu**                     |
| Recheck sau khi Worker drain              |  10/10 session finalized; 180.100 rows (180.001 present, 99 absent); buffer/queued/pending/duplicate đều 0 | PASS muộn; không thay thế gate chính thức |

Kết quả muộn còn ghi nhận 180.001 attempts, 360.002 history events, 360.002 audit logs, 180.001 integrity checks, 10 webhook deliveries và 180.100 webhook records. Trường `backlog/pending` của runner là `0/0` ngay ở lần kiểm tra đầu, nhưng buffer verifier vẫn còn 108.060; vì vậy không dùng hai trường này để kết luận flush đã hoàn tất. Chỉ recheck muộn mới xác nhận buffer về 0.

Đỉnh tài nguyên ghi nhận trong 201 mẫu mỗi service (khoảng 10 giây/mẫu):

| Service                | Peak CPU |     Peak RAM |
| ---------------------- | -------: | -----------: |
| API (tổng 3 replicas) |  277.86% |    843.2 MiB |
| Worker                 |  126.08% |    426.5 MiB |
| PostgreSQL             |   79.61% | 1,161.22 MiB |
| Redis                  |  101.18% |    363.2 MiB |

CPU Docker có thể vượt 100% do nhiều lõi; Redis dùng tối đa cấu hình `384 MiB`, peak đo được `363,2 MiB`. Lượt chạy cho thấy request hot path giữ được các chỉ số HTTP ở tải 100 req/s trên laptop đó, nhưng **chưa chứng minh toàn bộ hệ thống đạt nghiệm thu tải liên tục**, vì flush không hoàn tất trong timeout chính thức. Đối soát muộn chứng minh dữ liệu cuối cùng đầy đủ sau khi Worker có thêm thời gian, không xóa bỏ lỗi gate timeout. Cũng không thể khẳng định chính xác revision mã nguồn/image nếu thiếu commit SHA hoặc digest gắn với run.

Artifacts: [báo cáo chi tiết](./runs/laptop-soak-30m-report.md), [baseline result](./runs/20261208T052016398Z-20732/baseline-result.json), [gate check](./runs/20261208T052016398Z-20732/gate-check.json), [resource peaks](./runs/20261208T052016398Z-20732/metrics/resource-peaks-laptop-soak-r01.json), [resource graph](./runs/20261208T052016398Z-20732/metrics/resource-usage-laptop-soak-r01.svg), [late verification](./runs/20261208T052016398Z-20732/verify/verifier-after-flush-late.json).

**Sơ đồ triển khai và thực thi Laptop Continuous Soak**

```mermaid
flowchart TD
    HOST["Một laptop cá nhân<br/>Docker Desktop: 12 CPU, khoảng 8.15 GiB RAM"]
    STACK["Perf stack cùng host<br/>LB + 3 API (pool 2 mỗi replica) + 1 Worker (pool 3)<br/>WORKER_SHARDS=2; Backpressure=2000<br/>PostgreSQL + Redis + Prometheus + Grafana"]
    LIMITS["Cấu hình vàng tiết kiệm tài nguyên<br/>attempt/roster/final batch: 250/500/100"]
    READY{"Containers healthy<br/>và fixture/database test sẵn sàng?"}
    WARM["Warm-up k6<br/>40 req/s × 20s = 800 request"]
    LOAD["Soak k6 liên tục<br/>100 req/s × 1800s; 10 session fixture<br/>danh nghĩa 180.000 request; thực tế 180.001"]
    DRAIN["Sau tải: đóng/drain và flush<br/>cooldown 20s sau flush"]
    TEST["Gate kiểm tra<br/>0 lỗi 503/502/transport, 0 duplicate,<br/>tooManyClients=0, queue/pending=0<br/>và đối soát đầy đủ attendance/buffer"]
    PASS["PASS chỉ khi toàn bộ gate,<br/>bao gồm flush trong timeout, đạt"]
    FAIL["Kết quả chính thức: FAIL<br/>timeout 180s; 4/10 session finalized;<br/>88.540/180.100 attendance rows;<br/>verifier buffer 108.060"]
    LATE["Recheck sau khi Worker drain:<br/>10/10 session, 180.100 rows,<br/>buffer/queue/pending/duplicate = 0<br/>Không đổi FAIL ban đầu"]
    STATS["Trong lúc chạy: Docker stats mỗi 10s<br/>201 mẫu; lưu resource peaks và SVG"]
    K6["k6 chạy trên cùng laptop<br/>nên tranh chấp CPU/RAM với stack"]
    RECOMMEND["Khuyến nghị vận hành đơn máy: 80–100 req/s<br/>không phải SLA/công suất bảo đảm"]

    HOST --> STACK
    STACK --> LIMITS
    HOST --> K6
    K6 --> READY
    STACK --> READY
    READY -->|Có| WARM --> LOAD --> DRAIN --> TEST
    READY -->|Không| FAIL
    TEST -->|Đạt hết điều kiện| PASS
    TEST -->|Flush/verifier timeout| FAIL --> LATE
    LOAD -. thu thập song song .-> STATS
    LIMITS -. phạm vi khuyến nghị .-> RECOMMEND
```

`180.000` là số request danh nghĩa theo `100 × 1800`; con số thực tế `180.001` đến từ runner. P95/P99 của request không thay cho bước drain: tải HTTP đạt không đồng nghĩa toàn bộ pipeline đã persist. Runner backlog/pending `0/0` cũng không đủ để PASS khi verifier còn attendance buffer; gate phải kết thúc sau khi đối soát PostgreSQL và Redis.

Đối với pilot đơn máy, ngưỡng vận hành khuyến nghị là **`80–100 req/s`** (4.800–6.000 check-in/phút theo tốc độ nạp danh nghĩa), không phải cam kết năng lực. Mức 150 req/s được giữ làm kết quả benchmark tham chiếu ở cấu hình/lượt đo khác, không dùng làm ngưỡng mặc định cho laptop. `req/s × 60` chỉ là tốc độ nạp số học, không phải số sinh viên đồng thời hay SLA. Mục tiêu `p95 < 250 ms` cần đánh giá theo endpoint, tải, thời gian drain và môi trường.

##### Trạng thái các deliverable nghiệm thu

| Deliverable                | Bằng chứng hiện có                                                                                                                | Trạng thái                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Toàn vẹn sau flush       | 20 × 60, 1 × 1.000, mixed fixtures và late recheck 180.100 attendance xác nhận đủ record, buffer/queue rỗng, không duplicate | Đạt cho các fixture/recheck local; soak 30 phút fail gate timeout          |
| Latency/throughput         | Laptop soak `100 req/s × 1800s`: 0 HTTP errors, P95 10.592 ms; verifier chính thức hết hạn trước khi flush xong              | Request path đạt số đo lượt này; chưa đạt nghiệm thu end-to-end/SLA |
| Multi-session/live polling | 20 × 60 và 1 × 1.000 cùng poller đã chạy; trình duyệt tải 1.000 roster và poll khoảng 5 giây/lần                        | Chức năng hoạt động; chưa có telemetry DB read tích hợp               |
| Production configuration   | Có Redis persistence, pool config, rate limit, Compose secrets và staging checklist                                                 | Chưa production-ready; cần Linux native và attestation thiết bị thật     |
| Operations runbook         | Có benchmark guide, pilot runbook, backup/restore, health/metrics và incident guidance                                              | Đã có runbook ban đầu; sizing production chưa được nghiệm thu        |

#### 5.2.4. Báo cáo tổng hợp tối ưu hiệu năng Phase 1–7

Phần này tổng hợp các quyết định và kết quả của lộ trình tối ưu PostgreSQL/Redis/Worker, sizing và chuẩn bị staging. Các số liệu Phase 1–6 được đo trong perf stack local/Docker Desktop; chúng không phải SLA hoặc kết quả nghiệm thu production. Phase 7 đã tạo quy trình triển khai/hoàn tác nhưng **chưa triển khai lên staging**.

##### 5.2.4.1. Baseline và nguyên tắc đo

- Baseline Phase 1 là run `20261207T062215418Z-22664`: 3 API replicas, 1 Worker, internal 150 req/s × 60 giây, HTTP P95 khoảng 5.54–6.99 ms, không có HTTP error hoặc duplicate. PostgreSQL `max_connections=100`; CPU đỉnh baseline được ghi nhận 83.43%.
- Ma trận Phase 1 dùng fixture/session mới cho mỗi repeat và cooldown 15 giây sau flush. Từ Phase 3 trở đi có warm-up trước các lượt đo; Phase 6 dùng warm-up `40 req/s × 20s` và cooldown 20 giây.
- Tiêu chí ổn định P95 là **relative spread ≤20% HOẶC absolute spread ≤5.0 ms**. Vì đây là điều kiện OR, spread tuyệt đối nhỏ có thể đạt dù tỷ lệ tương đối cao.
- `too many clients`, HTTP errors, dropped iteration, duplicate và backlog sau flush được kiểm tra riêng. HTTP 503 do Backpressure được tính là lỗi ứng dụng; 502/transport errors là lỗi hạ tầng.
- Cấu hình attempt queue, roster buffer và final attendance flush là ba tham số độc lập `250 / 500 / 100`; không gộp thành một batch size.

##### 5.2.4.2. Phase 1 — PostgreSQL connection pool

Prisma dùng PrismaPg adapter; pool API và Worker được cấu hình riêng. Tính ngân sách cần tính hai Prisma pools cho mỗi process, một tool pool và 15 kết nối dự phòng quản trị:

`2 × ((3 API × Pool_API) + (1 Worker × Pool_Worker)) + 1 tool + 15 reserve < 100`

| Tier            | Pool API / Worker | Ngân sách tối đa | HTTP P95 qua 3 lần (ms)        |                    DB CPU tối đa | Active/idle đỉnh | Kết quả                                 |
| --------------- | ----------------: | -------------------: | ------------------------------- | ---------------------------------: | -----------------: | ----------------------------------------- |
| **Small** |   **2 / 3** |     **34/100** | **9.945 / 6.336 / 7.501** | **48.12%** (baseline 83.43%) |              1 / 6 | **Chọn** — thấp nhất đạt gate |
| Medium          |             4 / 6 |               52/100 | 8.532 / 6.389 / 6.118           |                             43.93% |              1 / 6 | Đạt; giữ làm cấu hình rollback      |
| Large           |            8 / 12 |               88/100 | 11.663 / 6.424 / 6.529          |                             45.66% |              1 / 5 | Không đạt repeatability                |

Các tier đều không ghi nhận lỗi `too many clients`, lock wait hoặc client đang chờ pool tại thời điểm quan sát. Không diễn giải pool-acquire-wait là 0 ms nếu histogram không có mẫu. Cấu hình 15/15 cũ có ngân sách 136/100, vượt `max_connections`, không dùng để rollback. Mặc định vận hành được chốt ở Small; Medium 4/6 là rollback an toàn.

##### 5.2.4.3. Phase 2 — Truy vấn và index PostgreSQL

Đối chiếu Prisma schema và bảng vật lý: `AttendanceRecord → attendance_records`, `AttendanceAttempt → attendance_attempts`, `AttendanceHistoryEvent → attendance_history_events`, `AuditLog → audit_logs`. Các index hiện hữu đã phục vụ bộ lọc session/user trong workload đã đo. Phát hiện khác biệt schema/live index, nhưng không có bằng chứng query nóng cần index mới.

| Truy vấn/luồng                           | Kế hoạch đo được                                                                                            | Kết luận                                                                                        |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Attendance theo session                    | Bitmap Index Scan qua unique `(session_id,user_id)`; khoảng 32 ms; sort khoảng 4.3 MB khi trả toàn bộ rows | Không có Seq Scan trên bảng attendance lớn; sort là chi phí trả tập kết quả rất rộng |
| Attempts theo result                       | Bitmap Index Scan trên index session/user/timestamp; khoảng 191 ms gồm aggregation                             | Không thêm index chỉ để tối ưu phép tổng hợp đọc                                      |
| Attempts/history mới nhất                | Dùng index hiện có, sau đó external sort khoảng 2.5/3.0 MB; khoảng 37/325 ms                               | Chưa chứng minh index khác cải thiện ròng so với write amplification                       |
| Chi tiết user của toàn bộ participants | Record lookup index-only; quét `users` vì truy vấn yêu cầu gần như toàn bộ users                       | Không phải truy vấn ghi nóng; cần cân nhắc giới hạn/pagination payload riêng            |

Tổng `pg_stat_statements.total_exec_time` của các câu ghi trong một lần chạy, tính bằng ms (không phải latency của một câu lệnh đơn):

| Bảng/luồng ghi              | Baseline | Phase 1 Small | Phase 2 trước index |
| ----------------------------- | -------: | ------------: | --------------------: |
| `attendance_records`        |    1,332 |         2,661 |                 1,988 |
| `attendance_attempts`       |      980 |         1,639 |                 1,670 |
| `attendance_history_events` |    3,511 |         6,283 |                 5,476 |
| `audit_logs`                |    2,139 |         5,011 |                 5,007 |
| `device_integrity_checks`   |    1,385 |         3,226 |                 4,435 |

`pg_stat_statements` cho thấy phần lớn tổng execution time thuộc các câu insert/batch vào attendance, attempts, history, audit và device integrity; số liệu giữa các run dao động và không tự chứng minh cần index. Không tạo migration/index mới. Giữ bản sửa session-detail để chia nhỏ lookup registered-device, giới hạn tối đa 25.000 user/device pairs (50.000 bind values/query), tránh giới hạn bind parameter PostgreSQL.

Ba repeat 150 req/s đạt đối soát nhưng HTTP P95 là `21.655 / 9.108 / 6.811 ms`, spread 14.844 ms nên **không đạt repeatability**. Pool-waiting clients và lock waits là 0; pool-acquire histogram không có mẫu hợp lệ. Read workload cơ bản đạt khoảng 3.07 ms P95; truy vấn detail lớn trả payload khoảng 319 MB, 5 lần đọc/30 giây với P95 khoảng 6.55 giây. Kết luận là không thêm index, không phải hiệu năng đọc lớn đã được tối ưu.

##### 5.2.4.4. Phase 3 — Worker, shard và batch

Ma trận giữ pool 2/3, topology 3 API, các batch 250/500/100 và Redis. Kết quả cho workload internal 150 req/s × 60 giây:

| Worker / shards | HTTP P95 qua 3 lần (ms)         |            Spread |  DB CPU tối đa | Worker CPU tối đa |  Queue đỉnh | Quyết định                                         |
| --------------- | -------------------------------- | ----------------: | ---------------: | ------------------: | ------------: | ----------------------------------------------------- |
| 1 / 1           | 9.503 / 13.661 / 10.983          |           4.16 ms |           48.07% |              94.90% |           257 | Baseline so sánh                                     |
| 2 / 1           | 9.426 / 8.935 / 9.875            |           0.94 ms |          110.53% |              82.52% |           177 | Không chọn; thêm Worker, DB CPU cao                |
| **1 / 2** | **10.409 / 7.932 / 8.134** | **2.48 ms** | **57.98%** |    **69.28%** | **190** | **Chọn — đạt ngưỡng tuyệt đối ≤5 ms** |
| 1 / 4           | 9.268 / 17.111 / 7.617           |           9.49 ms |           61.71% |             142.13% |           300 | Không đạt repeatability                            |
| 2 / 2           | 14.097 / 11.048 / 7.802          |           6.29 ms |           79.37% |                  — |           104 | Không đạt repeatability                            |
| 2 / 4           | 8.663 / 8.504 / 7.493            |           1.17 ms |           90.10% |                  — |           117 | Đạt nhưng không cần thêm Worker                 |

Cấu hình chọn là 3 API / 1 Worker / `WORKER_SHARDS=2`, pool 2/3, batches 250/500/100, poll 250 ms. Flush P95 tối đa đo được 0.477 giây, DB lock wait 0, không có lỗi `too many clients`. Thử riêng attempt batch 500 cho HTTP P95 `8.604 / 7.847 / 14.157 ms`, spread 6.31 ms và drift tương đối 80.43%; không đạt repeatability nên giữ 250. Thử restart Worker khi backlog 144: hồi phục sau khoảng 8.95 giây; sau flush có 9.001 attempts, duplicate 0, pending/queue/backlog 0.

##### 5.2.4.5. Phase 4 — Quyết định PgBouncer

**Không triển khai PgBouncer ở cấu hình hiện tại.** Ngân sách pool Small là 34/100; pool-waiting-client bằng 0 trong các phép đo có gauge, không có lỗi kết nối hoặc `too many clients`. `pg_stat_activity` ghi nhận đỉnh thực tế 7 connections (không phải 6 như ước tính ban đầu), vẫn thấp so với giới hạn 100. PgBouncer chưa được benchmark; quyết định dựa trên việc chưa có dấu hiệu nghẽn pool đủ để biện minh thêm proxy/hop mạng.

Đánh giá lại nếu mở rộng quá 15 API replicas, ngân sách/tải tiến gần 80% `max_connections`, pool wait duy trì lớn hơn 0 hoặc xuất hiện lỗi cạn kết nối. Redis Sentinel chỉ cung cấp HA/failover, không chia tải.

##### 5.2.4.6. Phase 5 — Redis key patterns và Redis Cluster

Runtime vẫn là Redis Standalone (có thể dùng Sentinel), ioredis thường; không chuyển key hoặc bật Cluster. Kiểm toán mã cho thấy chưa có hash tags `{...}`. Một số Lua đa khóa sẽ gây `CROSSSLOT` nếu chuyển thẳng sang Cluster:

| Nhóm thao tác                       | Key patterns hiện tại (rút gọn)                                                                                                                                         | Rủi ro khi chuyển Cluster                                                                                    |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Check-in/attempt queue                | `attendance:attempts:pending`, `...:pending-index`, `...:queue`, `...:queue:shard:<n>`, `...:count:<session>:<user>`                                              | Các script create/complete/ack/promote/park và khởi tạo shard index thao tác nhiều slot                  |
| Buffer/check-in/session flush         | `attendance:buffer:<session>`, `...:buffer-flushing:<session>`, `...:buffer-version:<session>`, `attendance:open-buffers`, `attendance:device:<session>:<device>` | Multi-key script chéo slot; global `open-buffers` không đồng slot với mỗi phiên                       |
| Rate limit/scheduler                  | `rate_limit:<key>`; `scheduler:index`, `scheduler:data`, `scheduler:lock:<job>`                                                                                     | Device guard gửi nhiều dimension trong một script; scheduler scripts dùng index/data/lock khác key        |
| Nonce, attestation, lease và webhook | `attendance:attestation:challenge:<nonce>`, `attendance:app-attest:<user>:<device>`, lease/lock theo một key                                                           | Các script một key không gặp CROSSSLOT; pipeline nhiều key cần Cluster-aware client nhưng không atomic |

Tag `{sessionId}` có thể đồng vị trí buffer của một phiên nhưng gom toàn bộ người dùng cùng phiên vào một slot, tạo nguy cơ hot slot. Chia tải phiên lớn cần thiết kế tag composite như `{sessionId:participantShard}` và thay đổi flush thành điều phối nhiều shard; không thể giữ một Lua atomic toàn phiên xuyên nhiều slot. Trước khi di trú cần Cluster-aware client, script một-slot, migration versioned/idempotent, drain queue, đối soát counts/TTL và kế hoạch rollback. Đây là khuyến nghị tương lai, không phải thay đổi runtime đã triển khai.

##### 5.2.4.7. Phase 6 — Ma trận sizing cố định

Runtime cố định: 3 API / 1 Worker / shard 2 / pool 2/3 / batch 250-500-100 / Redis Standalone. Mỗi run dùng fixture/session mới; Backpressure, rate limit và integrity checks luôn bật. Lỗi 503 dưới đây là Backpressure; tất cả kịch bản ghi nhận 0 lỗi 502/transport, `tooManyClients=0`, duplicates 0 và queue/backlog sau flush bằng 0.

| Kịch bản                                  | HTTP P95 qua các lượt (ms) | P99 qua các lượt (ms)    |              Accepted req/s | Lỗi ứng dụng 503 | Queue đỉnh / flush P95 đỉnh | Kết luận                                             |
| ------------------------------------------- | ----------------------------- | --------------------------- | --------------------------: | ------------------: | ------------------------------: | ------------------------------------------------------ |
| Pilot `150 × 60s`, lượt đầu          | 9.287 / 7.208 / 7.594         | 20.570 / 13.702 / 10.641    | 150.000 / 150.017 / 150.000 |                   0 |                    168 / 0.975s | Đạt loạt này; spread 2.080 ms                      |
| Pilot kiểm tra lại `150 × 60s`         | 18.654 / 10.479 / 9.958       | 49.277 / 29.288 / 18.595    |         150.017 mỗi lượt |                   0 |                    264 / 0.767s | Không đạt repeatability; spread 8.697 ms            |
| Target `200 × 300s`                      | 7.633 / 9.328 / 88.236        | 15.084 / 35.698 / 432.804   | 200.000 / 200.000 / 193.667 | 1.902 (ở lượt 3) |                  2.135 / 4.025s | Không đạt; queue vượt ngưỡng 2.000              |
| Stress `250 × 300s`                      | 10.703 / 20.203 / 7.914       | 31.804 / 52.293 / 21.622    | 250.003 / 250.003 / 250.000 |                   0 |                    711 / 1.450s | Không lỗi nhưng P95 không ổn định               |
| Mạng di động RTT ~100 ms, `200 × 60s` | 123.780 / 123.181 / 118.448   | 143.590 / 141.937 / 122.696 |         200.017 mỗi lượt |                   0 |                    352 / 0.963s | Relative spread 4.50%; đạt tương đối             |
| Soak chuẩn repo `200 × 300s`, 3 lượt  | 7.309 / 20.767 / 11.789       | 12.806 / 86.628 / 32.646    |         200.000 mỗi lượt |                   0 |                  1.271 / 2.015s | Integrity đạt, P95 không ổn định; tổng 15 phút |
| Burst `300 × 30s`, 3 lượt              | 461.859 / 48.323 / 282.299    | 731.904 / 143.553 / 903.876 | 249.433 / 284.833 / 290.800 |         2.249 tổng |                  2.128 / 3.688s | Không đạt; backlog về 0 sau ~9–12s                |

Runner network/soak dùng một warm-up trước chuỗi profile, không warm-up riêng giữa từng profile; kết quả được báo riêng, không gộp Pilot kiểm tra lại với loạt đầu. Soak là 3 × 5 phút, **không phải một lượt continuous 30 phút**. Burst runner không có client retry nên không có số liệu retry. Đây là các giới hạn cần giữ khi diễn giải bảng.

Đối soát tiêu biểu: Target sau flush có 58.100 attempts, 60.100 attendance rows và 116.200 history/audit mỗi loại; mỗi lượt Soak có 60.000 attempts, 60.100 attendance rows và 120.000 history/audit mỗi loại. Network có 12.001 attempts, 12.100 attendance rows và 24.002 history/audit mỗi loại. Tất cả đều không duplicate, queue/pending/backlog sau flush bằng 0; lỗi `too many clients` bằng 0.

CPU/RAM đỉnh theo container trong các profile: Pilot gộp lượt đầu/kiểm tra lại API 72.14%/307.6 MiB, Worker 80.14%/375.1 MiB, PostgreSQL 49.40%/515.4 MiB, Redis 99.67%/279.3 MiB. Target: API 161.69%/347.0 MiB, Worker 155.82%/515.5 MiB, PostgreSQL 135.65%/978.1 MiB, Redis 123.68%/302.8 MiB. Stress: API 84.62%/355.6 MiB, Worker 101.65%/597.3 MiB, PostgreSQL 122.53%/725.1 MiB, Redis 100.25%/348.1 MiB. Network: API 80.89%/319.0 MiB, Worker 71.76%/419.4 MiB, PostgreSQL 80.40%/368.2 MiB, Redis 41.35%/286.4 MiB. Soak: API 190.59%/327.3 MiB, Worker 100.30%/529.2 MiB, PostgreSQL 69.43%/885.2 MiB, Redis 102.11%/374.1 MiB. Burst: API 104.59%/310.2 MiB, Worker 101.93%/505.6 MiB, PostgreSQL 57.07%/210.6 MiB, Redis 97.00%/306.7 MiB. CPU là phần trăm theo một logical CPU và có thể vượt 100% trong container nhiều core; Redis đạt/xấp xỉ 100% ở nhiều profile, cần theo dõi headroom. Trong Soak, PostgreSQL RAM tăng giữa các lượt nhưng thời lượng 15 phút không đủ để kết luận memory leak.

**Kết luận sizing:** 150 req/s chỉ là mức trần Pilot thận trọng để bắt đầu có giám sát, không phải năng lực bảo đảm. 200 req/s không ổn định và có 503; 250 req/s không phát sinh lỗi ở lượt Stress nhưng P95 không lặp lại; 300 req/s Burst kích hoạt Backpressure. Tất cả fixture đã đối soát sạch sau flush, nhưng điều đó không thay thế kiểm thử failure mode hay soak dài hạn.

##### 5.2.4.8. Phase 7 — Staging rollout, rollback và cổng Pilot

Cấu hình đích được ghi nhận: 3 API replicas / 1 Worker / `WORKER_SHARDS=2`; pool API/Worker 2/3; batch attempt/roster/final flush 250/500/100; Redis Standalone/Sentinel, không PgBouncer; Backpressure 2.000, rate limit và integrity checks bật. Perf Compose đã dùng giới hạn mẫu API/Worker/PostgreSQL 2 CPU và 2 GiB, Redis 1 CPU và 512 MiB; đây là giới hạn benchmark, không mặc định là sizing production.

Quy trình lên staging theo từng nhóm thay đổi: pool PostgreSQL → truy vấn/index → Worker/shard/batch. Mỗi đợt phải lưu commit, Docker image digest, sao lưu cấu hình liền trước; chạy smoke test, benchmark xác nhận ngắn ở 150 req/s, chốt phiên và kiểm tra `duplicates=0`, `backlog=0`. Trước mọi thay đổi `WORKER_SHARDS`, drain queue, dừng đồng bộ toàn bộ API và Worker, cập nhật chung một giá trị rồi mới khởi động lại; không để producer/consumer chạy khác shard mapping.

Rollback pool về Medium 4/6 có ngân sách 52/100. Rollback shard yêu cầu drain và dừng đồng bộ writers/workers; nếu Redis queue còn tồn đọng thì tiếp tục drain hoặc giữ tiến trình cùng mapping cũ, không xóa queue để “làm sạch”. Chỉ xem xét xả khẩn cấp theo runbook và sau khi đã ghi nhận/đối soát dữ liệu.

**Cổng Pilot hiện chưa mở:** Phase 6 cho thấy Pilot repeat không ổn định. Laptop Continuous Soak 30 phút đã chạy ngày 2026-12-08 trên Docker Desktop, nhưng verifier chính thức hết hạn trước khi hoàn tất flush; kết quả không phải PASS end-to-end và không thay thế soak Linux/Staging với k6 ở host riêng. Kiểm thử thiết bị thật Play Integrity/App Attest và Redis Sentinel failover cũng còn là điều kiện vận hành. Hoàn tất các điều kiện này trước khi tải lớp học phần thực tế. Sổ tay từng bước và lệnh thao tác nằm tại [`docs/STAGING_ROLLOUT_AND_ROLLBACK.md`](./docs/STAGING_ROLLOUT_AND_ROLLBACK.md); hướng dẫn benchmark tại [`server/attendance/perf/README.md`](./server/attendance/perf/README.md).

Các báo cáo/run artifacts định lượng Phase 1–6 hiện được lưu cục bộ dưới `runs/` và bị Git ignore; không đảm bảo được phân phối cùng repository. Khi bàn giao cần archive các tệp summary/CSV/JSON và raw k6/metrics lên kho artifact nội bộ có quyền truy cập phù hợp, không commit fixture/token hoặc secret.

##### 5.2.5. Kết quả Laptop Continuous Soak 30 phút mới nhất (2026-12-22)

Sau khi khử toàn bộ fallback đọc DB trên hot path load-test (`checkInDatabaseReads = 0`) và nới ngưỡng persistence của Redis trong `docker-compose.perf.yml`, hai lượt soak 30 phút (`100 req/s × 1800s`, 10 session, `180.100` user, `3 API / 1 Worker / 2 shards`, pool `2/3`) đã chạy hoàn tất end-to-end và **PASS toàn bộ gate của profile `laptop-soak`**:

| Chỉ số                                            | Run `20261213T032905808Z-15524` *(cũ)* | Run `20261222T015314636Z-3940` *(Redis mặc định)* | Run `20261222T024332074Z-26600` *(mới nhất — sau nới Redis)* |
| --------------------------------------------------- | ------------------------------------------: | -------------------------------------------------------: | -------------------------------------------------------------------: |
| Sent / Completed / Accepted                         |                 180.001 / 180.001 / 180.001 |                              180.001 / 180.001 / 180.001 |                                **180.001 / 180.001 / 180.001** |
| Warm-up P95 (40 req/s × 20s)                       |                                    6.183 ms |                                                 8.086 ms |                                                             8.960 ms |
| **Soak HTTP P95** *(ngưỡng `< 250 ms`)* |                                   18.217 ms |                                                12.189 ms |                                                   **9.662 ms** |
| **Soak HTTP P99**                             |                                   75.594 ms |                                                26.797 ms |                                                  **18.447 ms** |
| HTTP errors / 503 / 502 / transport                 |                               0 / 0 / 0 / 0 |                                            0 / 0 / 0 / 0 |                                              **0 / 0 / 0 / 0** |
| Dropped / Duplicate / `tooManyClients`            |                                   0 / 0 / 0 |                                                0 / 0 / 0 |                                                  **0 / 0 / 0** |
| `databaseFallbackReads`                           |                                           0 |                                                        0 |                                                          **0** |
| Attempts / Attendance / History / Audit             |       180.001 / 180.100 / 360.002 / 360.002 |                    180.001 / 180.100 / 360.002 / 360.002 |                      **180.001 / 180.100 / 360.002 / 360.002** |
| Queue / Pending sau flush                           |                                       0 / 0 |                                                    0 / 0 |                                                      **0 / 0** |
| `rdb_saves` / `aof_rewrites`                    |                                          — |                                                   6 / 10 |                                                      **1 / 4** |
| Redis CPU (Median / Avg / Peak)                     |                                          — |                                 10.60% / 12.96% / 99.74% |                                   **10.21% / 12.13% / 99.88%** |
| API / Worker / PG Peak CPU                          |                                          — |                               183.10% / 87.33% / 134.70% |                                           180.75% / 79.77% / 143.60% |
| API / Worker / PG / Redis Peak RAM                  |                                          — |                     902.5 / 465.2 / 1.332,22 / 207,3 MiB |                          942.8 / 453.8 / **974.7** / 236.6 MiB |
| Gate `laptopSoakPassed` / `integrityReconciled` |                                 PASS / PASS |                                              PASS / PASS |                                                **PASS / PASS** |
| `readyForPhase1` *(repeatability ≥ 3 lượt)*  |                                   `false` |                                                `false` |                                                            `false` |

> **Giải thích gai CPU Redis (~99.8%):** Dữ liệu 187–189 mẫu `docker-stats.csv` cho thấy CPU trung vị của Redis chỉ **`10.21%`** (trung bình `12.13%`, P95 `25.16%`) và `aof_delayed_fsync = 0`. Đỉnh `~99.8%` chỉ xuất hiện thoáng qua trong 2–3 mẫu khi Redis `fork` tiến trình con thực hiện RDB snapshot hoặc AOF rewrite (`docker stats` cộng cả CPU tiến trình con vào CPU container). Sau khi đổi `--save 1800 1000`, `--auto-aof-rewrite-percentage 200`, `--auto-aof-rewrite-min-size 256mb`, số lần `rdb_saves` giảm từ **6 → 1**, `aof_rewrites` giảm từ **10 → 4**, `P95` giảm từ **12.189 → 9.662 ms**, `P99` giảm từ **26.797 → 18.447 ms** và RAM đỉnh PostgreSQL giảm từ **1.332 → 974,7 MiB**.

> **Giới hạn nghiệm thu:** Mỗi lượt soak mới chỉ chạy 1 repetition (`NOT ASSESSED` repeatability) và `k6` chạy chung host Docker Desktop với server stack, nên kết quả chỉ chứng minh tính ổn định local ở cấu hình tương ứng; chưa thay thế benchmark Linux-native tách máy phát tải hoặc SLA production.

### 5.3. Pilot Runbook và nghiệm thu thiết bị thật

Runbook vận hành chi tiết nằm trong [`docs/PILOT_RUNBOOK.md`](./docs/PILOT_RUNBOOK.md). Checklist ngắn trước pilot:

1. Kiểm tra `ATTENDANCE_POLICY_PATH`, schema policy, rate limit và ngưỡng backpressure; thay đổi policy cần restart API/worker phù hợp.
2. Đồng bộ `WORKER_SHARDS` giữa các tiến trình và xác nhận shard/lock hoạt động.
3. Xác nhận PostgreSQL, Redis (standalone/Sentinel), backup gần nhất và dashboard Prometheus/Grafana.
4. Xác nhận credentials staging Play Integrity/App Attest, package/bundle ID và test trên thiết bị thật.
5. Nếu bật BLE, cài native development/release build thay vì Expo Go; cấp quyền scan/advertise, kiểm tra hai thiết bị có Bluetooth, thử phát ở foreground và xác nhận đúng session/tầng/RSSI. Hiệu chuẩn threshold tại phòng học; không xem kiểm thử unit hoặc RSSI là chứng minh đúng tầng.
6. Thực hiện check-in thử ở ngoài/trong geofence, vị trí accuracy kém, thiết bị không đủ integrity và luồng QR dự phòng.
7. Khi backlog tăng hoặc 503 xuất hiện, kiểm tra queue, flush duration, worker logs, Redis và DB trước khi tăng tải; không tắt Backpressure để che lỗi.
8. Mọi chỉnh sửa attendance thủ công phải có quyền phù hợp và AuditLog.
9. Diễn tập Redis failover và restore dữ liệu trên môi trường staging trước khi phụ thuộc vào quy trình trong sự cố thật.
10. Khi pilot cần reset password, xác nhận SMTP/From domain, `EMAIL_VERIFICATION_SECRET` riêng môi trường, Redis OTP/cooldown, email đã xác minh và account active. Thử đúng một OTP, OTP sai quá 5 lần, gửi lại sau 60 giây, OTP hết hạn sau 5 phút và kiểm tra refresh session cũ không còn dùng được.

Mã QR động có thể là phương án dự phòng tại giảng đường nếu được hỗ trợ/cấu hình cho phiên; không nên hiểu là bỏ toàn bộ xác thực và audit. Cuối học kỳ cần backup, restore kiểm chứng, đối soát attendance với roster và giữ lại audit theo chính sách lưu trữ.

### 5.4. Kết luận và hướng phát triển tiếp theo

#### Nợ kỹ thuật còn tồn đọng

| Hạng mục                        | Hiện trạng                                                                                                                                                                                                                                                                                 | Hướng xử lý trước khi production                                                                                                                                         |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| End-to-end latency                | Lượt 1.000 check-in + 10 poller dùng image cũ, p95 3,06 giây; image source mới đã build và các lượt RTT ~100 ms đạt p95 118–119 ms đến 250 req/s                                                                                                                            | Chạy lại burst 1.000 check-in trên image mới; tách kết quả từng tầng và profile CPU/Event Loop/Redis/Nginx/PostgreSQL trên Linux native                             |
| Hardware attestation thật        | Android/iOS có implementation và staging checklist; chưa có chứng cứ thiết bị thật                                                                                                                                                                                                  | Nghiệm thu Google/Apple credentials, nonce, replay counter, root/emulator và device verdict                                                                                  |
| Redis Sentinel HA                 | Có compose minh họa và RedisModule hỗ trợ Sentinel; chưa failover production                                                                                                                                                                                                           | Diễn tập split/network partition, bầu master, reconnect và recovery queue                                                                                                  |
| Policy runtime                    | Policy JSONC và file mẫu có; một số trường chưa nối đầy đủ                                                                                                                                                                                                                      | Kết thúc schema/validation/runtime binding hoặc tách rõ trường chỉ theo dõi tương lai                                                                               |
| Dashboard realtime                | Live session dùng smart polling khoảng 5 giây; không có WebSocket/SSE hoàn chỉnh                                                                                                                                                                                                      | Chọn polling hoặc realtime transport theo SLA; đo tải khi trạng thái thay đổi đồng loạt                                                                             |
| Sizing production                 | Chưa có số user/phiên thực tế, CPU/RAM/IOPS production và network topology                                                                                                                                                                                                            | Thu thập dữ liệu vận hành, chạy máy phát tải riêng và lập sizing theo percentile                                                                                   |
| Dashboard route coverage          | Router `App.tsx` đang mount đầy đủ `/login`, `/change-password`, `/dashboard`, `/absence-statistics`, `/my-courses`, `/sessions/*`, `/course-sections`, `/locations`, `/users`, `/devices`, `/profile`; file cũ `routes/AppRoutes.tsx` chưa được gỡ bỏ | Gỡ bỏ `routes/AppRoutes.tsx` cũ để tránh nhầm lẫn, bổ sung role guard rõ ràng phía UI và smoke test từng route trên build release                             |
| Hai pool `PrismaService`        | `AppModule` đang nạp đồng thời `DatabaseModule` (`common/database/prisma.service.ts`) và `PrismaModule` (`prisma/prisma.service.ts`), làm mỗi process mở `2 × DB_POOL_MAX` kết nối                                                                                   | Hợp nhất về một `PrismaService` duy nhất để đơn giản hóa quản lý ngân sách connection pool và metric                                                         |
| Mật khẩu mặc định khi import | Luồng nạp roster đồng bộ mật khẩu về MSSV theo yêu cầu hiện tại; MSSV là giá trị dễ đoán                                                                                                                                                                                   | Bắt buộc đổi mật khẩu lần đầu hoặc chuyển sang liên kết/mã kích hoạt dùng một lần trước production                                                        |
| Tính lặp lại của image build  | `pnpm install --frozen-lockfile` và build perf image từ checkout hiện tại đã thành công sau khi đồng bộ cấu hình overrides                                                                                                                                                    | Xác nhận lại build image trong CI sạch và giữ kiểm tra lockfile trước benchmark/release                                                                               |
| Nghiệm thu quên mật khẩu      | Backend/mobile OTP, unit test và shared contract đã triển khai; SMTP/Redis/email account staging chưa chứng minh end-to-end                                                                                                                                                            | Xác nhận email thật, TTL/cooldown, giới hạn sai, thu hồi refresh session, chống enumeration và key rotation                                                            |
| BLE native và hiệu chuẩn tầng | Backend token/policy, Android/iOS module source, mobile flow và dashboard cấu hình/summary đã có; chưa có native build hoặc đo radio trên thiết bị thật                                                                                                                        | Build APK/iOS native phù hợp, test permission/foreground/background và BLE scan/advertise; đo RSSI tại phòng, hành lang, tầng trên/dưới rồi hiệu chỉnh threshold |

Monorepo hiện có các thành phần cốt lõi cho một hệ thống điểm danh đa nền tảng: API NestJS, client Expo, dashboard React/Vite, shared contracts, PostgreSQL/Prisma, Redis queue, policy JSONC, backpressure, Event Loop/Prometheus metrics, worker shard, cấu hình Sentinel, CI và backup/restore workflow.

Các hạng mục cần hoàn thiện trước khi tuyên bố sẵn sàng triển khai toàn trường:

1. Đồng bộ manifest/lockfile để build image mới tái lập được; chạy lại workload 1.000 check-in trên image hiện tại, sau đó benchmark Linux native với k6 ở host riêng và profile Event Loop, CPU, Redis, PostgreSQL.
2. Triển khai/diễn tập Sentinel failover, kiểm tra persistence, network partition, phục hồi và bảo mật secret/TLS.
3. Nghiệm thu Play Integrity và Apple App Attest với token/assertion thiết bị thật trên staging; lưu bằng chứng và kiểm tra verifier end-to-end.
4. Nối đầy đủ các policy fields còn chưa tác động runtime hoặc tài liệu hóa rõ trường nào chỉ dành cho tương lai.
5. Chạy lại toàn bộ E2E/backup-restore trước release và thực hiện diễn tập khôi phục có người chịu trách nhiệm.
6. Pilot 1–2 khoa/lớp học phần, theo dõi backlog, tỷ lệ VALID/REVIEW/REJECTED, khiếu nại, lỗi thiết bị và chất lượng GPS trước khi mở rộng.
7. Chỉ xem xét nhận diện khuôn mặt hoặc yếu tố sinh trắc học sau khi đánh giá pháp lý, quyền riêng tư, bảo mật dữ liệu và sự đồng thuận.
8. Smoke test luồng quên mật khẩu trên staging bằng email thật; xác nhận OTP TTL/cooldown, thử sai/hết hạn, đổi mật khẩu thành công và thu hồi refresh session.
9. Hoàn tất build native BLE và hiệu chuẩn trên thiết bị/phòng thật trước khi bật `REQUIRED`; trong thời gian chưa nghiệm thu, giữ `OPTIONAL` hoặc `DISABLED` và thông báo rõ Expo Go chỉ dùng GPS/QR.

### 5.5. Cập nhật kiến trúc CDC, bảo mật và mức sẵn sàng vận hành

> **Mốc cập nhật: 2026-12-28.** Phần này bổ sung kết quả CDC E2E v2, hardening
> bảo mật và kiến trúc tường lửa được ghi nhận trong repository. Các kết quả
> local/WSL2, file cấu hình và bài kiểm tra CI không được diễn giải thành
> nghiệm thu Production.

#### 5.5.1. Tóm tắt hiện trạng theo ba trụ cột

| Trụ cột | Đã có bằng chứng/cấu hình | Giới hạn chưa được chứng minh |
|---|---|---|
| **Hiệu năng và xử lý sự kiện** | Debezium PostgreSQL CDC → Kafka → consumer ghi evidence; CDC E2E v2 chạy soak 30 phút ở tải mục tiêu 100 req/s, có đối soát PostgreSQL và kiểm thử phục hồi connector | Chạy local WSL2/Docker, có 172 dropped iterations; chưa chứng minh sizing trên Linux native, HA đa host hoặc các SLO production |
| **Bảo mật ứng dụng và dữ liệu** | JWT/refresh hardening, CSRF cho admin cookie, validation, rate limit Redis dùng chung, security headers, least-privilege DB role, Redis hardening và CI security workflow | Cần xác nhận secrets/chứng chỉ, các workflow chạy thành công trên branch phát hành, kiểm soát truy cập trên host và kiểm thử end-to-end ở môi trường triển khai |
| **Tường lửa và phân vùng mạng** | Có thiết kế 4 lớp cùng cấu hình Nginx, host firewall script, Docker networks nội bộ, fail2ban và cảnh báo | Chưa có bằng chứng các rule đã được áp dụng và quét nghiệm thu trên 3 host Linux/NVMe độc lập |

#### 5.5.2. Luồng Debezium CDC + Kafka E2E

Khi bật `CDC_OUTBOX_ENABLED=true`, luồng check-in được thiết kế để tách thao
tác tiếp nhận khỏi xử lý evidence nền:

```text
Mobile / Admin
  → Nginx / Edge
  → Attendance API
  → PostgreSQL transaction (attempt + outbox_events)
  → WAL / logical replication slot
  → Debezium PostgreSQL Connector (EventRouter)
  → Kafka topic attendance.events
  → backend-worker Kafka consumer
  → PostgreSQL transaction (processed_events + audit + integrity + history)
```

API ghi event nghiệp vụ vào `public.outbox_events` trong transaction
PostgreSQL. Debezium connector `gps-attendance-outbox-connector` dùng `pgoutput`
và slot `debezium_attendance_outbox` để đọc WAL, sau đó EventRouter định tuyến
event vào Kafka. Consumer thực hiện các thao tác sau trong cùng transaction
PostgreSQL:

1. Claim event theo khóa `(event_id, consumer_group)` trong `processed_events`.
2. Ghi audit, device integrity và attendance history theo các source key
   idempotent.
3. Chỉ sau khi transaction database thành công mới commit Kafka offset.

Thiết kế này là **at-least-once với xử lý idempotent**: message có thể được
phát lại sau lỗi hoặc restart, nhưng khóa processed-event và source key ngăn
ghi trùng. Không giả định Kafka chỉ giao mỗi event đúng một lần.

`attendance_checkin_outbox` là bảng của polling/fallback flow cũ; `outbox_events`
phục vụ CDC. Đây là hai luồng khác nhau, không phải hai tên cho cùng một queue.
Khi chuyển chế độ cần thống nhất API/worker/config để không dispatch trùng event.
Chi tiết triển khai xem [docs/CDC_DEPLOYMENT.md](./docs/CDC_DEPLOYMENT.md) và
[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

#### 5.5.3. Kết quả CDC E2E v2 và giới hạn diễn giải

Lượt CDC E2E v2 được báo cáo chạy trên WSL2/Docker với soak 30 phút, tải mục
tiêu 100 req/s và 10 phiên. Các kết quả được ghi nhận:

| Chỉ số | CDC E2E v2 | Cách diễn giải |
|---|---:|---|
| Request được gửi/hoàn tất/accepted | `179.829` (`99,91 req/s`) | Thấp hơn mục tiêu tuyệt đối 180.000 request |
| HTTP/application failures, 503, timeout | `0` | Không có lỗi HTTP trong workload đo được |
| Dropped iterations | `172` (`0,096%`) | Một nhịp nghẽn cấp phát VU; vì vậy bài đo không đạt gate tuyệt đối `dropped_iterations == 0` |
| HTTP P95 / P99 | `33,31 ms` / `49,88 ms` | Kết quả của client và môi trường benchmark cụ thể |
| Redis pending hash/zset cuối lượt | `0 / 0` | Bản vá bộ đếm Redis loại bỏ tích tụ pending entry ở chế độ CDC |
| Kafka consumer lag cuối lượt | `0 / 0 / 0` | Cả ba partition đã được drain tại thời điểm đối soát |
| Đối soát attendance | `179.829 attempts`, `179.829 present`, `0` duplicate user/session và `0` duplicate present/device | Invariant được kiểm tra trên fixture của bài đo |
| Evidence PostgreSQL | `359.658 audit`, `179.829 integrity`, `359.658 history` | Tương ứng lần lượt `2×`, `1×`, `2×` trên lượt chạy |

Lượt benchmark xác nhận luồng hoạt động đúng trong điều kiện local đã ghi nhận,
nhưng không chứng minh throughput Production, không chứng minh HA giữa các
host, và không thay thế kiểm thử restore/DR. Các ngưỡng latency trong báo cáo
đồ án là tiêu chí kiểm thử đề xuất, không phải SLA đã ký hoặc kết quả production.

**Fault injection CDC:** khi dừng Kafka Connect, health check phát hiện
replication slot không active và đánh dấu WAL ở trạng thái critical. Sau khi
ghi 5 event trong thời gian connector dừng, bật connector lại đã chuyển đủ
`5/5` event và WAL health trở lại OK. Đây là kiểm thử phục hồi CDC trong môi
trường hiện có; không tương đương failover giữa ba host.

**Kiểm thử bùng nổ bậc thang 5 phút (`step-burst-5m.js`: `5 → 10 → 20 → 40 → 50 → 100 → 150 → 200 req/s`):**

| Chỉ số | v1 *(pre-rebuild, 2 pool/process)* | v2 *(single-pool `PrismaService` + `traceId`)* |
|---|---:|---:|
| Nguồn image / provenance | Chưa rebuild *(image CDC E2E v2)* | `gitSha=58db4b9a30c23d7c5a4c58c7f0ac4c5d679b0e8e`, `imageId=sha256:bfe6762164b5...` |
| Sent / Accepted (`200`) | `18.775 / 18.659` (`99,38%`) | **`19.594 / 19.594` (`100,00%`)** |
| HTTP Errors / `503` | `116` (`P2028`, `result=NULL`) / `0` | **`0` / `0`** |
| Dropped iterations | `974` | **`154`** *(chưa đạt gate tuyệt đối `dropped_iterations == 0`)* |
| Overall P95 / P99 / Max | `~4.005–5.383` / `~5.264–5.674 ms` *(lệch nhãn `5rps`)* | **`1.183,14` / `1.614,26` / `2.447,47 ms`** |
| Gate k6 (`p95<500`, `p99<1000`) | `K6_EXIT=99` *(FAIL)* | **`K6_EXIT=99`** *(đạt toàn vẹn, chưa đạt gate latency/dropped trên WSL2)* |
| `traceId` end-to-end | Chưa triển khai | **`19.594/19.594` `outbox_events` & `39.188/39.188` `audit_logs` khớp 100%** |
| Đối soát PostgreSQL / Kafka | `dup=0/0`, `LAG=0/0/0` | `dup=0/0`, `polling_outbox=2.317`, `LAG=0/0/0`, `WAL=510,41 MB` |

Chi tiết từng bậc tải, timeline tài nguyên và nguyên nhân spike tại `100rps`
(contention đồng thời trên VM WSL2 + batch `INSERT INTO attendance_history_events`
`max_ms = 1.675,32 ms`) xem tại
[`docs/COMPARATIVE_BENCHMARK_REPORT.md` Mục 5](./docs/COMPARATIVE_BENCHMARK_REPORT.md).

#### 5.5.4. Hardening bảo mật đã có trong repository

| Lớp bảo vệ | Cơ chế được ghi nhận |
|---|---|
| Authentication/session | Khóa thuật toán JWT ở `HS256`; access token ngắn hạn; refresh token rotation; phát hiện refresh-token reuse và thu hồi token family; blacklist `jti` bằng Redis |
| Admin web | Refresh cookie `HttpOnly`, `SameSite=Lax`, `Secure` ở production; CSRF double-submit và so sánh constant-time |
| Authorization | Role hệ thống `admin`, `organizer`, `participant`; scope/course guard và kiểm tra quyền sở hữu ở endpoint phù hợp |
| Input/proxy | `ValidationPipe` whitelist, tắt implicit conversion, `coerceTypes=false`; chỉ tin proxy CIDR được cấu hình |
| Abuse protection | Rate limit login/password-reset dùng Redis chung giữa replica; khóa theo account/IP, device và IP NAT-safe |
| Anti-fraud check-in | GPS/geofence, mock-location signal, device attestation, nonce/replay counter; cache vị trí gần nhất dùng để gắn cờ `IMPOSSIBLE_TRAVEL` theo ngưỡng cấu hình |
| HTTP hardening | Security headers; Swagger tắt mặc định ở production; CORS allowlist và cấu hình trusted proxy |
| Database | DB role riêng cho ứng dụng/Debezium; quyền Debezium giới hạn vào outbox; bảng audit/history/integrity có quy tắc append-only trong template SQL |
| Redis/Kafka | Redis AOF, `noeviction`, protected mode và vô hiệu hóa một số lệnh quản trị nguy hiểm; Kafka production template mô tả TLS/SASL và không expose Kafka Connect REST ra public |
| CI | Workflow security kiểm tra dependency audit và secret scanning trên các trigger đã cấu hình |

Các cơ chế trên là trạng thái code/config/CI trong repository, không phải chứng
nhận hệ thống đã an toàn tuyệt đối. Chưa xác nhận mọi secrets, TLS certificate,
SASL credential, firewall rule và alert đã được cài đặt trên host Production.
Ngưỡng rate limit hoặc impossible-travel cần được hiệu chỉnh theo threat model,
quy mô lớp và thực tế mạng; không xem các giá trị cấu hình hiện tại là chuẩn
chung cho mọi trường hợp.

#### 5.5.5. Defense in Depth — kiến trúc tường lửa bốn lớp

| Lớp | Kiểm soát | Bằng chứng/cấu hình | Điều kiện nghiệm thu |
|---|---|---|---|
| **1. Edge/WAF** | Nginx ingress, TLS, chặn path scan/bot, giới hạn tần suất | `infra/docker/nginx/` | Kiểm tra chứng chỉ, proxy allowlist, rate-limit và response từ bên ngoài |
| **2. Host firewall** | UFW default deny, giới hạn SSH qua VPN/admin CIDR, chặn Docker bypass bằng `DOCKER-USER` | `infra/scripts/security/setup-host-firewall.sh` | Chạy dry-run, xác nhận console/SSH recovery, apply từng host có kiểm soát, quét cổng bên ngoài |
| **3. Docker network segmentation** | Tách `edge_net`, `data_net`, `cdc_net`, `monitoring_net`; API không tham gia mạng CDC | `infra/docker/compose/docker-compose.kafka.prod.yml` | Kiểm chứng luồng được phép và xác nhận API không truy cập Kafka/Connect trực tiếp |
| **4. Application/monitoring** | Security headers, auth/roles, Redis rate limit, fail2ban, Prometheus alerts | `server/attendance/src/`, `infra/docker/fail2ban/`, `infra/monitoring/alerts/` | Kiểm thử 401/403/429/5xx, xác nhận alert và log sự kiện trên môi trường staging |

Chính sách cổng đề xuất: Internet chỉ truy cập ingress `80/443`; SSH chỉ từ
CIDR quản trị/VPN; PostgreSQL `5432`, Redis `6379`, Kafka `9092–9093`,
Debezium REST `8083`, Prometheus `9090`, Grafana `3000` và exporter chỉ mở
trong các mạng nội bộ/quản trị tương ứng. Firewall architecture chi tiết ở
[docs/FIREWALL_ARCHITECTURE.md](./docs/FIREWALL_ARCHITECTURE.md).

Production Kafka compose là template cho 3 broker KRaft (`RF=3`,
`min.insync.replicas=2`) và 2 Debezium Connect workers. Cần cấu hình TLS,
SASL/SCRAM, secrets và volume thực tế trước khi dùng liên host. Compose config
được validate không đồng nghĩa đã triển khai, đã failover-tested hoặc đã có
three-host fault-domain thật.

#### 5.5.6. Đánh giá sẵn sàng vận hành hiện tại

| Hạng mục | Hiện trạng | Còn cần làm |
|---|---|---|
| CDC/benchmark | Có CDC E2E v2, `step-burst-5m` v2 (`19.594/19.594`, `dropped=154`, `K6_EXIT=99`), fault injection, k6 artifacts, Prometheus alerts và WAL/consumer health checks (`max_slot_wal_keep_size=4GB` trong compose perf) | Chạy lặp ≥ 3 lượt trên Linux native với load generator riêng; nghiệm thu đủ target iterations, `dropped == 0` và `p95<500 / p99<1000`; diễn tập HA thật |
| Security CI | Có security workflow và checklist/báo cáo hardening | Theo dõi kết quả CI trên PR/release branch; xử lý finding dependency/secrets trước release |
| Firewall | Có cấu hình và script bốn lớp | Apply và test theo host, xác minh chỉ cổng cần thiết mở, kiểm tra đường phục hồi quản trị |
| Tracing | Đã truyền `traceId` xuyên API → `outbox_events` → Kafka → `audit_logs` (`100%` khớp ở `step-burst-5m` v2) & log worker | Hoàn thiện OpenTelemetry `traceparent` spans và export sang collector |
| Structured logs | Backend có Winston JSON console logger | Chuẩn hóa schema log, tránh JSON lồng chuỗi; quy định rotation, disk alert và retention trên mọi host |
| Backup/restore | Script `pg_dump` custom-format/validation; restore script có xác nhận DB đích; CI restore verification chạy hàng tuần trên DB tạm | Chưa có bằng chứng lịch backup production được mã hóa, off-host, immutable hoặc PITR; chưa chốt và đo RPO/RTO |
| Mobile resilience | Check-in gửi `Idempotency-Key`; key hiện được sinh cho lần gọi check-in | Retry check-in cần giữ nguyên key/payload qua lần retry; chưa có offline queue và trạng thái UI đầy đủ |
| Data retention | Có một số index phục vụ outbox/monitoring | Chưa có retention policy được phê duyệt, cleanup/archive worker hoặc partitioned tables |
| Deploy safety | Có CI build/test và tài liệu staging rollout | Chưa có perf gate staging sau deploy; chưa diễn tập rollback dưới 2 phút trên migration tương thích |

Lưu ý riêng về backup: workflow CI tạo archive rồi restore vào database tạm để
kiểm tra tính đọc được và dữ liệu probe. Script backup local có cleanup archive
trên 14 ngày ở `BACKUP_DIR`; đây không phải chính sách retention production.
Không có bằng chứng trong báo cáo này rằng backup thực tế đã được gửi ra storage
ngoài cụm.

#### 5.5.7. Ma trận phụ thuộc và nghiệm thu giai đoạn tiếp theo

Năm hướng cải tiến cần được xem như một chuỗi phụ thuộc vận hành, không chỉ là
các module riêng lẻ. Tracing phải cung cấp bằng chứng để điều tra khi queue,
database, Kafka hoặc mobile retry chậm. Backup/DR cung cấp khả năng hồi phục
khi các cơ chế quan sát hoặc retention còn sai. Deploy/perf gate ngăn các thay
đổi mới làm hạ chất lượng hiện trạng.

| Hướng | Output bắt buộc | Phụ thuộc trước | Tiêu chí hoàn tất |
|---|---|---|---|
| **Observability & tracing** | Correlation ID xuất phát từ HTTP/mobile, trace context qua outbox/Kafka, structured log có request/trace/event ID, log rotation và disk alert | Chốt schema trace context; xác định dữ liệu PII cần loại khỏi log; chọn backend tracing và policy sampling | Một check-in lỗi hoặc chậm truy lại được từ Nginx/API tới PostgreSQL, Debezium, Kafka và worker bằng một chuỗi ID; không có secret/PII trong trace/log |
| **Backup & DR** | Lịch backup Production, storage ngoài cụm, bản backup có checksum/encryption, quy trình restore, PITR nếu cần, và báo cáo DR drill | Chốt RPO/RTO; xác định PostgreSQL cluster, secret, Kafka offset/outbox/WAL, migration state và recovery owner | DR drill restore được dữ liệu và metadata; đo thời gian từng giai đoạn; kết quả đạt RPO/RTO đã phê duyệt; backup trễ/lỗi có alert |
| **Mobile resilience** | Retry policy có backoff/jitter, idempotency key ổn định, offline queue có thời gian hiệu lực và giao diện trạng thái rõ | Chốt payload/proof expiry, attestation freshness, local encryption và quy tắc xóa dữ liệu; xác nhận API 409/timeout/error semantics | Thử mạng chập chờn không tạo duplicate; timeout sau commit không hiển thị sai thành “đã mất”; proof hết hạn hoặc không hợp lệ không tự gửi lại thành công |
| **Retention & partitioning** | Data inventory, retention/archival policy, batch cleanup/archive, partitioning plan và benchmark trước/sau | Chủ sở hữu nghiệp vụ/chính sách dữ liệu phê duyệt thời gian giữ; xác định replay window của CDC và yêu cầu audit/history | Không làm mất evidence/audit, không làm vỡ CDC replay; cleanup dry-run/rollback hoạt động; endpoint history không được chậm hơn baseline đã chấp nhận |
| **Deploy & perf gate** | Expand-and-contract migration, rolling deploy/rollback runbook, staging smoke/perf gate và release evidence | Cấu hình staging tương thích; baseline SLO; verifier PostgreSQL/Kafka; quy trình on-call và release approval | Migration không khóa bảng lớn bất chấp; rollback code diễn tập trong thời gian mục tiêu; gate chặn release khi HTTP hoặc invariant verifier fail |

Các hạng mục “đã có” trong README chỉ có nghĩa là repository hoặc môi trường
test đã cung cấp cấu hình, mã nguồn hoặc bằng chứng tương ứng. Không coi
compose file, workflow CI, backup script, Kafka health check hoặc unit test là
bằng chứng đã vận hành Production nếu chưa có deployment evidence và DR drill.
Ngược lại, “chưa có” không đồng nghĩa chức năng không tồn tại trong một nhánh;
chỉ ghi nhận chưa có bằng chứng hoặc triển khai hoàn chỉnh theo tiêu chí
Production.

**Khuyến nghị theo dõi cho từng release:**

1. Gắn commit SHA hoặc image digest vào mọi benchmark, restore và security report.
2. Ghi topology, replica/worker count, CPU/RAM/IOPS, network latency, database
   pool, Redis/ Kafka config và migration state cùng mỗi kết quả đo.
3. Lưu `http_req_failed`, P95/P99, queue depth, queue age, consumer lag, WAL
   retention, pool wait, outbox backlog/DLQ và đỉnh tài nguyên trong cùng artifact.
4. Đối soát attendance, attempt, history, audit, integrity, processed event,
   outbox và duplicate keys thay vì chỉ kiểm tra HTTP 2xx.
5. Ghi rõ kết quả là `PASS`, `PASS có hạn chế`, `FAIL`, `chưa đo được` hoặc
   `cấu hình mẫu`; không diễn giải PASS của một workload thành SLA toàn hệ thống.

**Điều kiện dừng triển khai:** dừng triển khai hoặc mở rộng tải khi phát hiện
event mất, attendance duplicate, Kafka offset được commit trước khi DB commit,
replication slot/WAL tăng không kiểm soát, Redis OOM, backup không restore
được, migration khóa bảng ngoài cửa sổ cho phép, hoặc trace không truy vết được
đến evidence/worker. Chỉ tiếp tục sau khi nguyên nhân gốc được xác định,
workaround được ghi và kiểm thử hồi quy đạt yêu cầu.

#### 5.5.8. Kế hoạch ưu tiên thực thi P0–P2

Các hạng mục dưới đây được chốt theo thứ tự rủi ro và điều kiện đóng. P0 phải
hoàn tất trước staging/pilot mở; P1 chuẩn hóa bằng chứng và data plane; P2 chỉ
nên triển khai sau khi P0/P1 tạo đủ điều kiện vận hành.

##### P0 — Chặn rủi ro trước khi mở pilot/staging

| Thứ tự | Công việc | Scope và đầu ra bắt buộc | Tiêu chí đạt |
|---:|---|---|---|
| P0.1 | Khóa luồng xác thực và import | Với tài khoản tạo qua import MSSV, bắt buộc đổi mật khẩu lần đầu hoặc kích hoạt tài khoản bằng OTP/link dùng một lần. Bổ sung trường trạng thái kích hoạt/liên kết đổi mật khẩu sao cho không bể luồng đăng nhập cũ. Chạy staging smoke cho SMTP, Redis OTP/cooldown, xác minh email, TTL và thu hồi refresh-session. | Tài khoản import không thể đăng nhập vào nghiệp vụ khi chưa kích hoạt/đổi mật khẩu; OTP/link hết hạn/sai không tạo session; thay đổi mật khẩu thu hồi refresh-session cũ; log không lộ secret/OTP |
| P0.2 | Dọn mâu thuẫn tài liệu và code | Sửa trùng mục `3.2.3.4`; lấy danh mục model trực tiếp từ `schema.prisma` và cập nhật mô tả; đồng nhất tất cả mô tả `WORKER_SHARDS` theo cấu hình runtime; ghi rõ `routes/AppRoutes.tsx` là file legacy không được mount hoặc gỡ bỏ sau kiểm tra import. | Một người đọc chỉ nhìn README/code có thể xác định một số lượng model, một heading database và một giá trị shard policy nhất quán; không còn route/component stale được trình bày như đang phục vụ production |
| P0.3 | Chính sách an toàn cho BLE và attestation | Giữ BLE ở `DISABLED` hoặc `OPTIONAL` đến khi có native build thực và đã đo RSSI theo từng tầng/phòng. Nghiệm thu Play Integrity/App Attest bằng thiết bị thật, nonce, counter/replay và binding package/bundle ID. | Không bật `REQUIRED` theo chỉ tin cậy RSSI hoặc Expo Go; attestation verifier pass/fail được kiểm chứng trên staging thật; lỗi permission/device không làm gian lận ngầm chuyển thành pass |

**Điều kiện mở staging/pilot sau P0:** không còn tài khoản import mặc định
được dùng làm mật khẩu; tài liệu/mã source không có contradiction quan trọng;
BLE không được yêu cầu trong build chưa native; attestation và OTP/SMTP có bằng
chứng staging phù hợp. Việc không chứng minh Play Integrity/App Attest trên
thiết bị thật phải được ghi là blocker, không chỉ là nợ kỹ thuật.

##### P1 — Chuẩn hóa bằng chứng hiệu năng và kiến trúc dữ liệu

| Thứ tự | Công việc | Scope và đầu ra bắt buộc | Tiêu chí đạt |
|---:|---|---|---|
| P1.1 | Hợp nhất `PrismaService` | Gộp `DatabaseModule/common/database/prisma.service.ts` và `PrismaModule/prisma/prisma.service.ts` về một nguồn Prisma pool duy nhất theo DI/repository conventions. Đánh dấu pool API/worker/tool/management đúng vai trò. | Một process không mở hai pool ngoài ý muốn; ngân sách connection được tính thống nhất; `pg_stat_statements`, `pg_stat_activity`, pool wait và metrics có cùng định nghĩa |
| P1.2 | Benchmark nghiệm thu có thể truy nguyên | Tách k6 sang host riêng trong Linux-native; chạy `laptop-soak` tối thiểu 3 lượt khi dùng workload đơn máy; CDC E2E v2 chạy tối thiểu 3 lượt có `dropped_iterations == 0`; lưu commit SHA/image digest/topology/config trong artifact. | Repeatability đạt tiêu chí đã chốt; tất cả artifact truy nguyên được revision và topology; verifier đối chiếu attendance/attempt/history/audit/integrity/outbox; không dùng kết quả một lượt local làm SLA |
| P1.3 | Telemetry còn thiếu | Thêm panel cho `attendance_checkin_db_reads_total`; scrape từng API replica thay vì chỉ một instance; chuẩn hóa correlation ID trong HTTP, outbox, Kafka header/payload và worker log. | Dashboard phân biệt replica và thấy DB-read counter đúng; một request test truy vết được API → transaction/outbox → Debezium → Kafka → worker bằng cùng correlation/trace ID |

**Kế hoạch chạy P1:** chốt schema/performance gate trước khi chạy benchmark,
không đổi code, schema, pool hoặc Redis config trong khi ba lượt repeat đang
chạy. Nếu topology thay đổi, kết quả cũ được lưu thành baseline khác revision;
không ghép các số đo từ WSL2/Docker Desktop và Linux-native thành một P95 chung.

##### P2 — Vận hành production-grade và trải nghiệm client

| Thứ tự | Công việc | Scope và đầu ra bắt buộc | Tiêu chí đạt |
|---:|---|---|---|
| P2.1 | Mobile resilience | Giữ nguyên `Idempotency-Key` và payload cho toàn bộ retry; thêm exponential backoff và jitter; phân biệt UI `Đang gửi`, `Đã ghi nhận`, `REVIEW`, `REJECTED`, `Không gửi được`. Chỉ xem xét offline proof sau khi policy freshness/bảo mật chốt. | Retry không tạo duplicate; timeout sau commit không hiển thị sai thành thất bại; review/rejected không bị trình bày là success; offline proof không phát lại hết hạn/replay |
| P2.2 | Backup/DR và retention | Mã hóa và đẩy backup PostgreSQL ra storage ngoài cụm; đo RPO/RTO bằng restore drill; phê duyệt retention riêng cho `outbox_events`, `processed_events`, `audit_logs` trước partition. | Có alert backup trễ/lỗi, checksum và restore được; DR report ghi thời gian/payload/invariant; cleanup không phá replay/audit; partition chỉ tiếp tục sau khi benchmark query plan |
| P2.3 | Tách tài liệu vận hành | `README.md` giữ overview, trạng thái hiện tại, kết luận và chỉ mục tài liệu. Chuyển playbook chi tiết sang `docs/PILOT_RUNBOOK.md`, `docs/CDC_DEPLOYMENT.md`, `docs/STAGING_ROLLOUT_AND_ROLLBACK.md` với mục lục/bằng chứng rõ. | Không còn hướng dẫn vận hành chi tiết trùng nhau hoặc mâu thuẫn; người vận hành tìm đúng quy trình qua README; thay đổi runbook không bắt buộc sửa toàn bộ báo cáo |

##### Thứ tự phụ thuộc đóng P0–P2

```mermaid
flowchart LR
    P01["P0.1 Import + password activation"] --> P0Done["P0 baseline hoàn tất"]
    P02["P0.2 Docs/schema/router consistency"] --> P0Done
    P03["P0.3 BLE + device attestation"] --> P0Done
    P0Done --> P11["P1.1 Prisma pool hợp nhất"]
    P11 --> P12["P1.2 Linux-native benchmark repeats"]
    P12 --> P13["P1.3 DB read + correlation telemetry"]
    P13 --> P21["P2.1 Mobile retry/UI"]
    P13 --> P22["P2.2 Backup/DR + retention"]
    P13 --> P23["P2.3 Tách runbook"]
    P21 --> Pilot["Staging/pilot"]
    P22 --> Pilot
    P23 --> Pilot
```

P0 và P1.1/P1.2 là blocker kỹ thuật đối với pilot mở rộng. P1.3 nên được làm
cùng P1.2 để artifact benchmark có thể truy vết nút nghẽn. P2.1 không được bật
offline proof trước khi policy/attestation và retry semantics ổn định. P2.2 phải
đạt RPO/RTO đã phê duyệt trước khi coi cụm là production-ready. P2.3 là công
việc tài liệu nhưng có ưu tiên để tránh runbook và README trôi cấu hình.

### 5.6. Roadmap Production-grade

Roadmap này xác định thứ tự triển khai sau khi chốt báo cáo hiện trạng. Các
ngưỡng được nêu là mục tiêu đề xuất; chưa được xem là SLA cho đến khi chủ sở
hữu dịch vụ phê duyệt và kiểm chứng trên staging/Production tương ứng.

#### Giai đoạn 1 — Correlation ID, tracing và structured logging

**Mục tiêu:** truy vết một thao tác từ HTTP qua PostgreSQL outbox, Debezium,
Kafka tới worker mà không ghép log thủ công.

1. Kiểm tra/giới hạn độ dài và ký tự `X-Request-ID`; nếu thiếu hoặc không hợp
   lệ thì sinh ID mới. Trả ID trên response và gắn vào log, không tin input
   tùy ý để tránh log injection.
2. Đưa correlation ID vào context request, transaction/outbox event, Kafka
   header hoặc payload field, rồi worker logs. Không dùng access token, email,
   vị trí hay dữ liệu cá nhân làm ID.
3. Bổ sung OpenTelemetry spans cho API, database transaction, CDC publish,
   consumer batch và persistence; truyền W3C trace context qua Kafka.
4. Dùng sampling production ban đầu 5–10% như giả thuyết sizing, có cơ chế
   tail-sampling/giữ trace lỗi nếu backend telemetry hỗ trợ; đo chi phí và điều
   chỉnh theo volume.
5. Chuẩn hóa Winston JSON logs thành các field riêng (`requestId`, `traceId`,
   `service`, `event`, `duration`, `outcome`), tránh stringify object thành
   message lồng JSON; đặt log rotation, disk usage alert và retention policy.

**Tiêu chí nghiệm thu:** một test request có thể tìm bằng cùng correlation ID
ở API, outbox, Kafka và worker; trace có các span chính và lỗi được nối về trace;
không log secret/PII; rotation được thử nghiệm trên staging host.

#### Giai đoạn 2 — Mobile retry, offline và UX check-in

1. Retry chỉ với network timeout/connection reset/HTTP 5xx hoặc mã lỗi retryable;
   dùng exponential backoff + jitter, giới hạn attempt và tổng thời gian. Không
   retry validation/auth errors hoặc trạng thái nghiệp vụ `REVIEW`/`REJECTED`.
2. Cùng một check-in logic phải dùng một idempotency key và payload ổn định qua
   mọi retry, kể cả khi app nhận timeout nhưng server đã commit.
3. UX tách trạng thái `Đang gửi`, `Đã ghi nhận`, `Cần kiểm tra lại (REVIEW)`,
   `Bị từ chối` và `Chưa gửi được`; không coi timeout là bằng chứng server chưa
   ghi nhận.
4. Chỉ lưu offline proof sau khi nghiệp vụ chốt hiệu lực QR/BLE/attestation,
   tuổi timestamp tối đa, expiry session, mã hóa local, logout/device change và
   xóa dữ liệu. Backend vẫn xác thực lại proof; không chấp nhận replay proof hết
   hạn để tạo UX “offline thành công”.

**Tiêu chí nghiệm thu:** mô phỏng chuyển Wi-Fi/4G và mất mạng sau khi server
commit; retry không tạo record/evidence trùng; kết quả pending/đã lưu/review
hiển thị nhất quán; proof hết hạn bị từ chối có thông báo rõ.

#### Giai đoạn 3 — Data retention, archival và partitioning

1. Lập data inventory cho `outbox_events`, `processed_events`, `audit_logs`,
   `attendance_history_events`, `device_integrity_checks`: owner, lý do lưu,
   FK, quyền xóa, khả năng replay, yêu cầu học vụ/pháp lý và backup.
2. Phê duyệt retention riêng từng loại dữ liệu. Không áp 30–90 ngày đồng loạt:
   processed-event dedupe window phải bao phủ Kafka replay/reset; audit/history
   có thể cần giữ lâu hơn theo quy định; outbox chỉ dọn sau khi CDC consume và
   recovery policy cho phép.
3. Xây cleanup/archive theo batch có giới hạn, idempotent, dry-run, metrics,
   audit log và checkpoint; bảo đảm không đụng event còn trong WAL/đang cần
   consumer replay.
4. Trước partitioning, đo query plan và kích thước bảng; thiết kế partition key,
   unique constraints/indexes, FK, migration không khóa lâu, archive/read path
   và restore. Ưu tiên đánh giá endpoint history có P95 `372,73 ms` trong
   workload Read API đã báo cáo, nhưng không suy ra partitioning chắc chắn là
   giải pháp trước khi phân tích query.

**Tiêu chí nghiệm thu:** policy có phê duyệt; chạy thử trên bản sao staging;
verifier chứng minh không mất attendance/audit/integrity và không replay trùng;
history query đo trước/sau; có restore/rollback plan.

#### Giai đoạn 4 — Backup, restore và Disaster Recovery

1. Duy trì custom `pg_dump`/restore helper, đồng thời xây lịch production backup
   với encryption at rest/in transit, least privilege, checksum, alert, storage
   ngoài cụm và bản sao chống xóa nhầm/ransomware.
2. Chốt RPO/RTO với chủ sở hữu hệ thống trước khi chọn lịch. Nếu RPO yêu cầu
   phục hồi tới thời điểm bất kỳ giữa hai full backups, đánh giá base backup +
   WAL archiving/PITR (ví dụ pgBackRest); `pg_dump` đơn lẻ không cung cấp PITR.
3. Diễn tập restore vào môi trường cô lập từ backup production mới nhất, kiểm
   tra schema/migrations, row counts/invariants, CDC replay và khả năng vận hành
   API/worker.
4. Ghi thời gian thực tế từ bắt đầu sự cố tới DB restore, CDC catch-up và service
   ready; so với RPO/RTO đã duyệt và tạo remediation cho sai lệch.

**Tiêu chí nghiệm thu:** alert khi backup trễ/lỗi; bản backup ngoài host đọc
được và restore được; đạt RPO/RTO qua DR drill được ghi biên bản; không dùng
artifact CI như backup dữ liệu production.

#### Giai đoạn 5 — Safe deployment và staging performance gate

1. Áp dụng expand-and-contract: thêm schema tương thích trước, deploy reader/
   writer tương thích, backfill theo batch, theo dõi, sau đó mới xóa trường cũ;
   kiểm tra lock/index behavior và thời gian migration trên dữ liệu tương tự
   production.
2. Rollback ưu tiên rollback API/worker image tương thích; không giả định có thể
   rollback destructive migration. Có release owner, health check, consumer lag,
   DLQ, WAL và database error gate.
3. Mục tiêu rollback nhanh dưới 2 phút cần được chạy diễn tập để chứng minh,
   không được ghi như SLA hiện có.
4. Tạo staging smoke/perf gate sau thay đổi write path/Auth. Mốc ban đầu có thể
   là `100 req/s × 60 giây`; ngưỡng error, P95/P99 phải chốt với baseline
   staging. Gate bao gồm k6 checks **và verifier PostgreSQL/outbox/Kafka**, không
   chỉ HTTP 2xx.
5. Triển khai cụm 3 host Linux/NVMe sau khi thống nhất backup, secrets/TLS/SASL,
   firewall, monitoring, on-call và fault domains. Nghiệm thu từng broker,
   Debezium worker, consumer rebalance, disk/WAL, restore và load balancer.

**Tiêu chí nghiệm thu:** deploy rolling không làm mất event; worker/API rollback
được diễn tập; smoke gate tự động chặn release khi SLO/invariant fail; HA/DR
được kiểm chứng trên topology staging gần Production.

#### Thứ tự ưu tiên đề xuất

1. **Observability end-to-end:** đầu tư trước để giảm thời gian điều tra lỗi ở
   mọi lớp.
2. **Mobile check-in resilience:** retry/UI trước; offline queue chỉ sau khi
   chốt freshness và bảo vệ proof.
3. **Retention/partitioning:** phê duyệt policy và cleanup an toàn trước khi
   partition bảng lịch sử/audit.
4. **Backup/DR và deploy safety:** thực hiện đồng bộ khi chuẩn bị cụm 3 host;
   không lấy compose template hoặc CI restore test làm bằng chứng HA/DR thật.

### 5.7. Tài liệu tham chiếu trong repository

- [Kiến trúc hệ thống](./docs/SYSTEM.md)
- [Architecture và roadmap Production-grade](./docs/ARCHITECTURE.md)
- [CDC Deployment](./docs/CDC_DEPLOYMENT.md)
- [Báo cáo so sánh CDC E2E](./docs/COMPARATIVE_BENCHMARK_REPORT.md)
- [Defense in Depth Firewall](./docs/FIREWALL_ARCHITECTURE.md)
- [Báo cáo rà soát bảo mật](./docs/SECURITY_AUDIT_REPORT.md)
- [Checklist Production HA và thiết bị thật](./docs/REAL_DEVICE_AND_HA_CHECKLIST.md)
- [Quy ước API response](./docs/conventions/api-response.md)
- [Cấu trúc module](./docs/conventions/module-structure.md)
- [Auth guards và định danh](./docs/conventions/auth-guards.md)
- [Quy ước naming](./docs/conventions/naming.md)
- [Quy ước roles](./docs/conventions/roles.md)
- [Policy JSONC mẫu](./server/attendance/config/attendance-policy.example.jsonc)
- [Benchmark và hướng dẫn Linux native](./server/attendance/perf/README.md)
- [Pilot Runbook](./docs/PILOT_RUNBOOK.md)
- [Staging rollout và rollback](./docs/STAGING_ROLLOUT_AND_ROLLBACK.md)
- [Checklist App Attest/Play Integrity](./docs/ATTESTATION_STAGING_CHECKLIST.md)
- [Prometheus scrape config](./infra/monitoring/prometheus.yml)
- [Grafana dashboard mẫu](./infra/monitoring/grafana-dashboard.json)
- [Backup PostgreSQL](./scripts/backup-postgres.sh)
- [Restore PostgreSQL](./scripts/restore-postgres.sh)
- [CI workflow](./.github/workflows/ci.yml)
- [Backup/restore verification workflow](./.github/workflows/db-backup-verify.yml)

---

## PHỤ LỤC A. Danh mục API chi tiết

Các route bên dưới được đối chiếu trực tiếp từ toàn bộ `*.controller.ts` trong `server/attendance/src/`. Static route được khai báo trước dynamic `:id` để tránh bắt nhầm route.

| Nhóm                      | Method                | Route                                                                                                                                                                                                         | Quyền                               | Chức năng                                                                                                                      |
| -------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Auth participant           | POST                  | `/v0/user/auth/{login,google,refresh,password/change,logout}`                                                                                                                                               | Public/JWT                           | Đăng nhập participant bằng mật khẩu/Google, refresh, đổi mật khẩu, logout                                              |
| Auth admin                 | GET/POST              | `/v0/admin/auth/csrf`, `/v0/admin/auth/{login,google,refresh,password/change,logout}`                                                                                                                     | Public/JWT                           | Đăng nhập admin/organizer (cookie `HttpOnly` + CSRF double-submit), refresh, đổi mật khẩu, logout                       |
| Quên mật khẩu           | POST                  | `/v0/auth/forgot-password/{request,confirm}`                                                                                                                                                                | Public (rate limit)                  | Yêu cầu OTP qua email đã xác minh, xác nhận OTP và đặt lại mật khẩu                                                 |
| User                       | GET/PATCH/POST        | `/v0/users/me`, `/v0/users/me/email-change/{request,status,confirm}`                                                                                                                                      | JWT                                  | Đọc/sửa hồ sơ cá nhân; đổi email có xác minh OTP                                                                      |
| User                       | GET                   | `/v0/users`, `/v0/users/:id`                                                                                                                                                                              | Admin                                | Danh sách/chi tiết người dùng                                                                                               |
| Account                    | POST/GET/PATCH        | `/v0/accounts`, `/v0/accounts/:id`, `/v0/accounts/:id/{details,reset-password,status,sessions/:sessionId/revoke}`                                                                                       | Admin                                | Quản lý tài khoản, chi tiết, reset mật khẩu, khóa/mở và thu hồi phiên đăng nhập                                   |
| Unit                       | GET/POST/PATCH        | `/units`, `/units/tree`, `/units/:id`                                                                                                                                                                   | JWT/role                             | Danh sách, cây đơn vị và cập nhật tổ chức                                                                              |
| Tag                        | GET/POST/DELETE       | `/tags`, `/tags/:id`, `/tags/:tagId/users`, `/tags/users/:userId/tags`, `/tags/:tagId/users/:userId`                                                                                                | JWT/role                             | Quản lý tag và gắn/gỡ tag cho người dùng                                                                                 |
| Session                    | POST/GET              | `/v0/attendance-sessions`, `/mine`, `/me`, `/teaching-sections`, `/student-cohorts`, `/created-by-me`, `/created-by`, `/by-user/:userId`, `/analytics`, `/absence-statistics`             | JWT/role                             | Tạo phiên và tra cứu/thống kê phiên theo phạm vi quyền                                                                  |
| Course & Section           | GET/POST/PATCH        | `/v0/attendance-sessions/courses/import`, `/sections/creation-options`, `/sections`, `/sections/:sectionId/{overview,capacity,lecturers,device-trust-delegation}`                                     | Admin/organizer                      | Import học phần, tạo lớp, phân công nhiều giảng viên, ủy quyền duyệt thiết bị, sức chứa                          |
| Roster & Timetable         | GET/POST/PATCH/DELETE | `/v0/attendance-sessions/sections/:sectionId/roster{/import,/:userId}`, `/timetable{,/:slotId}`                                                                                                           | Admin/organizer                      | Quản lý roster (import từ chối MSSV trùng) và thời khóa biểu                                                            |
| Section Alerts             | GET/POST              | `/v0/attendance-sessions/sections/:sectionId/absence-alerts/{recipients,send}`                                                                                                                              | Admin/organizer                      | Danh sách và gửi cảnh báo vắng học theo lớp học phần (≥ 3 buổi vắng)                                                |
| Session Lifecycle          | GET/PATCH/DELETE/POST | `/v0/attendance-sessions/:id{,/detail,/close,/cancel}`                                                                                                                                                      | JWT/ownership                        | Chi tiết, cập nhật, đóng, hủy và xóa phiên                                                                              |
| Live/QR/BLE                | GET                   | `/v0/attendance-sessions/:id/{live-attendance,dynamic-qr}`, `/:sessionId/ble-beacon-token`                                                                                                                | Organizer owner/admin                | Snapshot realtime, QR động và token BLE xoay vòng                                                                            |
| Review & Record            | POST/PATCH            | `/v0/attendance-sessions/:id/attempts/:attemptId/review`, `/:sessionId/records/:userId/status`                                                                                                            | Organizer owner/admin                | Duyệt attempt `REVIEW` hoặc sửa trạng thái điểm danh có audit                                                          |
| Dual-Anchor                | POST                  | `/v0/attendance-sessions/:id/lecturer-location-verification`                                                                                                                                                | Organizer/admin                      | Gửi mốc vị trí xác thực của giảng viên                                                                                  |
| Attestation & Check-in     | POST                  | `/v0/attendance/{attestation-challenge,app-attest/register,check-in}`                                                                                                                                       | Participant                          | Lấy nonce challenge, đăng ký App Attest key và gửi check-in                                                                |
| Attendance Records         | GET/POST              | `/v0/attendance/records/{mine,summary,events/mine,:id,students/:userId/history}`, `/absence-alerts/send`                                                                                                  | JWT/admin                            | Lịch sử, tổng quan, sự kiện cá nhân và gửi cảnh báo vắng học thủ công (chỉ gửi sinh viên đã xác minh email) |
| Location Registry          | GET/POST/PATCH        | `/v0/location-registry/campuses`, `/buildings{,/:id}`, `/rooms{,/:id}`                                                                                                                                  | JWT/role                             | Quản lý cơ sở, tòa nhà và phòng học                                                                                     |
| Device (Participant)       | GET/POST              | `/v0/devices/me`, `/v0/devices/me/binding-request`                                                                                                                                                        | Participant                          | Xem thiết bị đã gắn và gửi/tra cứu yêu cầu đổi thiết bị                                                            |
| Device (Admin)             | GET/PATCH/POST/DELETE | `/v0/admin/devices{,/classes,/:id/trust,/:id/approve,/:id/replace,/:id}`, `/v0/admin/device-binding-requests{,/:id/approve,/:id/reject}`                                                                  | Admin                                | Quản trị trust vĩnh viễn, chặn, thay thế và duyệt yêu cầu đổi thiết bị                                             |
| Device (Delegated Section) | GET/PATCH/POST/DELETE | `/v0/attendance-sessions/device-binding-requests/pending-count`, `/sections/:sectionId/{devices,devices/:deviceId/{trust,replace},devices/:deviceId,device-binding-requests/:requestId/{approve,reject}}` | Organizer (được ủy quyền)/admin | Duyệt/quản lý thiết bị sinh viên trong phạm vi lớp học phần được ủy quyền                                         |
| Integration                | PUT/POST/GET          | `/v1/integration/{units,users,sessions,sessions/:externalId,sessions/:externalId/records,sessions/:externalId/cancel}`                                                                                      | API key                              | Đồng bộ tổ chức/người dùng, quản lý phiên và tra cứu records tích hợp                                             |
| Monitoring                 | GET                   | `/`, `/health`, `/v0/health`, `/{health,v0/health}/{metrics,alerts}`                                                                                                                                  | Public/monitoring                    | Liveness, health check (DB/migrations/queue), cảnh báo và Prometheus metrics                                                  |

---

## PHỤ LỤC B. Ma trận đối chiếu mã nguồn

Phụ lục này là chỉ mục kiểm chứng cho các nhận định trong báo cáo; nó không thay
thế kết quả thực nghiệm hoặc thay đổi trạng thái nghiệm thu của từng tính năng.
Các tài liệu đánh giá hiệu năng chỉ hợp lệ theo fixture/topology và thời điểm ghi
nhận trong từng artifact.

| Lớp báo cáo                       | Mã nguồn tham chiếu chính                                                                                                                                                                                                      | Điểm cần đối chiếu                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Khởi tạo server, đăng ký module | [`app.module.ts`](server/attendance/src/app.module.ts)                                                                                                                                                                            | Module nghiệp vụ, middleware/guard, kết nối hạ tầng và các provider toàn ứng dụng                |
| Điểm danh/check-in                 | [`attendance-check-in.controller.ts`](server/attendance/src/attendance-check-in/attendance-check-in.controller.ts), [`attendance-check-in.service.ts`](server/attendance/src/attendance-check-in/attendance-check-in.service.ts) | Route `/v0/attendance/check-in`, validation, policy, attestation, risk/review và luồng ghi dữ liệu    |
| Lưu trữ bền vững                 | [`schema.prisma`](server/attendance/prisma/schema.prisma)                                                                                                                                                                         | Entity/học vụ, account/user, session/record/attempt, audit và quan hệ dữ liệu                         |
| Mobile                               | [`client/mobile-client/src/`](client/mobile-client/src/)                                                                                                                                                                          | Auth, lịch/phiên, GPS/check-in, BLE, integrity và các màn hình người tham gia                       |
| Admin dashboard                      | [`client/admin-dashboard/src/`](client/admin-dashboard/src/)                                                                                                                                                                      | Route/role guard, quản lý phiên/học vụ/địa điểm/tài khoản và báo cáo                          |
| Contract dùng chung                 | [`packages/shared/src/`](packages/shared/src/)                                                                                                                                                                                    | DTO/API type, response union và error codes dùng bởi server/client                                       |
| Phân rã nóng/lạnh                | [`attendance-check-in/`](server/attendance/src/attendance-check-in/)                                                                                                                                                              | Redis buffer/store, queue/worker, flush và xử lý attempt                                                 |
| Hạ tầng/vận hành                 | [`docker-compose.yml`](docker-compose.yml), [`docker-compose.dev.yml`](docker-compose.dev.yml), [`docker-compose.perf.yml`](docker-compose.perf.yml), [`docker-compose.ha.yml`](docker-compose.ha.yml), [`infra/`](infra/)    | Postgres/Redis/monitoring/proxy/sentinel theo từng profile; mặc định chạy Cách 2 bằng `pnpm start` |
| Broadcaster BLE phụ trợ            | [`client/windows-ble-broadcaster/`](client/windows-ble-broadcaster/)                                                                                                                                                              | Công cụ terminal .NET 10 hỗ trợ phát BLE beacon khi demo trên Windows                                 |
| Kiểm thử                           | [`server/attendance/src/`](server/attendance/src/), [`client/admin-dashboard/src/`](client/admin-dashboard/src/), [`client/mobile-client/src/`](client/mobile-client/src/), [`tests/load/`](tests/load/)                       | Unit/integration/E2E/load test thực có trong repo; kết quả phải đối chiếu command và môi trường |
| Benchmark và soak                   | [`runs/`](runs/), [`.perf-results/`](.perf-results/)                                                                                                                                                                             | Artifact local/run-specific; không thay thế nghiệm thu production                                        |

### Quy tắc kết luận

1. Tính năng “đã có trong mã nguồn” khác với tính năng “đã nghiệm thu production”.
2. Cấu hình, script, Docker profile và biến môi trường không đồng nghĩa triển khai
   hoặc vận hành thực tế.
3. Benchmark local chỉ dùng để đánh giá xu hướng trong cùng fixture/topology;
   không suy diễn population hoặc thiết bị production.
4. Attestation, BLE, Redis HA/Sentinel và Google/Apple verifier phải có bằng chứng
   thiết bị/thực tế tương ứng mới ghi là đạt.
5. Khi tài liệu mô tả khác mã nguồn, mã nguồn và test đi kèm được ưu tiên để
   xác minh; tài liệu cần được cập nhật hoặc ghi rõ là khác biệt chưa giải quyết.
