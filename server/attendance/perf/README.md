# Cụm kiểm thử hiệu năng cục bộ (Local Performance Stack)

Stack này được cô lập hoàn toàn với `docker-compose.yml`: nó có dự án Compose riêng, các volume PostgreSQL/Redis riêng và image API riêng. PostgreSQL và Redis không mở cổng ra máy host; bộ cân bằng tải Nginx được gắn vào `127.0.0.1:3100`. Compose chạy 3 replica `backend-api` (`APP_ROLE=api`) và một `backend-worker` (`APP_ROLE=worker`); API không đăng ký interval nền và worker không mở HTTP listener.

#### Benchmark trên Linux native, load generator độc lập

`docker-compose.perf.linux.yml` dành cho máy Linux đích chạy Docker Engine trực tiếp (không Docker Desktop/WSL2). PostgreSQL, Redis, API, worker và Nginx chạy trên máy đích; cổng Nginx được bind tới `0.0.0.0:3100` mặc định để máy phát tải truy cập qua LAN/VPC. Kịch bản k6 nằm trong profile riêng `load`, không có `depends_on` tới các dịch vụ đích, nên chạy từ máy phát tải riêng mà không khởi động lại backend. Chỉ mở cổng benchmark trong firewall cho IP máy phát tải; không phơi trực tiếp PostgreSQL, Redis hoặc API.

Trên Linux đích, chuẩn bị `.env` với secrets test riêng, bảo đảm Docker Engine được cấp CPU/RAM cố định và khởi động stack. Có thể chỉnh các mức mặc định (API 4 CPU/4 GiB, PostgreSQL 4 CPU/4 GiB, Redis 2 CPU/1,5 GiB, worker 2 CPU/2 GiB) bằng các biến `PERF_*_CPUS` và `PERF_*_MEMORY`:

```bash
docker compose -f docker-compose.perf.linux.yml up --build -d \
  --scale backend-api=3 backend-api backend-worker load-balancer
mkdir -p .perf-data
docker compose -f docker-compose.perf.linux.yml run --rm prepare
docker compose -f docker-compose.perf.linux.yml ps
```

Fixture JWT được lưu dưới `.perf-data/load-data.json`. Chuyển file này qua kênh SSH an toàn tới cùng đường dẫn trong checkout của máy phát tải (file chứa access token tạm dùng cho benchmark). Trên máy phát tải cần Docker Engine và checkout cùng revision của repository; chạy k6 với URL LAN/VPC của Nginx. Đặt ngưỡng `PERF_P95_MS` phù hợp với mục tiêu của lượt đo:

```bash
mkdir -p .perf-data
scp user@linux-target:/path/to/gps-attendance/.perf-data/load-data.json .perf-data/
TARGET_BASE_URL=http://10.20.0.15:3100 \
PERF_DATA_DIR=./.perf-data \
LOAD_VUS=1000 \
PERF_P95_MS=250 \
docker compose -f docker-compose.perf.linux.yml --profile load run --rm load
```

`TARGET_BASE_URL` phải là URL có thể truy cập được từ container k6; đặt đúng địa chỉ LAN/VPC hoặc HTTPS ingress của môi trường thử nghiệm. Không chạy profile `load` trên máy đích khi muốn đo tách biệt. Sau bài đo, chạy `verify` trên Linux đích để xác nhận dữ liệu và kiểm tra `checkInDatabaseReads`, rồi xóa fixture (chứa access token tạm) trên cả hai máy:

```bash
# On Linux target:
docker compose -f docker-compose.perf.linux.yml run --rm verify
rm -f .perf-data/load-data.json
# On load-generator:
rm -f .perf-data/load-data.json
```

Để quan sát Event Loop đồng thời với tải, scrape metrics trực tiếp từ từng container API trên Linux đích (qua Nginx sẽ chọn upstream và không bảo đảm scrape đủ mọi replica). Các gauge p95/p99 được tính trên cửa sổ từ lần scrape trước đó; utilization là tỷ lệ bận của Event Loop trong cùng cửa sổ:

```bash
COMPOSE='docker compose -f docker-compose.perf.linux.yml'
while true; do
  for container in $($COMPOSE ps -q backend-api); do
    docker exec "$container" node -e \
      "fetch('http://127.0.0.1:3000/v0/health/metrics').then(r=>r.text()).then(t=>console.log(t.split('\n').filter(l=>l.startsWith('gps_attendance_event_loop_delay_p95_seconds')||l.startsWith('gps_attendance_event_loop_delay_p99_seconds')||l.startsWith('gps_attendance_event_loop_utilization')).join('\n')))"
  done
  sleep 5
done
```

