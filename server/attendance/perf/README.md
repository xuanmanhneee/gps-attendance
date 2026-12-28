# Cụm kiểm thử hiệu năng cục bộ (Local Performance Stack)

Stack này được cô lập hoàn toàn với `docker-compose.yml`: nó có dự án Compose riêng, các volume PostgreSQL/Redis riêng và image API riêng. PostgreSQL và Redis không mở cổng ra máy host; bộ cân bằng tải Nginx được gắn vào `127.0.0.1:3100`. Cấu hình baseline khởi chạy 3 replica `backend-api` (`APP_ROLE=api`) và 1 `backend-worker` (`APP_ROLE=worker`) qua `scripts/run-perf-baseline.mjs`; khi chạy Compose thủ công, số replica mặc định là 1 và cần truyền `--scale`. API không đăng ký interval nền. Worker chỉ mở endpoint metrics nội bộ tại cổng 3001 (`/metrics`), không mở các route API nghiệp vụ.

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

Các metrics gồm `attendance_attempt_queue_backlog`, `attendance_checkin_db_reads_total`, histogram thời gian flush PostgreSQL, HTTP latency theo route/status, outcome `VALID`/`REVIEW`/`REJECTED` và Event Loop. Mẫu scrape nằm ở `infra/monitoring/prometheus.yml`; Prometheus cần cùng Docker network với API và worker hoặc thay target bằng địa chỉ có thể truy cập, còn dashboard có thể import từ `infra/monitoring/grafana-dashboard.json`. Khi scale API, scrape từng replica riêng để tránh chỉ đo một upstream. Histogram `attendance_batch_flush_duration_seconds` được ghi trong worker nên cần scrape job `gps-attendance-worker`; nếu worker chưa xử lý attempt nào thì panel p95 chưa có observation.

Perf stack scrape mỗi replica API riêng theo DNS mỗi 2 giây để bắt cả burst ngắn. Các panel outcome và p95 handler hiển thị histogram/counter tích lũy từ lúc API khởi động; dùng cửa sổ thời gian Grafana để xem đoạn benchmark gần đây. p95 này là thời gian xử lý phía API, không phải end-to-end latency phía k6.

Để xem biểu đồ trực tiếp trong lúc chạy benchmark Docker Desktop, khởi động Prometheus và Grafana cùng cụm:

```bash
docker compose -f docker-compose.perf.yml up -d prometheus grafana
```

Sau đó mở `http://127.0.0.1:3301`; tài khoản mặc định là `admin` / `admin`. Dashboard `GPS Attendance Operations` được tự nạp qua provisioning. Prometheus có UI tại `http://127.0.0.1:9090`.

#### Quy trình baseline có thể tái lập

Từ thư mục gốc repository, chạy:

```powershell
pnpm perf:baseline
```

Runner build API và k6 network-emulation image từ checkout hiện tại, dừng cụm
perf hiện tại bằng `docker compose down --remove-orphans` (không xóa volume),
rồi khởi động lại với 3 API và 1 worker. Trước khi phát tải, runner xác nhận
trạng thái container, healthcheck của worker/API/database/Redis/load balancer,
endpoint Prometheus/Grafana và các target scrape. Dùng
`node scripts/run-perf-baseline.mjs --dry-run` để xem kế hoạch mà không khởi
động container. `--compose=linux` chọn
`docker-compose.perf.linux.yml`; runner Linux vẫn chạy k6 trong Docker trên cùng
host, vì vậy bài nghiệm thu Linux với máy phát tải vật lý riêng vẫn cần chạy
theo hướng dẫn Linux-native bên trên.

Mỗi lượt tạo session/fixture mới và giữ nguyên Backpressure, rate limit cùng
integrity checks. Kịch bản mặc định:

| Giai đoạn               |       Tải | Thời gian | Số lượt |
| ----------------------- | --------: | --------: | ------: |
| Warm-up                 |  40 req/s |   20 giây |       1 |
| Internal, không shaping | 150 req/s |   60 giây |       3 |
| Network emulation       | 150 req/s |   60 giây |       3 |
| Soak, không shaping     | 150 req/s |  300 giây |       3 |

Mỗi lượt benchmark dùng fixture user đủ dư để tránh thiếu user ở iteration
cuối. `verify-load.ts` nhận số phản hồi nghiệp vụ thành công và số check-in được k6 chấp nhận,
đối chiếu với attempt/history/audit/integrity, roster attendance, duplicate,
queue và dữ liệu sau flush. Runner chuyển lịch job flush về chạy ngay sau
`before-flush` verification; tiện ích này chỉ cho phép `NODE_ENV=test`,
`LOAD_TEST_MODE=true` và đúng database `gps_attendance_loadtest`.

PostgreSQL perf bật `pg_stat_statements` qua `shared_preload_libraries`; SQL
init tạo extension cho volume mới và runner tạo extension idempotent để hỗ trợ
volume đã tồn tại. Thống kê được reset ở đầu mỗi lượt rồi lưu top query khi
lượt kết thúc. Image k6 được cố định ở phiên bản `2.3.0`. Manifest ghi image
ID/digest và giới hạn tài nguyên thực tế của từng container.

