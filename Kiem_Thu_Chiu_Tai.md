# BÁO CÁO KIỂM THỬ CHỊU TẢI HỆ THỐNG ĐIỂM DANH GPS

> **Ngày tổng hợp:** 13/12/2026
> **Phạm vi:** Kiểm thử hiệu năng và tính toàn vẹn sau tải của backend check-in, Worker, Redis và PostgreSQL.
> **Kết luận ngắn:** Lượt laptop soak mới nhất đạt gate 100 req/s × 30 phút và đối soát đủ dữ liệu sau flush. Đây mới là một repetition; repeatability chưa đánh giá, `readyForPhase1=false`, và kết quả không chứng nhận SLA hay công suất production.

## 1. Mục tiêu

Báo cáo ghi lại cách kiểm thử, môi trường, loại tải, tiêu chí đạt, kết quả đã lưu và các giới hạn diễn giải. Phạm vi không chỉ là thời gian phản hồi API mà còn xác minh attempt, lịch sử, audit, integrity, attendance record, queue/buffer và trạng thái finalize sau khi tải dừng.

Các nguồn chính:

- [Perf README](./server/attendance/perf/README.md) — hướng dẫn stack, kịch bản k6 và tiêu chí baseline.
- [Báo cáo hạ tầng chịu tải](./Ha_Tang_Chiu_Tai.md) — mô hình kiến trúc, sizing và các kết quả được tổng hợp.
- Run `20261213T032905808Z-15524` — lượt laptop soak mới nhất; gate soak và kiểm tra integrity sau flush đều PASS.
- Run `20261208T052016398Z-20732` — run lịch sử có timeout flush; late recheck sau đó đủ dữ liệu nhưng không hồi tố gate cũ.
- Các run `phase6-*` và `pgpool-*` — profile pilot/target/stress, network, burst và ma trận pool.

Artifact của run mới nằm trong `.perf-results/20261213T032905808Z-15524/`; artifact cũ nằm trong các thư mục `runs/`. Các thư mục này bị Git ignore, có thể đọc trong worktree hiện tại nhưng không được bảo đảm đi cùng một bản clone khác. Nội dung báo cáo trích số liệu cần thiết và giữ run ID để truy vết.

## 2. Kiến trúc và phương pháp đo

### 2.1. Test stack

Stack hiệu năng được cô lập khỏi Compose ứng dụng thông thường, với PostgreSQL/Redis volumes riêng. Topology phổ biến trong các run được ghi nhận:

```text
k6 load generator
        |
        v
Nginx load balancer
        |
        +--> API replica 1
        +--> API replica 2
        +--> API replica 3
                 |
                 +--> Redis queue / pending / attendance buffer
                 +--> PostgreSQL qua PrismaPg

Worker riêng --> Redis attempt queue --> PostgreSQL
```

Baseline laptop thường dùng 3 API, 1 Worker và 2 worker shards; cấu hình pool phổ biến là API 2 / Worker 3 cho mỗi Prisma client. Backpressure của attempt queue mặc định kích hoạt khi backlog lớn hơn 2.000. Redis/DB không mở cổng công khai trong local performance stack.

### 2.1.1. Thành phần được kiểm thử và vai trò

| Thành phần | Phân loại | Vai trò trong phép thử | Điều cần quan sát |
|---|---|---|---|
| Nginx load balancer | Hệ thống được kiểm thử | Nhận traffic của k6 và phân phối tới API replicas | Lỗi 502, upstream connect/header time, giữ kết nối và cấu hình upstream |
| API replicas | Hệ thống được kiểm thử | Xác thực request, đọc cache, kiểm tra điều kiện check-in và đưa attempt vào xử lý | Request rate, P95/P99 phía server, lỗi HTTP, Event Loop và fallback DB reads |
| Worker | Hệ thống được kiểm thử | Drain attempt queue, ghi attempt/history/audit/integrity và tham gia xử lý attendance buffer | Tốc độ drain, backlog theo shard, batch duration, restart và lỗi persistence |
| Redis | Hệ thống được kiểm thử | Queue/pending, live state, device/session cache và attendance buffer | Backlog, buffer, memory, latency, lỗi ghi và độ ổn định sau flush |
| PostgreSQL | Hệ thống được kiểm thử | Lưu trữ bền vững cho attempt, attendance, history, audit, integrity và outbox | Pool wait, query/lock, row counts, duplicates, `finalizedAt` và outbox |
| k6 | Bộ tạo tải | Phát request theo arrival rate hoặc VU đã cấu hình; thu client-side latency và check result | Sent/completed/accepted, P50/P95/P99, lỗi, dropped iterations và checks |
| `prepare` / fixture | Công cụ chuẩn bị | Tạo users, tokens, sessions, roster và cấu hình fixture trước lúc bắn tải | Số user/session, thời hạn session, cohort và tính duy nhất dữ liệu |
| `verify` / verifier | Công cụ hậu kiểm | Đối chiếu database và Redis trước/sau flush | Attempts, records, histories, audits, integrity, duplicates, backlog, buffer, finalized/outbox |
| Prometheus / Grafana | Công cụ quan sát | Thu metrics API/Worker và hiển thị xu hướng trong lúc chạy | Đủ targets/series từ từng replica; histogram API và batch flush |
| Docker stats / PostgreSQL stats / logs | Công cụ chẩn đoán | Ghi tài nguyên container, connection/query activity và lỗi runtime | CPU/RAM, pool connections, `pg_stat_activity`, `pg_stat_statements`, compose logs |