Event Loop utilization cao cùng p95/p99 delay tăng là dấu hiệu cần profile CPU/JSON/JWT trên API; utilization thấp nhưng HTTP latency cao hơn nhiều so với `server_request_ms` thì cần phân tích mạng, Nginx hoặc client/load-generator. Lưu kết quả k6, scrape metrics, `docker stats` và `docker compose ps` cùng nhau. Build/test không thay thế lượt đo Linux native.

Các metrics gồm `attendance_attempt_queue_backlog`, `attendance_checkin_db_reads_total`, histogram thời gian flush PostgreSQL, HTTP latency theo route/status, outcome `VALID`/`REVIEW`/`REJECTED` và Event Loop. Mẫu scrape nằm ở `infra/monitoring/prometheus.yml`; Prometheus cần cùng Docker network với API hoặc thay target bằng địa chỉ có thể truy cập, còn dashboard có thể import từ `infra/monitoring/grafana-dashboard.json`. Khi scale API, scrape từng replica riêng để tránh chỉ đo một upstream.

Worker hỗ trợ `WORKER_SHARDS` (mặc định `1`): attempt cùng phiên được đưa vào cùng shard theo `sessionId % WORKER_SHARDS`, với lock độc lập `attendance:attempts:worker-lock:{shard}`. Để tăng số shard, đặt cùng giá trị cho mọi API/worker và dừng toàn bộ tiến trình API/worker trước khi triển khai cấu hình mới; worker đầu tiên sẽ atomically tạo lại shard indexes từ global queue. Cấu hình `docker-compose.ha.yml` minh họa Redis master/replica/Sentinel; khi backend cùng Docker network, cấu hình Sentinel bằng `REDIS_SENTINELS=redis-sentinel-1:26379,redis-sentinel-2:26379,redis-sentinel-3:26379` và `REDIS_MASTER_NAME=mymaster`. Compose HA là cấu hình tham khảo, cần kiểm thử failover và bảo mật mạng/secrets trước khi dùng staging hoặc production.

Chạy từ thư mục gốc của kho lưu trữ:

```powershell
docker compose -f docker-compose.perf.yml up --build -d --scale backend-api=3 backend-api backend-worker load-balancer
docker compose -f docker-compose.perf.yml run --rm prepare
docker compose -f docker-compose.perf.yml up -d --scale backend-api=3 backend-api backend-worker load-balancer
docker compose -f docker-compose.perf.yml run --rm --no-deps load
docker compose -f docker-compose.perf.yml run --rm --no-deps verify
docker compose -f docker-compose.perf.yml stats
```

Lệnh `prepare` tái sử dụng các tài khoản/người dùng có tiền tố `LOAD`, tạo fixture IntegrationClient cùng phiên học/roster trong Redis, lên lịch flush cho từng phiên, rồi lưu token kiểm thử vào Docker volume riêng. Phiên fixture có `externalId` để verify kiểm tra cả `finalizedAt` và webhook outbox. URL webhook fixture trỏ tới loopback port 9 để không phát request ra dịch vụ bên ngoài. Mặc định tạo một phiên; `LOAD_SESSIONS` cho phép chia sinh viên đều vào nhiều phiên (ví dụ 1.200 sinh viên, 20 phiên, 60 sinh viên/phiên). Số người dùng phải chia hết cho số phiên. Lệnh bỏ qua API tạo phiên/roster để phép đo tập trung vào hot path check-in; hãy kiểm thử riêng hai luồng chuẩn bị đó.

Các lượt thử điểm danh (attempt), kết quả xác thực integrity, sự kiện lịch sử (history) và nhật ký kiểm toán (audit) được lưu bất đồng bộ theo các lô idempotent bởi replica `backend-worker` riêng. Lệnh `verify` đợi tối đa 180 giây (có thể cấu hình qua `VERIFY_TIMEOUT_MS`) để queue được ghi hết; với `VERIFY_PHASE=after-flush`, script cũng chờ buffer rỗng và đủ attendance records trong PostgreSQL.