Sau khi đối soát và flush từng lượt, runner chờ 20 giây mặc định để giảm tái
sử dụng socket ngay sát ranh giới giữa các lượt. Có thể đặt
`BASELINE_COOLDOWN_SECONDS` trong khoảng 15–30 giây. `rate.js` bật tái sử dụng
kết nối HTTP; báo cáo tách lỗi HTTP ứng dụng/Backpressure `503` khỏi lỗi hạ
tầng như `502`, EOF, connection reset, DNS lookup và timeout. Nếu có lỗi hạ
tầng, run được đánh dấu `INVALID_INFRA_INTERRUPTED` và không tiếp tục profile
tiếp theo.

Để runner không treo vô hạn khi Docker Desktop giữ lại tiến trình k6, mỗi lệnh
k6 có giới hạn thời gian bằng thời lượng profile cộng 120 giây (tối thiểu 180
giây). Khi hết hạn, runner cố gắng dừng riêng container one-off của profile
đó, ghi run là lỗi hạ tầng và vẫn giữ nguyên toàn bộ kết quả một phần. Lấy mẫu
Docker stats và thu Compose logs cũng có timeout để lỗi daemon không chặn việc
chốt trạng thái run.
Lỗi thoáng qua khi lấy `docker stats` (EOF, 502, reset kết nối hoặc timeout)
được retry tối đa 5 lần với backoff; nếu vẫn thất bại, lượt chạy vẫn bị đánh
dấu lỗi hạ tầng.

Fixture mở phiên đủ lâu cho thời lượng profile cộng 15 phút dự phòng để tránh
phiên hết hạn nếu Docker Desktop khởi chạy load container chậm. Mỗi request k6
có timeout 10 giây; timeout vẫn được tính là lỗi và làm lượt chạy không đạt,
không bị bỏ qua hoặc quy thành phản hồi thành công.

`prepare-load.ts` ghi metadata nhỏ riêng vào `load-meta.json`; `rate.js` chỉ
parse metadata đó trong từng VU và parse danh sách user lớn đúng một lần trong
`SharedArray`. Nhờ vậy soak fixture hàng chục nghìn user không bị giải mã lặp
lại cho từng VU, nhưng mỗi iteration vẫn sử dụng user/token duy nhất.

Prometheus dùng DNS service discovery để scrape từng IP replica của
`backend-api` và `backend-worker` mỗi 2 giây. Sau warm-up, runner xác nhận
`attendance_attempt_queue_backlog`, `attendance_http_request_duration_seconds`,
`attendance_batch_flush_duration_seconds`, Event Loop delay và utilization có
series từ đủ replica tương ứng; metrics pool PostgreSQL cũng được xác nhận từ
từng replica. Pool metrics gồm tổng/idle connection, client đang chờ và
histogram thời gian chờ cấp connection; thiếu target/series sẽ dừng baseline
thay vì ghi báo cáo đạt giả. Mỗi lượt baseline render cấu hình Prometheus riêng
vào `.perf-results/<run-id>/prometheus.yml`, gắn nhãn `run_id` lên scrape của
từng API/worker replica và lọc các truy vấn lưu kết quả theo nhãn đó. Cấu hình
được giữ trong bundle nghiệm thu tại `runs/<run-id>/config/prometheus.yml`.
Trong mỗi ca, runner cũng ghi `redis-activity-timeseries.jsonl` theo chu kỳ
5 giây: bộ nhớ hiện tại/đỉnh, queue/pending attempts và số record trong các
attendance buffer đang mở; bản tổng hợp được lưu ở `runs/<run-id>/redis/`.

Để lặp riêng bài chẩn đoán write path `200 req/s × 300 giây × 3 lượt` mà
không chạy các profile network/soak khác:

```powershell
$env:BASELINE_INTERNAL_RATE = '200'
$env:BASELINE_INTERNAL_SECONDS = '300'
$env:BASELINE_REPETITIONS = '3'
pnpm perf:internal
```

Chỉ chạy khi PostgreSQL, Redis, API và worker của performance stack khỏe mạnh;
không dùng volume dữ liệu cần bảo toàn để khắc phục lỗi AOF. Lỗi 503/backpressure
là FAIL của profile, không phải lý do loại lượt chạy.

#### Giai đoạn 2: Mixed Read + Write, ngưỡng P95 +25%

Chạy control check-in trước, sau đó chạy cùng profile với các luồng đọc đồng
thời. Cả hai lượt đều dùng 150 req/s, 60 giây và tối thiểu 3 repetitions; mỗi
lượt tự tạo fixture/session riêng và được đối soát trước/sau flush:

```powershell
$env:BASELINE_INTERNAL_RATE = '150'
$env:BASELINE_INTERNAL_SECONDS = '60'
$env:BASELINE_REPETITIONS = '3'
$env:PERF_P95_MS = '250'
Remove-Item Env:BASELINE_K6_SCRIPT -ErrorAction SilentlyContinue
pnpm perf:internal
```

Lấy median P95 check-in của ba lượt `internal` trong
`.perf-results/<control-run-id>/baseline-result.json`; đặt ngưỡng lượt mixed
bằng median đó nhân 1,25 (đơn vị ms, có thể là số thập phân), rồi chạy:

```powershell
$env:BASELINE_K6_SCRIPT = 'mixed-read-write.js'
$env:PERF_P95_MS = '<control median P95 x 1.25>'
pnpm perf:internal
```