**Ranh giới phép đo:** k6 đo thời gian từ phía client; metric `server_request_ms` đo thời gian trong API. Worker, Redis và PostgreSQL có thể tiếp tục công việc sau khi API đã trả response, nên cần verifier riêng để kết luận dữ liệu đã bền vững.

Các lượt local hiện chủ yếu kiểm thử API/Worker/Redis/PostgreSQL trong Docker, không phải thử nghiệm điện thoại thật, Wi-Fi/4G thật, hay năng lực của Google Play Integrity/Apple App Attest trên thiết bị thật. Fixture webhook trỏ tới đích local không gửi sự kiện ra dịch vụ ngoài; token attestation perf là token kiểm thử. Những phụ thuộc ngoài này phải có bài nghiệm thu riêng nếu nằm trong yêu cầu release.

### 2.2. Dạng tải và cách đặt tải

| Dạng test | Cách tạo tải | Câu hỏi được trả lời |
|---|---|---|
| Warm-up | Arrival rate thấp trong thời gian ngắn | Stack có khởi động ổn định, metrics/health đã sẵn sàng chưa? |
| Constant arrival rate | `rate.js` phát số iteration/giây cố định | API nhận được bao nhiêu request trong tải duy trì; có 503, dropped iteration hoặc latency tăng không? |
| Soak | Giữ arrival rate trong nhiều phút đến 30 phút | Queue, memory, latency và khả năng flush có ổn định theo thời gian không? |
| Burst | Một VU đồng thời cho mỗi user/fixture; ví dụ 1.000 hoặc 1.200 VU | Hệ thống phản ứng thế nào khi tải dồn vào trong cửa sổ ngắn? |
| Network emulation | Thêm delay/jitter/loss vào namespace k6 | Tác động của RTT/network lên latency phía client là gì? |
| Pool matrix | Lặp cùng profile với pool Small/Medium/Large | Pool nào đáp ứng yêu cầu mà vẫn nằm trong ngân sách connection? |
| Mixed outcome/retry | Vị trí hợp lệ, vùng REVIEW, GPS reject, mock GPS và retry | Tải có làm sai verdict, số lần thử hoặc trạng thái attendance không? |
| Race/read/roster | Dùng chung device, đồng thời cùng user, đọc chi tiết và poll roster | Có tranh chấp dữ liệu, đọc fallback hoặc nút thắt ở API đọc không? |

**Arrival rate** là số iteration/request mà k6 cố gắng khởi chạy mỗi giây. **VU** là số virtual user đang chạy đồng thời; VU có thể phải chờ phản hồi trước iteration tiếp theo. Vì vậy không quy đổi VU thành req/s. Burst 1.200 VU không phải bài test 1.200 req/s trong một khoảng dài.

Mỗi profile cần ghi rõ ít nhất: loại tải, arrival rate hoặc VU, thời gian, số repetition, số fixture users, số session, số API/Worker, pool size, shard count, network shaping và threshold. Nếu thiếu một trong các thông số này thì không nên so P95/throughput với run khác.

### 2.3. Chỉ số và ý nghĩa

- **k6 `http_req_duration` P50/P95/P99:** thời gian end-to-end do load generator quan sát; bao gồm network, Nginx, hàng đợi xử lý và phản hồi.
- **`server_request_ms` / `server_handler_ms`:** thời gian phía API; không đại diện cho toàn bộ độ trễ client.
- **HTTP/application errors:** lỗi API, gồm cả `503` Backpressure; thống kê riêng `502`, EOF, reset, DNS, timeout và lỗi transport.
- **Dropped iterations:** iteration không bắt đầu/hoàn tất theo arrival-rate profile.
- **Queue/backlog/pending/buffer:** độ trễ giữa chấp nhận request, persist attempt và flush attendance.
- **Pool acquire wait, PostgreSQL activity/query, CPU/RAM và Event Loop:** dữ liệu chẩn đoán nút thắt; không phải một mình chỉ số nào chứng minh throughput.
- **Verifier sau flush:** đối soát attempt, attendance, history, audit, integrity, duplicate, queue/buffer, finalized session và webhook outbox.

HTTP request được chấp nhận không đồng nghĩa mọi dữ liệu đã bền vững ở PostgreSQL. `before-flush` và `after-flush` là hai pha kiểm chứng khác nhau.

## 3. Điều kiện trước khi bắt đầu kiểm thử

Không bắt đầu phát tải cho tới khi các điều kiện dưới đây được xác nhận. Mục đích là giữ cho các repetition có thể so sánh và tránh tải nhầm database/dịch vụ thật.