Dữ liệu phiên và mốc định vị GPS mới nhất của giảng viên được đọc từ Redis trên hot path. Khi tạo phiên, hệ thống nạp context, tọa độ geofence/Dual-Anchor, anchor âm ban đầu và trạng thái `RegisteredDevice`; một job pre-warm chạy lại tại `openAt - 5 phút` (hoặc ngay lập tức nếu phiên đã mở). Context/anchor dùng TTL dựa trên `closeAt + reviewWindow + 10 phút` và tối thiểu 1 giờ; trạng thái device trust dùng TTL 2 giờ, kèm marker roster để cache miss được coi là `UNVERIFIED` thay vì truy vấn PostgreSQL. Check-in chỉ đọc session/attendance record từ Redis và fail-closed nếu session context không có trong cache. Nginx perf dùng `worker_connections 4096`, upstream keepalive với tối đa 10.000 request mỗi kết nối và `proxy_buffering off` cho API JSON.

Bài kiểm thử mặc định khởi tạo chính xác 1.200 VUs, giữ mỗi VU ở rào chắn bắt đầu 2 giây, sau đó gửi một yêu cầu check-in cho mỗi VU để tạo burst đồng thời. Số lượng fixture và `LOAD_VUS` phải khớp nhau; với bài kiểm tra nhỏ hơn, đặt cả `LOAD_USERS` và `LOAD_VUS` cùng một giá trị. Khi fixture có nhiều hơn một phiên, k6 đồng thời chạy một trình duyệt giảng viên giả lập cho mỗi phiên; mỗi trình duyệt gọi endpoint trạng thái Redis sau mỗi 5 giây trong 60 giây. Endpoint chỉ đọc session context từ Redis cache và trạng thái từ Redis attendance buffer; cache miss trả HTTP 503 thay vì truy vấn PostgreSQL. Endpoint yêu cầu JWT cùng quyền sở hữu phiên. Các ngưỡng check-in là 0 yêu cầu HTTP thất bại, 100% kiểm tra thành công và p95 dưới 50 ms (`PERF_P95_MS` có thể cấu hình theo SLA đã thống nhất).

Với fixture một phiên, có thể bật thêm poller bằng `LECTURER_VUS` (mặc định 0); mỗi VU gọi live snapshot mỗi 5 giây trong 60 giây. Ví dụ sau kiểm tra 1.000 check-in cùng 10 poller và đặt ngưỡng latency trung gian 250 ms:

```powershell
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e LOAD_VUS=1000 `
  -e LECTURER_VUS=10 `
  -e P95_MS=250 `
  load
```

Kết quả k6 có metric riêng `lecturer_poll_duration_ms` để tách p95 polling khỏi p95 check-in. Live snapshot dùng version counter Redis và `ETag: "v{version}"`; khi `If-None-Match` khớp, API trả `304` trước khi đọc toàn bộ hash. `SessionDetailPage` gửi ETag ở các lần poll 5 giây tiếp theo và giữ nguyên roster khi nhận `304`.

Để nghiệm thu hot path zero-DB bằng 1.000 VU, chuẩn bị fixture đúng 1.000 sinh viên rồi chạy kịch bản riêng `burst.js`. Lệnh `verify` kiểm tra bộ đếm Redis toàn cục `attendance:check-in:database-reads`, bao gồm các nhánh fallback của lecturer anchor và `RegisteredDevice`; kết quả bắt buộc bằng 0:

```powershell
docker compose -f docker-compose.perf.yml run --rm `
  -e LOAD_USERS=1000 `
  -e LOAD_SESSIONS=1 `
  prepare
docker compose -f docker-compose.perf.yml up -d --scale backend-api=3 backend-api backend-worker load-balancer
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e API_URL=http://load-balancer `
  -e LOAD_VUS=1000 `
  --entrypoint k6 load run /scripts/burst.js
docker compose -f docker-compose.perf.yml run --rm --no-deps verify
```

`prepare-load.ts` đặt lại bộ đếm trước burst, nạp trước session context/lecturer anchor, roster buffer/version, trust status cho thiết bị kiểm thử và marker cho toàn bộ sinh viên. `verify-load.ts` thất bại nếu quan sát bất kỳ lượt đọc fallback PostgreSQL nào phát sinh từ check-in. Để có báo cáo kết quả benchmark thực tế, lưu output p50/p95 của k6 cùng kết quả `checkInDatabaseReads`; build và unit test không thay thế lượt chạy benchmark này.