Script composite giữ check-in ở 150 req/s và đồng thời chạy organizer live
polling, roster/session detail, năm participant read APIs và hai admin read
APIs. `prepare-load.ts` cấp tài khoản admin chỉ trong fixture perf. Báo cáo k6
ghi P50/P95/P99 theo tag endpoint; read HTTP errors, check failures,
check-in 5xx/503, dropped iterations hoặc sai lệch reconciliation làm lượt
FAIL. Warm-up vẫn ghi P95 nhưng không áp dụng gate hiệu năng đo mixed vào
đoạn warm-up 40 req/s. So sánh P95 mixed với ngưỡng chính xác
`control median × 1.25`; ngưỡng
repeatability 20% vẫn được đánh giá riêng giữa các repetitions. Các VU và chu
kỳ đọc có thể điều chỉnh qua `MIXED_ORGANIZER_POLL_VUS`,
`MIXED_ROSTER_DETAIL_VUS`, `MIXED_READ_API_VUS`, `MIXED_ADMIN_READ_VUS` và
các biến `MIXED_*_INTERVAL_SECONDS`; giữ nguyên defaults để so sánh control
và mixed nhất quán.

Để khoanh vùng nhanh nhóm đọc đang tranh connection, chạy từng group với
check-in giữ ở 150 req/s; các run chẩn đoán một lượt cho phép
`BASELINE_REPETITIONS=1`:

```powershell
$env:BASELINE_K6_SCRIPT = 'mixed-read-write.js'
$env:BASELINE_INTERNAL_RATE = '150'
$env:BASELINE_INTERNAL_SECONDS = '60'
$env:BASELINE_REPETITIONS = '1'
$env:PERF_P95_MS = '15.60593575'
$env:MIXED_READ_GROUP = 'polling' # polling, participant, admin
pnpm perf:internal
```

Lặp lại với `MIXED_READ_GROUP='participant'` và `'admin'`. Mỗi run giữ P50/P95/P99
riêng theo endpoint, kèm pool wait, backlog, flush và telemetry để phân biệt
nhóm gây contention; các run chẩn đoán không thay thế bộ nghiệm thu 3 lượt.

#### Ma trận pool PostgreSQL Giai đoạn 1

Runtime dùng Prisma 7 với `@prisma/adapter-pg`; do adapter nhận trực tiếp
`max`, tham số URL Prisma `connection_limit` không giới hạn pool runtime.
`DB_POOL_MAX` được áp dụng riêng cho từng Prisma client. Hiện API và Worker có
hai Prisma client/pool độc lập (`common` và `prisma`) nên ngân sách kết nối
phải nhân đôi:

```text
2 * ((3 * PERF_DB_POOL_API_MAX) + (1 * PERF_DB_POOL_WORKER_MAX))
+ PERF_DB_POOL_TOOL_MAX + admin reserve < PostgreSQL max_connections
```

Chạy ma trận tuần tự ba cấu hình Small/Medium/Large, mỗi cấu hình warm-up và
3 lượt internal 150 req/s × 60 giây, fixture/session riêng, flush và cooldown
15 giây:

```powershell
pnpm perf:postgres-pool
```

Runner giữ 3 API / 1 Worker, dùng pool max API/Worker lần lượt 2/3, 4/6, 8/12
trên mỗi Prisma client, giới hạn verifier/fixture tool ở 1, kiểm tra pool budget
với `max_connections=100` và reserve 15. Cấu hình mặc định đã chốt theo tier
Small: API 2, Worker 3, tổng ngân sách gồm tool và reserve là 34/100. Medium
(API 4, Worker 6; 52/100) là mức rollback an toàn. Cấu hình baseline cũ 15/15
cần 136/100 kết nối và không được dùng làm rollback. Mỗi run sẽ lưu k6 summaries, Prometheus
pool-wait/flush metrics, `pg_stat_activity` time series, `pg_stat_statements`,
Docker CPU/RAM và post-flush verifier trong `runs/<run-id>/`. Lượt đạt yêu cầu
chọn mức nhỏ nhất không có lỗi/duplicates/backlog/lock wait/`too many clients`,
không vượt CPU PostgreSQL baseline và đạt P95 dưới ngưỡng.

Độ ổn định P95 được tính đạt khi relative spread <=20% **hoặc** absolute spread
<=5 ms; ngưỡng tuyệt đối giúp tránh báo động giả khi độ trễ nền dưới 10 ms.
File rollback ghi mức Medium (4/6) cùng phép tính ngân sách; cấu hình 15/15 từ
baseline `20261207T062215418Z-22664` chỉ được lưu làm đối chiếu vì vượt
`max_connections`.

Từng run ID có thư mục riêng trong `.perf-results/<run-id>/`, gồm k6 JSON
summary/log, báo cáo verify trước/sau flush, truy vấn Prometheus theo thời gian,
top `pg_stat_statements`, `docker-stats.csv` mẫu mỗi 10 giây và Compose logs.
`baseline-result.json`, `run-status.json`, `baseline-summary.md` và `.csv`
được cập nhật sau từng lượt để giữ lại kết quả một phần khi runner bị ngắt.
Summary tổng hợp sent/accepted, HTTP p95/lỗi/dropped,
attempt, attendance, history, audit, duplicate và backlog. Kết quả không được
xóa tự động; thư mục output đã được thêm vào `.gitignore`.
Có thể tiếp tục một run có đủ warm-up và ba lượt internal/network hợp lệ bằng
`node scripts/run-perf-baseline.mjs --continue-from=<run-id>`. Runner tạo run ID
mới, sao chép hồ sơ các lượt PASS sang thư mục kết quả mới, chỉ chạy các lượt
còn thiếu và ghi rõ nguồn/ca bị loại; run gốc không bị sửa. Thông số phải khớp
với run nguồn (cooldown được lấy từ cấu hình nguồn), và mọi lỗi ổn định/đối
soát vẫn được giữ trong gate tổng hợp.