| Điều kiện | Yêu cầu cần ghi/xác nhận | Vì sao quan trọng |
|---|---|---|
| Môi trường và database | Dùng performance stack cô lập và database chính xác `gps_attendance_loadtest`; xác nhận đúng Compose project trước khi chạy | Ngăn ghi test data vào local app data, staging hoặc production |
| Phiên bản code | Ghi commit, image ID/digest, Compose file và test script; không rebuild giữa các repetition của cùng profile | Bảo đảm so sánh cùng binary/cấu hình |
| Topology | Ghi số API replicas, Worker replicas, worker shards, Nginx, Redis và PostgreSQL | Những thay đổi này ảnh hưởng cả capacity lẫn bottleneck |
| Resource limits | Ghi CPU/RAM của host và từng container; theo dõi liệu load generator có cùng host với hệ thống không | CPU contention làm lệch latency/throughput |
| Database capacity | Ghi PostgreSQL version, `max_connections`, pool max của mỗi loại process, tool pool và reserve | Ngăn quá tải connection; phải tính cả các Prisma pools và replicas |
| Fixture | Ghi users, sessions, roster size, số lần thử/user, thời gian mở/đóng/review và scenario | Xác định số record mong đợi, shard distribution và thời điểm flush |
| User/token | Dùng token test và user riêng; với rate test fixture phải đủ cho toàn bộ iteration dự kiến; với burst phải khớp `LOAD_VUS` và `LOAD_USERS` | Tránh thiếu user, reuse sai fixture hoặc tạo kết quả sai do rate limit |
| Dữ liệu ban đầu | Tạo fixture mới cho mỗi run; kiểm tra session/users đã chuẩn bị đúng trước khi tải | Không để dữ liệu của run trước làm tăng record count hoặc làm sai số liệu |
| Cache/warm-up | Ghi rõ cache đã được pre-warm hay chưa; chạy warm-up theo đúng profile | Kết quả cold start và steady state không thể so trực tiếp |
| Network | Ghi delay, jitter, loss và vị trí load generator; không gọi network emulation là test mạng thiết bị thật | Tách ảnh hưởng của RTT khỏi hiệu năng API/DB |
| Observability | API/Worker healthy; Prometheus scrape đủ từng replica; verifier và DB metrics hoạt động trước khi bắn tải | Thiếu telemetry làm run không đủ dữ liệu để chẩn đoán/gate |
| Cô lập tải | Chỉ một baseline trên stack/database tại một thời điểm; không chạy load test khác song song | Tránh cạnh tranh tài nguyên và dữ liệu giữa hai phép thử |
| An toàn | Chỉ dùng secrets test; không mở DB/Redis/API benchmark ra Internet; không bật `LOAD_TEST_MODE` trong production | Ngăn lộ token/secret hoặc gây tải ngoài phạm vi được phép |

### 3.1. Fixture và số lượng dữ liệu mong đợi

- `prepare` tạo users/token/session/roster cho scenario. Lưu lại số lượng đầu vào, không chỉ số request dự kiến.
- Với rate test, fixture phải đủ user duy nhất cho toàn bộ iteration. Ví dụ soak 100 req/s trong 1.800 giây cần xấp xỉ 180.000 lượt check-in; run chính dùng 180.100 user trong 10 session.
- Với burst, số VU phải khớp số user/token dùng được; nếu mismatch, bài test có thể đo lỗi fixture thay vì năng lực hệ thống.
- Với standard scenario, verifier phải biết trước số `accepted`, số roster users, số session và trạng thái ban đầu.
- Với mixed scenario, cần khai báo số user từng cohort (VALID/REVIEW/REJECTED/retry) và số record mong đợi cho từng cohort.
- Mỗi repetition cần fixture/session mới hoặc quy trình reset có kiểm soát; không dùng lại session đã finalized.

### 3.2. Hai pha kiểm chứng dữ liệu

| Pha | Điều kiện thực hiện | Điều cần thấy | Không được kết luận |
|---|---|---|---|
| `before-flush` | Sau tải và sau khi Worker đã ghi attempt/event theo thiết kế, nhưng trước khi attendance buffer được flush | Attempt/history/audit/integrity theo fixture; buffer chứa trạng thái attendance dự kiến; chưa finalize session nếu standard flow chưa tới thời điểm flush | Không coi việc buffer còn dữ liệu là lỗi nếu bài test đang chủ ý kiểm tra trước flush |
| `after-flush` | Sau khi job flush chạy và verifier chờ trong timeout đã cấu hình | Đủ `AttendanceRecord`, buffer/queue/pending rỗng, không duplicate, session finalized và outbox đúng nếu có integration | Không coi API 2xx hoặc queue rỗng đơn lẻ là bằng chứng toàn pipeline đã hoàn tất |

Lưu kết quả hai pha riêng biệt. Nếu `after-flush` timeout, ghi rõ timeout, số session/row đã hoàn tất tại thời điểm đó và có/không có late recheck. Late recheck là thông tin bổ sung, không hồi tố gate timeout.

## 4. Tiêu chí đánh giá

### 4.1. Gate chức năng/tính toàn vẹn

Một lượt full pipeline cần xác nhận:

1. `sent`, `completed` và `accepted` được báo cáo riêng; mọi sai lệch được giải thích.
2. Kết quả check-in và attempt persisted khớp với accepted theo định nghĩa của test.
3. Với standard fixture, đối soát đủ `AttendanceAttempt`, `AttendanceHistoryEvent`, `AuditLog`, `DeviceIntegrityCheck`.
4. Attendance roster sau flush có đủ hàng dự kiến; status present/absent đúng fixture.
5. Không duplicate; queue, pending và attendance buffer về trạng thái mong đợi.
6. Session được finalize và outbox delivery đúng số lượng nếu fixture dùng integration.
7. Không có lỗi ứng dụng, lỗi hạ tầng hoặc dropped iteration ngoài tiêu chí đã định.

### 4.2. Gate latency/repeatability

- Threshold mặc định trong runner baseline: k6 P95 dưới 250 ms; đây là ngưỡng nội bộ của bài test, không phải SLA production đã thỏa thuận.
- Một profile baseline phải có ít nhất ba repetitions để đánh giá repeatability.
- Repeatability đạt nếu relative spread tối đa 20% **hoặc** absolute spread tối đa 5 ms, theo cấu hình runner.
- Một lần lặp không thể chứng minh độ ổn định; P95 spread bằng 0 ở một mẫu duy nhất không được coi là repeatability đạt.
- Ngưỡng riêng của các bài burst/API có thể khác README; khi báo cáo phải ghi đúng profile và không so trực tiếp giữa các cấu hình khác nhau.

### 4.3. Phân loại kết quả

| Trạng thái | Cách hiểu |
|---|---|
| PASS của một repetition | Các kiểm tra riêng của lượt đó qua; chưa chắc toàn profile hoặc Phase gate đạt. |
| PASS của profile | Các repetitions và ngưỡng được định nghĩa cho profile cùng đạt. |
| `COMPLETED_WITH_THRESHOLD_FAILURES` | Runner thu đủ dữ liệu nhưng có gate hiệu năng/tính ổn định không đạt. |
| `INVALID_INFRA_INTERRUPTED` | Đo bị lỗi hạ tầng như 502, DNS, EOF hoặc transport; không dùng làm số liệu hiệu năng hợp lệ. |
| Ready for Phase 1 = NO | Không đủ điều kiện chuyển giai đoạn theo gate tổng hợp, kể cả khi một số profile riêng lẻ PASS. |

### 4.4. Điều kiện PASS/FAIL theo loại kiểm tra

| Nhóm điều kiện | PASS khi | FAIL hoặc INVALID khi |
|---|---|---|
| Sẵn sàng chạy | API, Worker, Redis, PostgreSQL, load balancer và metrics healthy; đúng DB/fixture; cấu hình được lưu | Nhầm môi trường/DB, thiếu fixture hoặc target metrics, resource limits không rõ |
| Request delivery | `sent`, `completed`, `accepted` được giải thích; dropped iterations bằng 0 nếu profile yêu cầu | Có request bị bỏ, completion/acceptance lệch không được giải thích |
| HTTP và transport | Không có lỗi vượt ngưỡng profile; `503` được tách khỏi `502`/transport | Backpressure 503 làm mất accepted request thì profile không đạt; 502/DNS/EOF/reset/timeout làm run invalid về hạ tầng |
| Latency | P95 đạt threshold đã cấu hình cho đúng profile | Vượt threshold; không dùng threshold của profile khác để đổi verdict |
| Durability | `after-flush` đủ record/status, finalize và outbox theo fixture; queue/buffer/pending rỗng | Verifier timeout, thiếu record, session chưa finalize, còn queue/buffer hoặc sai payload/outbox |
| Idempotency/integrity | Không duplicate; counts và quan hệ attempt/history/audit/integrity khớp scenario | Duplicate, thiếu event/check/audit hoặc sai status/reason |
| Repeatability | Có ít nhất 3 repetitions và spread đạt điều kiện relative <=20% hoặc absolute <=5 ms | Chỉ có một repetition thì **NOT ASSESSED**; nhiều lượt nhưng spread vượt cả hai điều kiện thì FAIL |
| Hạ tầng | Không có gián đoạn không mong muốn; logs/metrics đầy đủ | Gián đoạn generator/daemon/network/DB làm số liệu không còn hợp lệ |

Đối với standard check-in fixture, baseline runner thường kỳ vọng `attempts = accepted`, `history = audit = 2 × attempts`, `integrity checks = attempts`; sau flush attendance phải bằng roster size. Đây là kỳ vọng của standard scenario, không áp dụng máy móc cho mixed/review scenario nếu luồng nghiệp vụ chủ ý ghi record sớm hoặc tạo số event khác. Mỗi scenario phải định nghĩa công thức dự kiến trước khi chạy.

### 4.5. Threshold phải đọc theo profile