Redis trong perf stack và Compose local bật AOF `appendfsync everysec`, RDB snapshot `save 300 100` và `maxmemory-policy noeviction`. Khi `attendance:attempts:queue` vượt `ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD` (mặc định 2.000; có thể đặt trong `.env`), `/v0/health` phân biệt trạng thái `overloaded` và trả HTTP 503; health vẫn dùng `degraded` cho cảnh báo thông thường như latency/heap cao. Route check-in độc lập trả `ATTENDANCE_SYSTEM_OVERLOADED` cùng `Retry-After: 5`; trạng thái queue được cache trong 500 ms. Lỗi truy vấn Redis được biểu thị là health error.

Kết quả burst cục bộ ngày 2026-12-02: 1.000 VU, 3 replica API (2 CPU / 1 GB mỗi replica), PostgreSQL (1,5 CPU / 1.536 MB) và Redis (1 CPU / 512 MB). Cả 1.000 check-in được chấp nhận, không có lỗi HTTP; `verify` ghi nhận `checkInDatabaseReads=0`, `bufferPresent=1000`, `persistedAttempts=1000` và chưa có attendance record trong PostgreSQL ở giai đoạn `before-flush`. `server_request_ms` đạt p50 **29,87 ms**, p95 **117,18 ms**, dưới mục tiêu nội bộ 250 ms. Thời gian HTTP phía k6 đạt p50 **811,99 ms**, p95 **1,64 s** nên ngưỡng HTTP 250 ms vẫn bị vượt; số này bao gồm chờ/điều phối dưới burst và không đồng nghĩa với thời gian xử lý nội bộ của API. Khi giới hạn API xuống 1 CPU/replica, `server_request_ms` p95 tăng lên **313,31 ms**, cho thấy kết quả phụ thuộc đáng kể vào phân bổ CPU.

#### Đối chứng Fastify + Redis Pipeline (2026-12-02)

Lượt đo dùng 1.000 VU, 3 replica API (2 CPU / 1 GB mỗi replica), PostgreSQL (1,5 CPU / 1.536 MB), Redis (1 CPU / 512 MB), review window 10 giây. Fixture cuối có thời lượng phiên 3 phút để còn đủ cửa sổ xác minh trước và sau flush; tải check-in vẫn giữ nguyên 1.000 VU.

| Chỉ số | Express baseline | Fastify + Pipeline | Thay đổi |
|---|---:|---:|---:|
| `server_request_ms` p50 | 29,87 ms | 31,27 ms | +4,7% |
| `server_request_ms` p95 | 117,18 ms | 98,21 ms | -16,2% |
| HTTP phía k6 p95 | 1,64 s | 1,97 s | +20,1% |
| Check-in HTTP lỗi | 0% | 0% (0/1.000) | Không đổi |

`server_request_ms` p95 giảm so với Express nhưng vẫn cao hơn mục tiêu 60–75 ms; ngưỡng k6 `p(95)<50` cũng không đạt vì `http_req_duration` p95 là 1,97 giây. Toàn bộ 1.000 check-in và các kiểm tra chức năng đều thành công. CPU cao nhất được lấy mẫu bằng `docker stats` trong lượt burst: backend-1 **14,39%** / **278,8 MiB**, backend-2 **13,75%** / **218,2 MiB**, backend-3 **129,51%** / **265 MiB**. Phần trăm CPU của Docker tính theo một lõi; mức cao nhất tương đương khoảng 1,30 lõi, tức 65% giới hạn 2 CPU. Không có số đo CPU Express tương đương được lưu nên chưa thể kết luận tỷ lệ giảm CPU.

| Pha xác minh | Buffer Redis | PostgreSQL | Attempt đã lưu | Pending / queued | Finalized / webhook | DB reads từ check-in | Bản ghi trùng |
|---|---:|---:|---:|---:|---:|---:|---:|
| `before-flush` | 1.000 present | 0 | 1.000 | 0 / 0 | 0 / 0 | 0 | 0 |
| `after-flush` | 0 | 1.000 present | 1.000 | 0 / 0 | 1 / 1 (1.000 dòng webhook) | 0 | 0 |

`verify-load.ts` xác nhận integrity và Zero-DB ở cả hai pha; k6 không có lỗi HTTP nhưng không đạt ngưỡng latency.

#### Phase 1: API/Worker split, warm-up và burst 1.000 VU (2026-12-03)

Stack dùng 3 replica API (`APP_ROLE=api`, 2 CPU / 1 GB mỗi replica), một worker (`APP_ROLE=worker`, 2 CPU / 1 GB), PostgreSQL (1,5 CPU / 1.536 MB), Redis (1 CPU / 512 MB) và review window 10 giây. Cùng stack được dùng để gửi 100 request warm-up (fixture 100 users), sau đó nạp lại fixture 1.000 users mà không restart API, rồi chạy `burst.js` 1.000 VU.