Hồ sơ nghiệm thu được đồng bộ vào `runs/<run-id>/` với `baseline-summary.md`,
`baseline-summary.csv`, `k6/`, `metrics/`, `postgres/`, `verify/`, `logs/` và
`config/`. Mỗi summary k6 phải có `http_req_duration` p50/p90/p95/p99. Gate chỉ
cho phép chuyển giai đoạn khi đủ 10 summary và hậu kiểm, không có gián đoạn hạ
tầng, mỗi lượt có `attempts = accepted`, `history = audit = 2 * attempts`,
không có duplicate/backlog và độ trôi P95 tối đa 20% giữa ba lần lặp cùng profile.
Có thể tái tạo thư mục hồ sơ từ kết quả đã lưu bằng
`node scripts/run-perf-baseline.mjs --assemble=<run-id>`.

Run `20261207T030401197Z-21084` đã được giữ nguyên làm bằng chứng và đánh dấu
`INVALID_INFRA_INTERRUPTED` do Docker Desktop HTTP 502/EOF và DNS timeout; không
dùng run này làm baseline hiệu năng.

Có thể thay đổi thời lượng/tải bằng các biến môi trường sau; repetitions không
được thấp hơn 3 và warm-up phải nằm trong phạm vi 30–50 req/s, 15–30 giây:

| Biến                                                   |      Mặc định |
| ------------------------------------------------------ | ------------: |
| `BASELINE_API_REPLICAS` / `BASELINE_WORKER_REPLICAS`   |     `3` / `1` |
| `BASELINE_LOAD_SESSIONS`                              |           `1` |
| `BASELINE_REPETITIONS`                                 |           `3` |
| `BASELINE_WARMUP_RATE` / `BASELINE_WARMUP_SECONDS`     |   `40` / `20` |
| `BASELINE_INTERNAL_RATE` / `BASELINE_INTERNAL_SECONDS` |  `150` / `60` |
| `BASELINE_NETWORK_RATE` / `BASELINE_NETWORK_SECONDS`   |  `150` / `60` |
| `BASELINE_SOAK_RATE` / `BASELINE_SOAK_SECONDS`         | `150` / `300` |
| `BASELINE_COOLDOWN_SECONDS`                            |          `20` |
| `PERF_P95_MS`                                          |         `250` |

Network shaping defaults to 50 ms delay and 10 ms jitter in each direction
(approximately 100 ms RTT), with packet loss disabled. `NETWORK_DELAY_MS`,
`NETWORK_JITTER_MS` and `NETWORK_LOSS_PERCENT` can override these settings.
For worker-shard experiments, `BASELINE_LOAD_SESSIONS` sets the number of
sessions prepared per run; each warm-up and measurement fixture must divide
evenly across that count. Use the same session count for all compared shard
settings so the shard distribution is the only workload-layout difference.
Resource limits and pool size can be overridden with `PERF_API_CPUS`,
`PERF_API_MEMORY`, `PERF_WORKER_CPUS`, `PERF_WORKER_MEMORY`, `PERF_DB_CPUS`,
`PERF_DB_MEMORY`, `PERF_REDIS_CPUS`, `PERF_REDIS_MEMORY` and
`PERF_DB_POOL_MAX`; the selected values and actual container limits are recorded
in the run manifests.

Mỗi lượt reset thống kê `pg_stat_statements`, không xóa dữ liệu trong volume
perf. Không chạy nhiều baseline song song trên cùng stack/database.

Worker hỗ trợ `WORKER_SHARDS` (perf stack mặc định `2`, chọn từ benchmark Giai đoạn 3 với 1 Worker): attempt cùng phiên được đưa vào cùng shard theo `sessionId % WORKER_SHARDS`, với lock độc lập `attendance:attempts:worker-lock:{shard}`. Để đổi số shard, đặt cùng giá trị cho mọi API/worker và dừng toàn bộ tiến trình API/worker trước khi triển khai cấu hình mới; worker đầu tiên sẽ atomically tạo lại shard indexes từ global queue. Cấu hình `docker-compose.ha.yml` minh họa Redis master/replica/Sentinel; khi backend cùng Docker network, cấu hình Sentinel bằng `REDIS_SENTINELS=redis-sentinel-1:26379,redis-sentinel-2:26379,redis-sentinel-3:26379` và `REDIS_MASTER_NAME=mymaster`. Compose HA là cấu hình tham khảo, cần kiểm thử failover và bảo mật mạng/secrets trước khi dùng staging hoặc production.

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

| Chỉ số                  | Express baseline | Fastify + Pipeline |  Thay đổi |
| ----------------------- | ---------------: | -----------------: | --------: |
| `server_request_ms` p50 |         29,87 ms |           31,27 ms |     +4,7% |
| `server_request_ms` p95 |        117,18 ms |           98,21 ms |    -16,2% |
| HTTP phía k6 p95        |           1,64 s |             1,97 s |    +20,1% |
| Check-in HTTP lỗi       |               0% |       0% (0/1.000) | Không đổi |