| Profile/metric | Threshold được dùng trong cấu hình hiện có | Ghi chú |
|---|---:|---|
| Baseline rate/soak `http_req_duration` | P95 `< 250 ms` mặc định | Có thể đặt qua `PERF_P95_MS`; không phải SLA production |
| Burst check-in chuẩn | README mô tả P95 `< 50 ms` cho ngưỡng chặt | Một số lượt chẩn đoán dùng `P95_MS=250`; phải ghi threshold thực tế của run |
| API internal `server_request_ms` | Có profile theo dõi mục tiêu `< 60 ms` | Là thời gian phía server, không thay thế k6 end-to-end P95 |
| Repeatability | Relative spread `<= 20%` **hoặc** absolute spread `<= 5 ms` | Chỉ đánh giá khi có tối thiểu ba lượt cùng profile |

Nếu threshold không được ghi trong run manifest hoặc k6 summary, chỉ báo số đo quan sát được và đánh dấu threshold là chưa xác định; không tự suy diễn PASS.

## 5. Kết quả benchmark có artifact

### 5.1. Soak laptop: 100 req/s trong 30 phút

Run mới nhất: `20261213T032905808Z-15524`

Môi trường: Docker Desktop, 12 CPU và 8,154,976,256 bytes RAM theo manifest. 3 API, 1 Worker, 2 shards; API/Worker pool lần lượt 2/3; 10 session fixture; 100 req/s trong 1.800 giây; một repetition. k6 và stack cùng host. PostgreSQL dùng cấu hình mặc định của perf Compose; PostgreSQL, Redis và fixture dùng volume riêng, sạch. Manifest ghi revision `a26069685bb576263d094763c30b0964accb08be` và `worktreeDirty=true`; cần giữ lưu ý này khi tái lập hoặc đối chiếu image.

| Chỉ số | Kết quả |
|---|---:|
| Warm-up | 40 req/s × 20 giây; 801 sent/completed/accepted; P95 6.183 ms |
| Soak | 180.001 sent, 180.001 completed, 180.001 accepted; khoảng 100.009 req/s |
| k6 P50 / P90 / P95 / P99 | 3.871 / 12.021 / 18.217 / 75.594 ms |
| HTTP/application errors, 503, 502/transport | 0 |
| Dropped iterations / duplicates / `tooManyClients` | 0 / 0 / 0 |
| Attempt persisted | 180.001 |
| History / audit / integrity | 360.002 / 360.002 / 180.001 |
| DB fallback reads từ check-in | 0 |
| Attendance sau flush | 180.100 rows: 180.001 present, 99 absent |
| Session finalized / webhook delivered | 10/10 / 10/10 |
| Redis sau flush | Buffer, attempt queue, pending và duplicate đều 0 |
| Gate lượt soak | **PASS** — `laptopSoakPassed=true`, `performancePassed=true`, `integrityReconciled=true` |
| Repeatability / tổng hợp Phase 1 | Chưa đánh giá (1 repetition); `readyForPhase1=false` |

Đây là lượt hoàn tất end-to-end: verifier sau flush đối soát đủ 180.100 attendance rows cùng attempt/history/audit/integrity, không còn queue/buffer/pending và cả 10 session đã finalize. Không có lỗi HTTP, 503, lỗi transport hay dropped iteration.

Run lịch sử `20261208T052016398Z-20732` vẫn giữ verdict FAIL của chính run đó: verifier timeout ở 4/10 session, còn 88.540/180.100 attendance rows; late recheck sau đó cho thấy dữ liệu đã drain đủ nhưng không hồi tố gate. Một lượt exploratory `20261213T024501688Z-14224` khác chạy trên volume đã tích lũy với PostgreSQL tuning thử nghiệm, gặp 1.595 lỗi 503 và verifier kết nối DB lỗi. Vì cấu hình và volume cùng khác, không quy nguyên nhân cho một yếu tố; lượt exploratory này không được dùng làm baseline chính thức. Lượt mới dùng volume sạch và cấu hình PostgreSQL mặc định.

### 5.2. Profile pilot: 150 req/s × 60 giây

Run: `phase6-pilot-20261207T212235Z`; topology 3 API / 1 Worker. Warm-up 40 req/s × 20 giây, sau đó ba repetition ở 150 req/s × 60 giây.

| Repetition | Sent / accepted | k6 P95 | HTTP error / 503 | Integrity sau flush |
|---|---:|---:|---:|---|
| 1 | 9.000 / 9.000 | 9.29 ms | 0 / 0 | PASS |
| 2 | 9.001 / 9.001 | 7.21 ms | 0 / 0 | PASS |
| 3 | 9.000 / 9.000 | 7.59 ms | 0 / 0 | PASS |

Profile internal của run `phase6-pilot-20261207T212235Z` đạt gate: P95 spread 2.08 ms, dưới ngưỡng tuyệt đối 5 ms; không lỗi, duplicate, backlog hay gián đoạn hạ tầng. Tuy vậy, `Ready for Phase 1` của run tổng hợp tháng 12/7 vẫn là **NO**; đây là kết quả lịch sử, không phải verdict của soak mới nhất.

### 5.3. Profile target: 200 req/s × 300 giây

Run: `phase6-target-20261207T213032Z`; ba repetition.

| Repetition | Accepted | k6 P95 | Application errors / 503 | Kết quả lượt |
|---|---:|---:|---:|---|
| 1 | 60.000 | 7.63 ms | 0 / 0 | PASS |
| 2 | 60.000 | 9.33 ms | 0 / 0 | PASS |
| 3 | 58.100 | 88.24 ms | 1.902 / 1.902 | FAIL |