| Chỉ số | Warm-up (100 request) | Burst (1.000 VU) |
|---|---:|---:|
| `server_request_ms` p50 | 33,43 ms | 126,62 ms |
| `server_request_ms` p95 | 43,23 ms | 401,92 ms |
| `server_handler_ms` p95 | 39 ms | 359,3 ms |
| HTTP phía k6 p50 | 112,53 ms | 2,26 s |
| HTTP phía k6 p95 | 168,32 ms | 4,60 s |
| HTTP errors | 0% (0/100) | 0% (0/1.000) |
| Functional checks | 300/300 | 3.000/3.000 |

Warm-up chạy thành công, nhưng kết quả burst **không ổn định/không đạt SLA**: `server_request_ms` p95 401,92 ms (mục tiêu `<60 ms`) và HTTP p95 4,60 giây; k6 thoát mã 99 vì ngưỡng `http_req_duration p95 < 50 ms` bị vượt. So với lượt Phase 1 trước đó (p95 nội bộ 134,38 ms, HTTP p95 2,46 giây), lần warm-up này xấu hơn rõ rệt. Không được dùng kết quả warm-up 100 request để đại diện cho tải 1.000 VU.

Lấy mẫu `docker stats` trong lượt burst (CPU% tính theo một lõi): API-1 đạt đỉnh **168,07% / 236,8 MiB**, API-2 **113,19% / 236,7 MiB**, API-3 **120,18% / 216,1 MiB**; worker **101,19% / 267,4 MiB**. Không có số đo Express CPU cùng điều kiện để tính phần trăm giảm.

| Pha xác minh | Buffer Redis | PostgreSQL | Attempt đã lưu | Pending / queued | Finalized / webhook | DB reads từ check-in | Bản ghi trùng |
|---|---:|---:|---:|---:|---:|---:|---:|
| `before-flush` | 1.000 present | 0 | 1.000 | 0 / 0 | 0 / 0 | 0 | 0 |
| `after-flush` | 0 | 1.000 present | 1.000 | 0 / 0 | 1 / 1 (1.000 dòng webhook) | 0 | 0 |

Integrity và Zero-DB đạt đủ hai pha. Cần tiếp tục tối ưu hot path/worker và chạy lại đối chứng với baseline CPU được đo cùng máy, cùng resource limits trước khi nghiệm thu mục tiêu latency hoặc mức giảm CPU.

### Kịch bản mixed outcome, retry và lecturer review

Script `check-in-mixed.js` yêu cầu đúng một session và mô phỏng 75% vị trí hợp lệ, 15% vùng biên, 5% ngoài geofence và 5% mock GPS. Hai nhóm cuối gửi tổng cộng bốn check-in mỗi người; một poller organizer xác thực vị trí và duyệt một phần attempt `REVIEW`. `LOAD_VUS` phải bằng `LOAD_USERS`; `LOAD_SCENARIO=mixed` chọn bán kính 25m và mốc giảng viên 25m cho fixture.

```powershell
docker compose -f docker-compose.perf.yml run --rm `
  -e LOAD_USERS=1000 `
  -e LOAD_SESSIONS=1 `
  -e LOAD_SCENARIO=mixed `
  -e LOAD_SESSION_MINUTES=2 `
  -e LOAD_REVIEW_WINDOW_SECONDS=15 `
  -e LOAD_SESSION_RADIUS=25 `
  -e LOAD_LECTURER_VALIDATION_RADIUS=25 `
  prepare
docker compose -f docker-compose.perf.yml up -d --scale backend-api=3 backend-api backend-worker load-balancer
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e API_URL=http://load-balancer `
  -e LOAD_VUS=1000 `
  --entrypoint k6 load run /scripts/check-in-mixed.js
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e VERIFY_SCENARIO=mixed `
  -e VERIFY_PHASE=before-flush `
  verify
# Wait until closeAt + review window, then verify the completed flush:
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e VERIFY_SCENARIO=mixed `
  -e VERIFY_PHASE=after-flush `
  verify
```