`server_request_ms` p95 giảm so với Express nhưng vẫn cao hơn mục tiêu 60–75 ms; ngưỡng k6 `p(95)<50` cũng không đạt vì `http_req_duration` p95 là 1,97 giây. Toàn bộ 1.000 check-in và các kiểm tra chức năng đều thành công. CPU cao nhất được lấy mẫu bằng `docker stats` trong lượt burst: backend-1 **14,39%** / **278,8 MiB**, backend-2 **13,75%** / **218,2 MiB**, backend-3 **129,51%** / **265 MiB**. Phần trăm CPU của Docker tính theo một lõi; mức cao nhất tương đương khoảng 1,30 lõi, tức 65% giới hạn 2 CPU. Không có số đo CPU Express tương đương được lưu nên chưa thể kết luận tỷ lệ giảm CPU.

| Pha xác minh   |  Buffer Redis |    PostgreSQL | Attempt đã lưu | Pending / queued |        Finalized / webhook | DB reads từ check-in | Bản ghi trùng |
| -------------- | ------------: | ------------: | -------------: | ---------------: | -------------------------: | -------------------: | ------------: |
| `before-flush` | 1.000 present |             0 |          1.000 |            0 / 0 |                      0 / 0 |                    0 |             0 |
| `after-flush`  |             0 | 1.000 present |          1.000 |            0 / 0 | 1 / 1 (1.000 dòng webhook) |                    0 |             0 |

`verify-load.ts` xác nhận integrity và Zero-DB ở cả hai pha; k6 không có lỗi HTTP nhưng không đạt ngưỡng latency.

#### Phase 1: API/Worker split, warm-up và burst 1.000 VU (2026-12-03)

Stack dùng 3 replica API (`APP_ROLE=api`, 2 CPU / 1 GB mỗi replica), một worker (`APP_ROLE=worker`, 2 CPU / 1 GB), PostgreSQL (1,5 CPU / 1.536 MB), Redis (1 CPU / 512 MB) và review window 10 giây. Cùng stack được dùng để gửi 100 request warm-up (fixture 100 users), sau đó nạp lại fixture 1.000 users mà không restart API, rồi chạy `burst.js` 1.000 VU.

| Chỉ số                  | Warm-up (100 request) | Burst (1.000 VU) |
| ----------------------- | --------------------: | ---------------: |
| `server_request_ms` p50 |              33,43 ms |        126,62 ms |
| `server_request_ms` p95 |              43,23 ms |        401,92 ms |
| `server_handler_ms` p95 |                 39 ms |         359,3 ms |
| HTTP phía k6 p50        |             112,53 ms |           2,26 s |
| HTTP phía k6 p95        |             168,32 ms |           4,60 s |
| HTTP errors             |            0% (0/100) |     0% (0/1.000) |
| Functional checks       |               300/300 |      3.000/3.000 |

Warm-up chạy thành công, nhưng kết quả burst **không ổn định/không đạt SLA**: `server_request_ms` p95 401,92 ms (mục tiêu `<60 ms`) và HTTP p95 4,60 giây; k6 thoát mã 99 vì ngưỡng `http_req_duration p95 < 50 ms` bị vượt. So với lượt Phase 1 trước đó (p95 nội bộ 134,38 ms, HTTP p95 2,46 giây), lần warm-up này xấu hơn rõ rệt. Không được dùng kết quả warm-up 100 request để đại diện cho tải 1.000 VU.

Lấy mẫu `docker stats` trong lượt burst (CPU% tính theo một lõi): API-1 đạt đỉnh **168,07% / 236,8 MiB**, API-2 **113,19% / 236,7 MiB**, API-3 **120,18% / 216,1 MiB**; worker **101,19% / 267,4 MiB**. Không có số đo Express CPU cùng điều kiện để tính phần trăm giảm.

| Pha xác minh   |  Buffer Redis |    PostgreSQL | Attempt đã lưu | Pending / queued |        Finalized / webhook | DB reads từ check-in | Bản ghi trùng |
| -------------- | ------------: | ------------: | -------------: | ---------------: | -------------------------: | -------------------: | ------------: |
| `before-flush` | 1.000 present |             0 |          1.000 |            0 / 0 |                      0 / 0 |                    0 |             0 |
| `after-flush`  |             0 | 1.000 present |          1.000 |            0 / 0 | 1 / 1 (1.000 dòng webhook) |                    0 |             0 |

Integrity và Zero-DB đạt đủ hai pha. Cần tiếp tục tối ưu hot path/worker và chạy lại đối chứng với baseline CPU được đo cùng máy, cùng resource limits trước khi nghiệm thu mục tiêu latency hoặc mức giảm CPU.

### Kịch bản mixed outcome, retry và lecturer review

Script `check-in-mixed.js` yêu cầu đúng một session và mô phỏng 75% vị trí hợp lệ, 15% vùng biên, 5% ngoài geofence và 5% mock GPS. Hai nhóm cuối gửi tổng cộng bốn check-in mỗi người; một poller organizer xác thực vị trí và duyệt một phần attempt `REVIEW`. `LOAD_VUS` phải bằng `LOAD_USERS`; `LOAD_SCENARIO=mixed` chọn bán kính 25m và mốc giảng viên 25m cho fixture.