Không có transport/infrastructure error, nhưng lần thứ ba bị Backpressure và chỉ chấp nhận 58.100 trên khoảng 60.000 request. P95 spread 80.60 ms và drift 1,055.97%; profile **không ổn định, không đạt**. Hai lượt đầu pass không đủ để kết luận 200 req/s là tải an toàn.

### 5.4. Profile stress: 250 req/s × 300 giây

Run: `phase6-stress-20261207T215819Z`; ba repetition.

| Repetition | Accepted | k6 P95 | HTTP errors / 503 | Kết quả lượt |
|---|---:|---:|---:|---|
| 1 | 75.001 | 10.70 ms | 0 / 0 | PASS |
| 2 | 75.001 | 20.20 ms | 0 / 0 | PASS |
| 3 | 75.000 | 7.91 ms | 0 / 0 | PASS |

Từng repetition qua HTTP, integrity và performance threshold; nhưng P95 spread 12.29 ms, drift 155.27% khiến gate repeatability fail. Kết luận: ba lượt riêng lẻ hoàn tất, nhưng hệ thống **chưa chứng minh được độ ổn định ở 250 req/s**.

### 5.5. Network emulation và soak

Run: `phase6-network-soak-20261207T222700Z`; shaping khoảng RTT 100 ms (50 ms delay mỗi chiều, jitter 10 ms), packet loss theo cấu hình run; cùng topology 3 API / 1 Worker.

| Profile | Lượt | Tải | k6 P95 | Errors / dropped | Repeatability |
|---|---:|---:|---:|---:|---|
| Internal | 3 | 150 req/s × 60 giây | 18.65 / 10.48 / 9.96 ms | 0 | FAIL: spread 8.70 ms |
| Network RTT ~100 ms | 3 | 200 req/s × 60 giây | 123.78 / 123.18 / 118.45 ms | 0 | PASS: drift 4.50% |
| Soak | 3 | 200 req/s × 300 giây | 7.31 / 20.77 / 11.79 ms | 0 | FAIL: spread 13.46 ms |

Các repetition của network profile đều đối soát đủ và không có HTTP error; profile network đạt tiêu chí repeatability được cấu hình. Trong run tổng hợp lịch sử này, internal và soak không ổn định theo P95, nên verdict khi đó vẫn `Ready for Phase 1 = NO`. Network shaping chỉ áp dụng lên load generator; không thay thế thử nghiệm điện thoại trên Wi-Fi/4G thực tế.

### 5.6. Burst 300 req/s × 30 giây

Run: `phase6-burst-20261207T230433Z`; ba repetition.

| Repetition | Sent | Accepted | k6 P95 | HTTP errors / Backpressure 503 |
|---|---:|---:|---:|---:|
| 1 | 9.000 | 7.483 | 461.86 ms | 1.517 |
| 2 | 9.001 | 8.545 | 48.32 ms | 456 |
| 3 | 9.000 | 8.724 | 282.30 ms | 276 |

Đây là các HTTP 503 do backpressure, không phải lỗi transport. Mọi lượt đều không đạt; P95 spread 413.54 ms. Kết quả cho thấy cơ chế bảo vệ từ chối phần tải vượt khả năng xử lý ở profile này, nhưng không nên dùng các số này như throughput steady-state.

### 5.7. Ma trận PostgreSQL pool

Run set: `pgpool-20261207T072927409Z-6776-*`; 3 API / 1 Worker, warm-up và ba lượt internal 150 req/s × 60 giây mỗi tier.

| Tier | Pool API/Worker mỗi Prisma client | Lượt request / integrity | Repeatability | Kết luận |
|---|---:|---|---|---|
| Small | 2 / 3 | 3/3 repetition pass; không lỗi/503, đầy đủ attempt/attendance/history/audit | P95 spread 3.61 ms | PASS |
| Medium | 4 / 6 | 3/3 repetition pass; không lỗi/503, đối soát đủ | P95 spread 2.41 ms | PASS |
| Large | 8 / 12 | 3/3 lượt đạt HTTP/integrity | P95 spread 5.24 ms, ngoài ngưỡng tuyệt đối 5 ms | FAIL repeatability |

Small là pool nhỏ nhất qua profile này, được chọn làm cấu hình pilot; Medium là phương án rollback có điều kiện. Tier Large không bị lỗi request trong các lượt, nhưng vẫn fail repeatability. Kết quả local không thay thế việc tính tổng connection theo số replica, hai Prisma pool/process, tools/admin và `max_connections` của môi trường đích.

### 5.8. Burst VU và các profile lịch sử

Các bài 1.000/1.200 VU khác với rate test:

- Một lượt 1.000 VU ghi nhận 0 HTTP errors và `checkInDatabaseReads=0`, nhưng k6 P95 khoảng 1.64 giây; không đạt ngưỡng latency 250 ms. Một lượt Fastify + pipeline khác có P95 khoảng 1.97 giây.
- Một lượt Phase 1 warm-up 100 request có P95 thấp hơn nhiều; không đại diện cho burst 1.000 VU.
- Run Phase 1 API/Worker split ghi nhận burst 1.000 VU không lỗi HTTP nhưng `server_request_ms` P95 khoảng 401.92 ms và k6 P95 4.60 giây; latency gate không đạt.
- Profile mixed outcome có kịch bản hợp lệ/REVIEW/reject/retry. Tài liệu ghi một lần chạy local 1.300/1.300 request không lỗi HTTP; check-in P95 2.09 giây, review P95 35.4 ms. Bài đó báo cáo latency nhưng không tự gate latency; không xem là load target đạt.
- Các lượt RPS local ngày 4/12 ghi nhận 150 req/s × 30 giây và 175 req/s × 60 giây không lỗi; kết quả 200 req/s biến thiên giữa lượt; 250 req/s × 30 giây có lỗi/Backpressure. Đây là cấu hình và lần chạy khác, không gộp vào các run phase6.

## 6. Ma trận kịch bản chức năng dưới tải

| Kịch bản | Kiểm tra cần thiết | Điều kiện kết luận |
|---|---|---|
| Standard check-in | GPS hợp lệ, attempt, integrity, history/audit, buffer và flush | Đối soát accepted với dữ liệu persisted; đủ roster sau flush; không duplicate |
| Mixed outcomes | Approved/Review/Rejected, GPS boundary, mock location, retry limit | Verdict/reason đúng từng cohort; status record đúng sau flush |
| Shared-device race | Hai user cùng device; nhiều request cùng user | Một kết quả được kiểm soát đúng; không tạo record/trust mapping sai |
| Lecturer read/poll | Live snapshot, ETag/304, nhiều session/organizer | Roster/version đúng, poll không tạo DB fallback không mong muốn |
| Read detail/history | Đọc session detail, attempts/history theo session | Latency/DB query/response payload đo riêng với check-in write path |
| Worker restart | Dừng Worker giữa backlog rồi khởi động lại | Queue được drain, idempotency giữ nguyên, không mất/nhân đôi attempt |
| Backpressure | Tăng backlog qua threshold | API trả 503 + Retry-After theo hợp đồng; khi backlog giảm, hệ thống phục hồi |
| DB/Redis failure | Mô phỏng connection/Redis outage có kiểm soát | Ghi nhận fail-closed/error behavior, retry và cảnh báo; không có success giả |
| Redis Sentinel | Failover và khôi phục kết nối | Đo RPO/RTO, queue/buffer reconciliation sau failover |

README định nghĩa nhiều kịch bản trên; không phải tất cả đều có kết quả lặp lại và gate chính thức trong evidence được tóm tắt ở báo cáo này. Unit/E2E pass của từng module không thay cho các test tải/failover này.

## 7. Phân tích nút thắt và cách đọc telemetry

1. **HTTP P95 cao, server P95 thấp:** xem client/network, Nginx upstream connect/header, socket reuse, generator CPU và connection scheduling.
2. **Server P95 cao, Event Loop utilization/delay cao:** profile CPU Node.js, serialization, validation, crypto/JWT, synchronous work.
3. **Server latency cao, Event Loop thấp:** xem Redis/DB dependency, pool acquire wait, network hoặc lock/query time.
4. **Backlog tăng liên tục:** so sánh attempt arrival `λ` với Worker drain `μ`; tăng API replicas không tự tăng Worker throughput.
5. **Attempt queue về 0 nhưng attendance buffer còn:** queue drain chưa đồng nghĩa session đã flush/finalize.
6. **Redis memory sát maxmemory:** kiểm tra key growth và buffer; `noeviction` không bảo đảm ghi vẫn thành công khi hết bộ nhớ.
7. **PostgreSQL pool waiting tăng:** xem `DB_POOL_MAX`, hai pool trên mỗi process, tổng replica, tool pool/admin và giới hạn DB trước khi tăng pool.
8. **Verifier timeout, sau đó late recheck pass:** ghi hai kết quả tách biệt; gate ban đầu vẫn FAIL nếu timeout là tiêu chí nghiệm thu.

Container CPU% có thể vượt 100% do nhiều lõi; các lần đo trên laptop còn có cạnh tranh giữa k6 và stack. Không so CPU/P95 từ run khác nhau nếu image, resources, fixture, pool, replicas, rate, duration hoặc network profile không khớp.

## 8. Quy trình tái lập baseline

Từ root repository, `pnpm perf:baseline` xây dựng image từ checkout hiện tại, chuẩn bị stack riêng, xác nhận health/metrics và chạy các profile đã cấu hình. Baseline mặc định theo README gồm warm-up, ba lượt internal, ba network-emulated và ba lượt soak; tuy nhiên tham số thay đổi được và từng report phải ghi rõ giá trị thực tế.

Quy trình high-level:

1. Xác nhận Docker host đủ tài nguyên, `.env` là secrets test riêng, Compose stack là performance stack.
2. Kiểm tra runner bằng `node scripts/run-perf-baseline.mjs --dry-run`.
3. Chạy baseline; không chạy nhiều baseline song song trên cùng stack/database.
4. Giữ nguyên run ID, manifest image/limits, k6 JSON, Prometheus, PostgreSQL stats, logs và verifier.
5. Xác minh `before-flush`, chạy/đợi flush, rồi xác minh `after-flush`.
6. Chỉ kết luận PASS khi profile gate, post-flush integrity và repeatability đều đạt; ghi riêng profile không lặp hoặc run bị hạ tầng gián đoạn.
7. Với nghiệm thu Linux, phát tải từ máy vật lý riêng và lưu metrics từng API replica/Worker; không dùng runner cùng host làm bằng chứng thay thế.

Artifact của lượt soak mới nhất:

- `.perf-results/20261213T032905808Z-15524/baseline-summary.md`
- `.perf-results/20261213T032905808Z-15524/gate-check.json`
- `.perf-results/20261213T032905808Z-15524/laptop-soak-r01/verify-after-flush.json`
- `.perf-results/20261213T032905808Z-15524/laptop-soak-r01/resource-peaks.json`

Artifact run lịch sử 30 phút `20261208T052016398Z-20732`:

- `runs/20261208T052016398Z-20732/baseline-summary.md`
- `runs/20261208T052016398Z-20732/baseline-result.json`
- `runs/20261208T052016398Z-20732/gate-check.json`
- `runs/20261208T052016398Z-20732/k6/k6-summary-laptop-soak-iter1.json`
- `runs/20261208T052016398Z-20732/verify/verifier-laptop-soak-iter1.json`
- `runs/20261208T052016398Z-20732/verify/verifier-after-flush-late.json`
- `runs/20261208T052016398Z-20732/metrics/` và `runs/20261208T052016398Z-20732/postgres/`

Các đường dẫn trên trỏ đến artifact bị Git ignore, không phải bằng chứng được commit trong repository.

## 9. Hạn chế và kế hoạch nghiệm thu tiếp

### Hạn chế hiện tại

- Soak 100 req/s × 30 phút mới có một repetition; lượt đó đạt gate, nhưng chưa đủ để đánh giá repeatability. Gate tổng hợp `readyForPhase1` vẫn false.
- Một số profile 150/200/250 req/s có lần pass, lần fail hoặc P95 spread vượt giới hạn; không thể đưa ra một throughput production cố định.
- Bursts 300 req/s bị Backpressure; 1.000+ VU có thể không lỗi HTTP nhưng vẫn có latency client rất cao.
- Các kết quả chủ yếu là Docker Desktop/local; load generator chia sẻ host với stack.
- Chưa có kết quả Linux-native nhiều repetition với generator độc lập được đưa vào evidence set này.
- Failover Redis Sentinel, restore database production-like, network thiết bị thật và điều kiện tải theo ngày cao điểm cần kiểm thử riêng.

### Kế hoạch đề xuất

1. Lặp lại soak 100 req/s × 30 phút tối thiểu ba lần cùng topology, image, volume policy và giới hạn tài nguyên; lưu P95 từng lượt, throughput, lỗi, queue peak, thời gian drain và kết quả integrity.
2. Chọn Linux target có CPU/RAM/SSD và PostgreSQL limits được ghi rõ; đặt k6 trên máy riêng.
3. Chạy warm-up, sau đó 150 req/s × 60 giây ba lần; 200 req/s × 300 giây ba lần; chỉ tăng tải sau khi 100% integrity đạt.
4. Thực hiện burst 1.000/1.200 VU, mixed outcomes, shared-device race, đọc roster/detail và worker restart; lưu kết quả từng scenario riêng.
5. Chạy profile network RTT 100 ms và điều kiện packet loss phù hợp; thêm thử nghiệm trên điện thoại thật để kiểm tra Wi-Fi/4G.
6. Đo Redis maxmemory/headroom, Worker drain rate, PostgreSQL pool wait/locks, query statistics, HTTP P95/P99, server P95/P99 và tài nguyên từng replica.
7. Diễn tập Redis failover và PostgreSQL backup/restore; đối chiếu dữ liệu trước/sau, ghi RPO/RTO đo được.

## 10. Kết luận

Lượt laptop soak mới nhất `20261213T032905808Z-15524` đã đạt gate của profile 100 req/s × 30 phút: P95 18.217 ms, 0 lỗi HTTP/503/transport, 180.001 attempt được persist, đủ 180.100 attendance rows sau flush và không còn queue/buffer/pending. Các profile local khác vẫn có kết quả không đồng nhất: 200 req/s × 300 giây có một repetition với 1.902 lỗi 503; 250 req/s có P95 repeatability fail; burst 300 req/s không đạt.

Vì soak mới chỉ có một repetition và chạy trên Docker Desktop với generator cùng host, kết luận phù hợp là **profile soak đã PASS một lượt; repeatability và nghiệm thu production chưa được xác nhận**. `readyForPhase1=false`; chưa có SLA/công suất production được chứng nhận. Cần lặp soak trên cấu hình tương đương, sau đó benchmark Linux-native độc lập và hoàn thành các thử nghiệm failover/thiết bị thật trước khi công bố năng lực chịu tải.