Fixture radii place the boundary cohort 20 m from the session/verified lecturer anchor; the out-of-range cohort is 50 m away. k6 checks the `REVIEW` reasons (`UNCERTAIN_BOUNDARY` and `NEAR_LECTURER`), the out-of-range/mock rejection reasons, and `TOO_MANY_ATTEMPTS` on each fourth retry. `VERIFY_SCENARIO=mixed` checks attempt, history, audit, integrity, Redis buffer and PostgreSQL record counts. Expected after-flush counts for 1,000 users are `APPROVED=800`, `REVIEW=100`, `REJECTED=400`, `postgres=1000` (`800 present`, `200 absent`), `buffer=0`, pending/queued attempts 0 and no duplicates.

The current data model stores `REVIEW` on `AttendanceAttempt`, not `AttendanceRecord`. Reviews use `POST /v0/attendance-sessions/:id/attempts/:attemptId/review` and a Prisma transaction; this test does not exercise `RESOLVE_REVIEW_SCRIPT`. A local Windows/Docker run produced 1,300/1,300 check-in requests, 50/50 approvals and 1,351/1,351 checks with 0% HTTP errors; check-in p95 was 2.09 s and review p95 35.4 ms. This script reports latency but does not gate it, and the measured check-in p95 remains above the 250 ms intermediate and 50 ms final targets. If the default Compose DNS name or host port is unavailable, set `API_URL` to the reachable load-balancer address in the isolated perf network.

### Chọn các bài kiểm thử k6

| Tệp | Mục tiêu |
|---|---|
| `burst.js` / `check-in.js` | Gửi một check-in đồng thời trên mỗi VU |
| `rate.js` | Duy trì arrival rate cố định; cần đủ user duy nhất cho toàn bộ iteration |
| `check-in-race.js` | Kiểm tra hai user dùng chung device và hai request cùng user |
| `read.js` | Đo API đọc session bằng token organizer |
| `roster.js` | Đo live snapshot và xác nhận đủ số dòng roster trong Redis |
| `check-in-mixed.js` | Dual-Anchor, VALID/REVIEW/REJECTED, retry storm và duyệt REVIEW |

Ví dụ chạy các bài đọc/rate; `--entrypoint k6` chọn tệp mà không cần đổi compose:

```powershell
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e LOAD_VUS=1000 -e RATE_PER_SEC=100 -e RATE_DURATION_SECONDS=10 `
  --entrypoint k6 load run /scripts/rate.js
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e READ_VUS=100 -e LOAD_DURATION=30s `
  --entrypoint k6 load run /scripts/read.js
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e ROSTER_VUS=5 -e LOAD_DURATION=30s `
  --entrypoint k6 load run /scripts/roster.js
```

Sau khi flush, `verify-load.ts` xác nhận mỗi phiên tích hợp có đúng một outbox delivery và webhook payload chứa toàn bộ roster. Việc webhook thực sự tới đích và HMAC được kiểm chứng bằng unit test của `WebhookOutboxWorker`; fixture perf không gửi request ra ngoài máy.

Để chạy kịch bản đa phiên 20 lớp × 60 sinh viên, đồng thời mô phỏng 20 trình duyệt giảng viên:

```powershell
docker compose -f docker-compose.perf.yml run --rm `
  -e LOAD_USERS=1200 `
  -e LOAD_SESSIONS=20 `
  -e LOAD_SESSION_MINUTES=2 `
  -e LOAD_REVIEW_WINDOW_SECONDS=10 `
  prepare
docker compose -f docker-compose.perf.yml up -d --scale backend-api=3 backend-api backend-worker load-balancer
docker compose -f docker-compose.perf.yml run --rm --no-deps -e LOAD_VUS=1200 load
docker compose -f docker-compose.perf.yml run --rm --no-deps verify
docker compose -f docker-compose.perf.yml run --rm `
  -e VERIFY_PHASE=after-flush `
  --no-deps verify
```

Bảng tóm tắt của k6 cũng báo cáo các xu hướng thời gian phía API gồm `server_pre_handler_ms`, `server_handler_ms` và `server_request_ms`, cùng các xu hướng phía client gồm `client_blocked_ms`, `client_connecting_ms`, `client_sending_ms`, `client_waiting_ms` và `client_receiving_ms`, cũng như phía Nginx gồm `proxy_first_byte_ms`, `upstream_connect_ms` và `upstream_header_ms`. Các chỉ số này tách biệt thời gian trong guards/framework, thời gian thực thi handler, mạng client, chuyển tiếp proxy và thời gian chờ API. Các header đo thời gian của API chỉ được phát ra khi cả `NODE_ENV=test` và `LOAD_TEST_MODE=true`.