Mỗi request check-in được gắn outcome `valid`, `review`, `reject` hoặc `retry`.
k6 báo P50/P95/P99 cho từng outcome; P95 mặc định được gate ở 250 ms và có thể
điều chỉnh độc lập bằng `MIXED_P95_VALID_MS`, `MIXED_P95_REVIEW_MS`,
`MIXED_P95_REJECT_MS` và `MIXED_P95_RETRY_MS`. Các threshold này áp dụng cho
request check-in, không gộp request duyệt REVIEW.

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
  -e MIXED_P95_VALID_MS=250 `
  -e MIXED_P95_REVIEW_MS=250 `
  -e MIXED_P95_REJECT_MS=250 `
  -e MIXED_P95_RETRY_MS=250 `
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

| Tệp                        | Mục tiêu                                                                          |
| -------------------------- | --------------------------------------------------------------------------------- |
| `burst.js` / `check-in.js` | Gửi một check-in đồng thời trên mỗi VU                                            |
| `rate.js`                  | Duy trì arrival rate cố định; cần đủ user duy nhất cho toàn bộ iteration          |
| `load-mobile-network`      | Chạy k6 qua network emulation hai chiều (delay/jitter/loss) trong container riêng |
| `check-in-race.js`         | Kiểm tra hai user dùng chung device và hai request cùng user                      |
| `read.js`                  | Đo API đọc session bằng token organizer                                           |
| `read-detail.js`           | Đo endpoint chi tiết session, gồm attempts và history theo session                |
| `roster.js`                | Đo live snapshot và xác nhận đủ số dòng roster trong Redis                        |
| `check-in-mixed.js`        | Dual-Anchor, VALID/REVIEW/REJECTED, retry storm và duyệt REVIEW                   |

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

Để mô phỏng RTT khoảng 100 ms ngay trên Docker Desktop, dùng runner riêng
`load-mobile-network`. Runner áp dụng `tc netem` trên cả chiều gửi và nhận của
container k6; mặc định delay 50 ms mỗi chiều, jitter 10 ms mỗi chiều và không
thêm mất gói. Có thể đặt `NETWORK_LOSS_PERCENT` lớn hơn 0 nếu cần kiểm tra riêng
độ chịu lỗi khi mất gói. Thay đổi các mức bằng `NETWORK_DELAY_MS`,
`NETWORK_JITTER_MS` và `NETWORK_LOSS_PERCENT`. Chỉ container k6 bị giới hạn
mạng; API, Redis và PostgreSQL không bị shaping:

Với `rate.js`, `PRE_ALLOCATED_VUS` có thể tăng số VU được chuẩn bị trước để tránh
bỏ iteration khi response chậm; giá trị phải ít nhất bằng `RATE_PER_SEC` và
không vượt số user trong fixture. Mặc định, số VU chuẩn bị trước bằng
`RATE_PER_SEC`.

```powershell
docker compose -f docker-compose.perf.yml build load-mobile-network
docker compose -f docker-compose.perf.yml run --rm `
  -e LOAD_USERS=12100 -e LOAD_SESSIONS=1 prepare
docker compose -f docker-compose.perf.yml up -d --scale backend-api=3 backend-api backend-worker load-balancer
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e RATE_PER_SEC=200 -e RATE_DURATION_SECONDS=60 -e P95_MS=500 `
  load-mobile-network
```

Mỗi lượt cần fixture mới, đủ user duy nhất cho toàn bộ iteration. Kịch bản có thể trả exit code khác 0 khi vượt threshold; vẫn lưu summary k6 để ghi nhận P95, lỗi HTTP và `dropped_iterations`. Đây là mô phỏng transport ở phía load generator, không thay thế phép đo bằng điện thoại trên Wi-Fi/4G thật.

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

Tài nguyên mặc định là 2 CPU / 2 GB cho mỗi container API, 2 CPU / 2 GB cho PostgreSQL, và 1 CPU / 512 MB cho Redis. Có thể ghi đè bằng các biến môi trường: `PERF_API_CPUS`, `PERF_API_MEMORY`, `PERF_DB_CPUS`, `PERF_DB_MEMORY`, `PERF_REDIS_CPUS` và `PERF_REDIS_MEMORY`. Pool mặc định đã chốt là API 2 / Worker 3 cho mỗi Prisma client; ngân sách tính cả 3 API, 1 Worker, tool pool 1 và admin reserve 15 là 34/100. `DB_POOL_MAX` là giới hạn cho mỗi Prisma client pool; API/Worker hiện mở hai pool độc lập mỗi tiến trình. Dùng `PERF_DB_POOL_API_MAX` và `PERF_DB_POOL_WORKER_MAX` để đặt riêng theo loại tiến trình (hoặc `PERF_DB_POOL_MAX` làm giá trị tương thích cũ), rồi tính tổng với mọi replica và các client ngoài ứng dụng để không vượt `max_connections`.

Runtime Node.js nhận `UV_THREADPOOL_SIZE=64` theo mặc định trong perf compose để kiểm thử cấu hình được yêu cầu; biến này có thể ghi đè. Đây chưa phải bằng chứng rằng libuv thread pool là nút thắt hoặc giá trị 64 cải thiện p95; hãy so sánh cùng tải và cùng tài nguyên trước khi chọn cấu hình production.

API kiểm thử hiệu năng sử dụng `LOG_LEVEL=error` để các log info theo từng request không gây nghẽn I/O console trên hot path được đo lường; các lỗi vẫn được ghi nhận đầy đủ. Cần duy trì đủ dung lượng máy host cho k6 và Docker Desktop. Số lượng fixture kiểm thử có thể thay đổi bằng `LOAD_USERS`; thời lượng phiên học thay đổi bằng `LOAD_SESSION_MINUTES`.

Trên production, check-in được giới hạn ở 5 request/phút cho mỗi tài khoản và 5 request/phút cho mỗi cặp tài khoản/thiết bị; endpoint check-in không áp IP throttle để tránh chặn sinh viên dùng chung Wi-Fi. Các endpoint đăng nhập chưa xác thực vẫn giữ giới hạn theo IP/thiết bị.

API hiệu năng cô lập này kích hoạt tính năng bỏ qua giới hạn tần suất (rate-limit bypass) chỉ dành cho kiểm thử và sử dụng một token attestation kiểm thử cố định. API chỉ chấp nhận token đó khi `NODE_ENV=test`, `LOAD_TEST_MODE=true` và tên cơ sở dữ liệu chính xác là `gps_attendance_loadtest`; tuyệt đối không bật các cài đặt này trên môi trường sản xuất (production).

#### Kết quả đo RPS check-in trên máy local (2026-12-04)

Đã chạy `rate.js` theo mô hình constant-arrival-rate trên Docker Desktop, build lại API image từ source hiện tại trước khi đo. Host Docker báo 12 CPU và 7,6 GiB RAM. Mỗi lượt dùng 3 API replica (mỗi replica giới hạn 1,5 CPU / 1 GiB), một worker (1,5 CPU / 1 GiB), PostgreSQL (1,5 CPU / 1 GiB), Redis (0,5 CPU / 512 MiB); k6 chạy trên cùng Docker Desktop host. Mỗi lượt dùng fixture/session mới và một tài khoản riêng cho mỗi check-in.

| Tải mục tiêu |      Thời gian |               Kết quả thực tế |  HTTP p95 | HTTP lỗi / dropped iterations |                       Backlog quan sát | Kết luận                                     |
| -----------: | -------------: | ----------------------------: | --------: | ----------------------------: | -------------------------------------: | -------------------------------------------- |
|    150 req/s |        30 giây |  4.503 check-in, 150,02 req/s |  11,28 ms |                         0 / 0 |                              Tối đa 50 | Đạt                                          |
|    175 req/s |        60 giây | 10.501 check-in, 175,02 req/s |  24,85 ms |                         0 / 0 |                Tối đa 130, sau đó về 0 | Đạt bài 60 giây                              |
|    200 req/s | 30 giây, lần 1 |  6.001 iteration, 200,0 req/s | 206,99 ms |            38 lỗi (0,63%) / 0 |                 Tối đa 1.602 ở các mẫu | Không đạt lỗi bằng 0                         |
|    200 req/s |        60 giây | 12.001 check-in, 199,67 req/s | 177,46 ms |                         0 / 0 |    Tối đa 1.347 ở các mẫu, sau đó giảm | Đạt lượt đo này, nhưng p95 gần ngưỡng 250 ms |
|    250 req/s |        30 giây | 7.008 iteration, 233,50 req/s | 1,67 giây |                  15,75% / 492 | Có mẫu vượt ngưỡng backpressure: 2.199 | Quá tải; không đạt                           |

Một lần lặp 200 req/s trong 30 giây khác đạt 0 lỗi với p95 13,43 ms, nên kết quả ở mức này còn biến thiên đáng kể. Mẫu đo này chứng minh **175 check-in/giây trong 60 giây** trên cấu hình local nêu trên; 200 req/s đã đạt một lượt 60 giây nhưng chưa đủ lặp lại để gọi là giới hạn vận hành an toàn. Mức 250 req/s không đạt. Để lập kế hoạch pilot, nên giữ mục tiêu không quá **150 req/s** cho tới khi lặp bài 200 req/s nhiều lần trong 5–10 phút trên Linux native với máy phát tải riêng.

#### Kiểm thử mạng mô phỏng trên image source hiện tại

Đã build lại image `gps-attendance-perf-api:local` từ source checkout trước khi
chạy bài này. Sau mỗi lần `prepare`, cần khôi phục ba API replica bằng lệnh
`up --scale backend-api=3`; nếu không, Compose có thể chạy lại với một replica.
Stack được đo có 3 API (mỗi replica 2 CPU/2 GiB), worker 2 CPU/2 GiB,
PostgreSQL 2 CPU/2 GiB và Redis 1 CPU/512 MiB.

Profile `network-load` chỉ shape network namespace của k6: delay 50 ms, jitter
10 ms và packet loss 0,25% cho mỗi chiều (xấp xỉ RTT 100 ms, jitter tổng 20 ms,
loss tổng khoảng 0,5%). Packet loss được xử lý ở tầng transport; TCP có thể
retransmit nên tỷ lệ HTTP lỗi không nhất thiết tăng tương ứng với tỷ lệ mất gói.
Đây là phép mô phỏng mạng, không thay thế thử nghiệm trên Wi-Fi/4G vật lý.