Phiên học mặc định đóng sau 10 phút. Chính sách thật giữ cửa sổ review **24 giờ sau closeAt** trước khi flush. Chỉ trong perf fixture mới có thể rút ngắn bằng `LOAD_REVIEW_WINDOW_SECONDS`; ví dụ chạy end-to-end với phiên một phút và review window 10 giây:

```powershell
docker compose -f docker-compose.perf.yml run --rm `
  -e LOAD_SESSION_MINUTES=1 `
  -e LOAD_REVIEW_WINDOW_SECONDS=10 `
  prepare
docker compose -f docker-compose.perf.yml up -d --scale backend-api=3 backend-api backend-worker load-balancer
docker compose -f docker-compose.perf.yml run --rm --no-deps load
docker compose -f docker-compose.perf.yml run --rm --no-deps verify
docker compose -f docker-compose.perf.yml run --rm `
  -e VERIFY_PHASE=after-flush `
  --no-deps verify
```

Bước xác minh `before-flush` của kịch bản chuẩn yêu cầu tất cả sinh viên phải có bản ghi `present` trong Redis và chưa có bản ghi nào trong PostgreSQL. Riêng kịch bản mixed, duyệt `REVIEW` ghi attendance record ngay trong transaction; với 1.000 sinh viên và 50 lượt duyệt, kết quả trước flush dự kiến là `buffer=1000` (`750 present`, `250 absent`) và `postgres=50` (`50 present`). Sau flush, `after-flush` yêu cầu đủ 1.000 record trong PostgreSQL (`800 present`, `200 absent`), buffer rỗng và không có attendance record trùng `userId`. Mỗi lần chạy kiểm thử cần một lần gọi `prepare` mới. Override review window chỉ thay đổi thời điểm job của perf fixture; không thay đổi cửa sổ review 24 giờ của luồng tạo phiên thông thường.

Để kiểm tra trường hợp hai người dùng đồng thời dùng chung một thiết bị và hai yêu cầu đồng thời từ một người dùng, hãy chuẩn bị một fixture riêng với ít nhất ba người dùng, sau đó chạy:

```powershell
docker compose -f docker-compose.perf.yml run --rm -e LOAD_USERS=3 prepare
docker compose -f docker-compose.perf.yml up -d --scale backend-api=3 backend-api backend-worker load-balancer
docker compose -f docker-compose.perf.yml run --rm --no-deps --entrypoint k6 load run /scripts/check-in-race.js
```

Tài nguyên mặc định là 2 CPU / 2 GB cho mỗi container API, 2 CPU / 2 GB cho PostgreSQL, và 1 CPU / 512 MB cho Redis. Có thể ghi đè bằng các biến môi trường: `PERF_API_CPUS`, `PERF_API_MEMORY`, `PERF_DB_CPUS`, `PERF_DB_MEMORY`, `PERF_REDIS_CPUS` và `PERF_REDIS_MEMORY`. Mỗi instance API mặc định có một pool kết nối PostgreSQL tối đa 15 kết nối; có thể ghi đè bằng `PERF_DB_POOL_MAX` nhưng cần đảm bảo tổng số kết nối trên tất cả replica API và các client khác không vượt quá giới hạn kết nối cấu hình của PostgreSQL.

Runtime Node.js nhận `UV_THREADPOOL_SIZE=64` theo mặc định trong perf compose để kiểm thử cấu hình được yêu cầu; biến này có thể ghi đè. Đây chưa phải bằng chứng rằng libuv thread pool là nút thắt hoặc giá trị 64 cải thiện p95; hãy so sánh cùng tải và cùng tài nguyên trước khi chọn cấu hình production.

API kiểm thử hiệu năng sử dụng `LOG_LEVEL=error` để các log info theo từng request không gây nghẽn I/O console trên hot path được đo lường; các lỗi vẫn được ghi nhận đầy đủ. Cần duy trì đủ dung lượng máy host cho k6 và Docker Desktop. Số lượng fixture kiểm thử có thể thay đổi bằng `LOAD_USERS`; thời lượng phiên học thay đổi bằng `LOAD_SESSION_MINUTES`.

Trên production, check-in được giới hạn ở 5 request/phút cho mỗi tài khoản và 5 request/phút cho mỗi cặp tài khoản/thiết bị; endpoint check-in không áp IP throttle để tránh chặn sinh viên dùng chung Wi-Fi. Các endpoint đăng nhập chưa xác thực vẫn giữ giới hạn theo IP/thiết bị.

API hiệu năng cô lập này kích hoạt tính năng bỏ qua giới hạn tần suất (rate-limit bypass) chỉ dành cho kiểm thử và sử dụng một token attestation kiểm thử cố định. API chỉ chấp nhận token đó khi `NODE_ENV=test`, `LOAD_TEST_MODE=true` và tên cơ sở dữ liệu chính xác là `gps_attendance_loadtest`; tuyệt đối không bật các cài đặt này trên môi trường sản xuất (production).

#### Kết quả đo RPS check-in trên máy local (2026-12-04)

Đã chạy `rate.js` theo mô hình constant-arrival-rate trên Docker Desktop, build lại API image từ source hiện tại trước khi đo. Host Docker báo 12 CPU và 7,6 GiB RAM. Mỗi lượt dùng 3 API replica (mỗi replica giới hạn 1,5 CPU / 1 GiB), một worker (1,5 CPU / 1 GiB), PostgreSQL (1,5 CPU / 1 GiB), Redis (0,5 CPU / 512 MiB); k6 chạy trên cùng Docker Desktop host. Mỗi lượt dùng fixture/session mới và một tài khoản riêng cho mỗi check-in.

| Tải mục tiêu | Thời gian | Kết quả thực tế | HTTP p95 | HTTP lỗi / dropped iterations | Backlog quan sát | Kết luận |
|---:|---:|---:|---:|---:|---:|---|
| 150 req/s | 30 giây | 4.503 check-in, 150,02 req/s | 11,28 ms | 0 / 0 | Tối đa 50 | Đạt |
| 175 req/s | 60 giây | 10.501 check-in, 175,02 req/s | 24,85 ms | 0 / 0 | Tối đa 130, sau đó về 0 | Đạt bài 60 giây |
| 200 req/s | 30 giây, lần 1 | 6.001 iteration, 200,0 req/s | 206,99 ms | 38 lỗi (0,63%) / 0 | Tối đa 1.602 ở các mẫu | Không đạt lỗi bằng 0 |
| 200 req/s | 60 giây | 12.001 check-in, 199,67 req/s | 177,46 ms | 0 / 0 | Tối đa 1.347 ở các mẫu, sau đó giảm | Đạt lượt đo này, nhưng p95 gần ngưỡng 250 ms |
| 250 req/s | 30 giây | 7.008 iteration, 233,50 req/s | 1,67 giây | 15,75% / 492 | Có mẫu vượt ngưỡng backpressure: 2.199 | Quá tải; không đạt |

Một lần lặp 200 req/s trong 30 giây khác đạt 0 lỗi với p95 13,43 ms, nên kết quả ở mức này còn biến thiên đáng kể. Mẫu đo này chứng minh **175 check-in/giây trong 60 giây** trên cấu hình local nêu trên; 200 req/s đã đạt một lượt 60 giây nhưng chưa đủ lặp lại để gọi là giới hạn vận hành an toàn. Mức 250 req/s không đạt. Để lập kế hoạch pilot, nên giữ mục tiêu không quá **150 req/s** cho tới khi lặp bài 200 req/s nhiều lần trong 5–10 phút trên Linux native với máy phát tải riêng.

Sau lượt 200 req/s trong 60 giây: 12.001 attempt đã ghi nhận cho 12.001 user khác nhau; có 24.002 history events, 24.002 audit logs và 12.001 device-integrity checks. Redis attempt queue về 0, bộ đếm check-in DB fallback bằng 0; roster có 12.100 người, trong đó 99 người không gửi request nên vẫn chưa điểm danh. Các số này xác nhận tính toàn vẹn cho lượt thử, không phải benchmark attestation phần cứng thật hoặc mạng di động.

Ngưỡng của `rate.js` hiện yêu cầu ít nhất số iteration đã lên lịch và `dropped_iterations=0`, vì k6 có thể hoàn tất thêm một iteration tại biên thời gian. Chạy trên máy phát tải cùng host với Docker Desktop có thể làm thay đổi latency; các số này không phải SLA hoặc công suất production.

Dừng stack mà không xóa dữ liệu kiểm thử:

```powershell
docker compose -f docker-compose.perf.yml down
```

Các token được tạo chỉ tồn tại trong Docker volume `perf_data`. Hãy xem volume đó như các thông tin xác thực kiểm thử và không bao giờ sử dụng stack này chống lại một API công khai.