| Profile                   | Tải mục tiêu | Thời gian | Check-in request k6 |  HTTP p95 | HTTP lỗi / dropped iterations |
| ------------------------- | -----------: | --------: | ------------------: | --------: | ----------------------------: |
| Không shaping (đối chứng) |    200 req/s |   60 giây |              12.001 |   8,74 ms |                         0 / 0 |
| Không shaping (đối chứng) |    250 req/s |   30 giây |               7.501 |  31,40 ms |                         0 / 0 |
| RTT ~100 ms               |    150 req/s |   30 giây |               4.501 | 117,73 ms |                         0 / 0 |
| RTT ~100 ms               |    175 req/s |   60 giây |              10.501 | 117,66 ms |                         0 / 0 |
| RTT ~100 ms               |    200 req/s |   30 giây |               6.001 | 118,37 ms |                         0 / 0 |
| RTT ~100 ms               |    200 req/s |   60 giây |              12.001 | 118,74 ms |                         0 / 0 |
| RTT ~100 ms               |    250 req/s |   30 giây |               7.500 | 118,61 ms |                         0 / 0 |

Cả năm lượt có shaping đều đạt threshold `HTTP p95 < 250 ms`, không có HTTP
error, dropped iteration hoặc check thất bại. Với 200 req/s trong 60 giây,
HTTP p95 tăng khoảng 110 ms so với lượt đối chứng cùng cấu hình. Lượt 250
req/s cũ trong bảng ngày 2026-12-04 từng quá tải; số liệu mới khác do được đo
lại sau khi build image hiện tại và khôi phục rõ ràng 3 API replica, nên không
được gộp thành một lượt so sánh trực tiếp. Kết quả mới chỉ xác nhận 250 req/s
trong 30 giây ở cấu hình local nêu trên; chưa xác định giới hạn tối đa hay SLA
production.

Đối soát của lượt 200 req/s trong 60 giây ngày 2026-12-04 ghi nhận 12.001 attempt cho 12.001 user khác nhau; có 24.002 history events, 24.002 audit logs và 12.001 device-integrity checks. Redis attempt queue về 0, bộ đếm check-in DB fallback bằng 0; roster có 12.100 người, trong đó 99 người không gửi request nên vẫn chưa điểm danh. Đây là kết quả lượt lịch sử đó, không phải đối soát PostgreSQL của các lượt mô phỏng mạng mới hoặc benchmark attestation phần cứng thật.

Ngưỡng của `rate.js` hiện yêu cầu ít nhất số iteration đã lên lịch và `dropped_iterations=0`, vì k6 có thể hoàn tất thêm một iteration tại biên thời gian. Chạy trên máy phát tải cùng host với Docker Desktop có thể làm thay đổi latency; các số này không phải SLA hoặc công suất production.

Dừng stack mà không xóa dữ liệu kiểm thử:

```powershell
docker compose -f docker-compose.perf.yml down
```

Các token được tạo chỉ tồn tại trong Docker volume `perf_data`. Hãy xem volume đó như các thông tin xác thực kiểm thử và không bao giờ sử dụng stack này chống lại một API công khai.

#### Kịch bản durable outbox & idempotency (mới)

Các script sau đã được chuẩn bị cho luồng PostgreSQL transaction + outbox +
`Idempotency-Key` (yêu cầu database đã áp dụng migration
`20261228000000_durable_checkin_outbox`):

- **`check-in.js` / `rate.js`:** gửi `Idempotency-Key` riêng cho mỗi lần
  check-in mới; ngưỡng mục tiêu thử nghiệm `P95 ≤ 500 ms`, `P99 ≤ 1.000 ms`,
  lỗi `< 1%` (đây là mục tiêu kiểm thử, **chưa** phải kết quả đo của phiên bản
  durable outbox mới).
- **`check-in-mixed.js`:** nhánh `retry` của nhóm `rejected` cố ý dùng
  `Idempotency-Key` riêng theo `attemptNumber` để kích hoạt
  `TOO_MANY_ATTEMPTS` (không phải replay idempotent).
- **`check-in-race.js`:** tách riêng kiểm thử cạnh tranh đồng thời với 4 ca:
  1. Hai sinh viên cạnh tranh cùng một `deviceId`.
  2. Một sinh viên cạnh tranh bằng hai `deviceId` khác nhau.
  3. Replay đồng thời cùng `user`/`session`/`Idempotency-Key`/payload
     (biến môi trường `RACE_CONCURRENCY`, mặc định `20`).
  4. Dùng lại `Idempotency-Key` nhưng payload khác (phải trả `409`
     `ATTENDANCE_CHECK_IN_IDEMPOTENCY_KEY_REUSED`).
- **`verify-load.ts`:** ngoài đối soát `attendance_records`, `history`, `audit`,
  `integrity`, nay đếm và kiểm tra `outboxPending`, `outboxProcessing`,
  `outboxProcessed`, `outboxFailed` (DLQ). Lượt kiểm thử chỉ đạt khi
  `outboxPending = 0`, `outboxProcessing = 0`, `outboxFailed = 0`.

Thứ tự chạy cổng kiểm thử đề xuất (sau khi rebuild image perf và chạy migrate
trên `gps_attendance_loadtest`): Smoke tải thấp → Write Path (`rate.js`) →
Mixed (`check-in-mixed.js`) → Race (`check-in-race.js`) → Soak dài. Chưa chạy
Race/Soak/Spike/Stress trên phiên bản durable outbox mới.
