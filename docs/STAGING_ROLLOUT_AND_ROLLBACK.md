# Sổ tay triển khai Staging, hoàn tác và bàn giao Pilot

## Mục đích và trạng thái cổng Pilot

Tài liệu này chuẩn hóa quy trình triển khai cấu hình hiệu năng đã chọn và việc hoàn tác an toàn. Cấu hình trong bảng dưới đây là mục tiêu để xác minh trên Staging, không phải tuyên bố rằng Staging hoặc Production đã triển khai xong.

**Cổng Pilot hiện chưa được mở.** Giai đoạn 6 ghi nhận lỗi Backpressure ở mức 200 req/s và Burst 300 req/s; các lượt Pilot kiểm tra lại và Soak không đạt độ lặp P95. Chưa có Soak liên tục 30 phút ở chế độ máy trạm đơn. Mức `80–100 req/s` dưới đây là mục tiêu nghiệm thu thận trọng cho một laptop, chưa phải công suất đã được chứng minh hoặc cam kết Production.

## Phần 1 — Golden Configuration

### Topology, pool và xử lý hàng đợi

| Tham số | Giá trị mục tiêu | Ghi chú |
|---|---:|---|
| API / Worker | 3 API / 1 Worker | Compose thường không cố định replica; triển khai phải truyền `--scale backend-api=3 --scale backend-worker=1`. |
| `WORKER_SHARDS` | `2` | Cùng giá trị trên mọi API và Worker. |
| `DB_POOL_API_MAX` | `2` | Compose chuyển thành `DB_POOL_MAX=2` trên từng API process, cho mỗi Prisma pool. |
| `DB_POOL_WORKER_MAX` | `3` | Compose chuyển thành `DB_POOL_MAX=3` trên Worker, cho mỗi Prisma pool. |
| Prisma pools mỗi tiến trình | `2` | API và Worker mỗi tiến trình hiện tạo hai Prisma pools. |
| Tool pool / dự phòng quản trị | `1` / `15` | Dùng khi tính ngân sách kết nối; không phải pool của API. |
| Tổng ngân sách kết nối | `34 / 100` | `2 × ((3 × 2) + (1 × 3)) + 1 + 15 = 34 < max_connections=100`. |
| Medium — phương án rollback pool | API `4`, Worker `6` | Ngân sách `2 × ((3 × 4) + (1 × 6)) + 1 + 15 = 52 / 100`. Nếu rollback shard về 1, phải drain hàng đợi và dừng đồng bộ API/Worker. |
| Batch attempt queue | `250` | Hằng số trong mã, không phải biến môi trường. |
| Batch khởi tạo roster Redis | `500` | Hằng số trong mã, độc lập với hai batch còn lại. |
| Batch ghi attendance cuối phiên | `100` | Hằng số trong repository, độc lập với hai batch còn lại. |
| Chu kỳ Worker polling | `250 ms` | Hằng số hiện tại; không gộp hoặc thay đổi cùng batch khác. |
| Backpressure | `ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD=2000` | Không tắt, không tăng để vượt qua cảnh báo. |
| PgBouncer | Không triển khai | Đánh giá lại nếu tăng quy mô hoặc xuất hiện áp lực pool theo ngưỡng trong [quyết định Phase 4](../runs/phase4-decision.md). |
| Redis | Standalone hoặc Sentinel | Sentinel là HA/failover, không chia tải. Redis Cluster chưa tương thích với các Lua đa khóa hiện tại. |

`DB_POOL_MAX` là giới hạn **mỗi Prisma pool**; `DATABASE_URL` query parameter `connection_limit` không điều khiển `@prisma/adapter-pg` runtime pool. Compose production đã tách biến theo vai trò: `DB_POOL_API_MAX` và `DB_POOL_WORKER_MAX`, rồi ánh xạ tương ứng sang `DB_POOL_MAX`. `DB_POOL_MAX` còn lại chỉ là fallback tương thích cho cấu hình cũ. Không đặt `15/15`: ngân sách của cấu hình đó là `136/100`.

### Biến môi trường

| Biến | Giá trị / nguồn | Phạm vi |
|---|---|---|
| `NODE_ENV` | `production` cho ứng dụng Staging/Production | Không dùng `test` trên môi trường phục vụ lớp học. |
| `LOAD_TEST_MODE` | `false` | Chỉ bật trong perf stack cô lập có database kiểm thử riêng. |
| `APP_ROLE` | `api` hoặc `worker` | Compose đặt vai trò theo service. |
| `PORT` | `3000` | Cổng API trong container. |
| `DATABASE_URL` | DSN lấy từ Secret Manager | Không ghi mật khẩu vào tài liệu, shell history hay log. |
| `DB_POOL_API_MAX` / `DB_POOL_WORKER_MAX` | `2` / `3` | Compose ánh xạ thành `DB_POOL_MAX` riêng cho từng vai trò. |
| `DB_POOL_MAX` | `2` ở `.env.example`; fallback legacy | Không dùng một giá trị chung thay cho cấu hình API/Worker trong Staging. |
| `WORKER_SHARDS` | `2` | Giống nhau trên mọi API và Worker. |
| `ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD` | `2000` | Giữ nguyên Guard. |
| `HTTP_BACKLOG` | `4096` theo cấu hình Compose hiện tại | Không coi đây là năng lực xử lý đã được chứng minh. |
| `UV_THREADPOOL_SIZE` | `64` theo cấu hình hiện tại | Không thay đổi trong cùng đợt tối ưu pool/query/shards. |
| `REDIS_HOST`, `REDIS_PORT` | Endpoint nội bộ của Redis | Không expose Redis ra Internet. |
| `REDIS_PASSWORD` | Secret tùy topology | Không đặt trực tiếp trong lệnh hoặc log. |
| `REDIS_SENTINELS`, `REDIS_MASTER_NAME`, `REDIS_SENTINEL_PASSWORD` | Chỉ cấu hình khi Staging đã triển khai Sentinel và kiểm thử failover | Để trống khi dùng Standalone. |
| `JWT_SECRET`, `ATTENDANCE_QR_SECRET` | Secret riêng cho môi trường | Luân chuyển theo quy trình Secret Manager; không tái sử dụng secret local/perf. |
| `EMAIL_VERIFICATION_SECRET` | Secret ngẫu nhiên riêng, tối thiểu 32 ký tự | Dùng để băm mã xác minh; không dùng lại JWT secret. |
| `EMAIL_SMTP_HOST`, `EMAIL_SMTP_PORT`, `EMAIL_SMTP_SECURE`, `EMAIL_SMTP_USER`, `EMAIL_SMTP_PASSWORD`, `EMAIL_FROM` | SMTP relay và sender đã xác thực | Cấp credentials qua Secret Manager; không đưa secrets vào compose file hoặc log. |
| `ATTENDANCE_POLICY_PATH` | `/run/config/attendance-policy.jsonc` trong Compose | Mount file policy đã duyệt và đọc được bởi API/Worker. |
| `GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME`, `GOOGLE_APPLICATION_CREDENTIALS_JSON` | Thông tin ứng dụng/credential Staging | Cấp credentials qua Secret Manager. |
| `APPLE_APP_ATTEST_APP_ID`, `APPLE_APP_ATTEST_ROOT_CA_PEM`, `APPLE_APP_ATTEST_ENVIRONMENT` | App ID và CA đã xác minh cho Staging | Dùng `development` hoặc `production` đúng với build đã ký. |

Các biến quan sát/benchmark như `PERF_DB_POOL_API_MAX`, `PERF_DB_POOL_WORKER_MAX`, `PERF_DB_POOL_TOOL_MAX` và `PERF_*_CPUS` thuộc Compose hiệu năng; không thay thế secret hoặc cấu hình vận hành của ứng dụng thật.

### Giới hạn CPU/RAM đã đo và cách diễn giải

| Cấu hình | API mỗi replica | Worker | PostgreSQL | Redis |
|---|---:|---:|---:|---:|
| Perf Compose local dùng cho Phase 6 | 2 CPU / 2 GiB | 2 CPU / 2 GiB | 2 CPU / 2 GiB | 1 CPU / 512 MiB container; `maxmemory=384 MiB` |
| Linux perf Compose mặc định để chuẩn bị xác minh Staging | 4 CPU / 4 GiB | 2 CPU / 2 GiB | 4 CPU / 4 GiB | 2 CPU / 1.5 GiB container; `maxmemory=1 GiB` |

Hàng đầu là giới hạn Compose của benchmark Phase 6; hàng Linux là mặc định của **perf stack** để benchmark trên Linux native, không phải kết quả nghiệm thu Production. `docker-compose.yml` của ứng dụng không đặt CPU/memory cap cho các service. Vì vậy, người vận hành phải cấu hình quota/requests/limits trên nền tảng Staging trước khi mở Pilot và ghi nhận limit thực tế; không suy ra headroom từ các con số perf-compose.

## Phần 2 — Quy trình triển khai cuốn chiếu lên Staging

### Chuẩn bị release và điểm quay lui

Trước mỗi đợt cập nhật, chỉ định người triển khai và người xác nhận dữ liệu; xác nhận Staging độc lập với Production, có backup PostgreSQL đã kiểm tra và Redis persistence/HA phù hợp. Mỗi release phải có mã commit sạch, image immutable theo digest và cấu hình liền trước được lưu ngoài repository với quyền hạn chế.

Ví dụ trên Linux, chạy từ thư mục gốc repository:

```bash
set -euo pipefail
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_dir="${BACKUP_DIR:-/secure/backups/gps-attendance}/$stamp"
install -d -m 700 "$backup_dir"
git rev-parse HEAD > "$backup_dir/commit.txt"
git status --short > "$backup_dir/git-status.txt"
cp -a docker-compose.yml "$backup_dir/"
install -m 600 .env "$backup_dir/env"
docker compose -f docker-compose.yml config --quiet
docker compose -f docker-compose.yml config --images > "$backup_dir/images.txt"
```

`.env` chứa secrets; chỉ sao lưu vào kho được mã hóa/phân quyền, không commit. Trước khi phát hành, xác nhận `git status --porcelain` rỗng trên checkout phát hành. Trong CI/registry, lưu tham chiếu đầy đủ `image@sha256:...` của từng image; không chỉ ghi tag `latest` hoặc tag có thể bị ghi đè. Bản Compose hiện build image từ source thay vì pin digest; môi trường Staging phải triển khai image đã build/scan từ pipeline release và lưu digest trong hồ sơ release.

### Trình tự áp dụng theo nhóm thay đổi

Mỗi đợt chỉ đổi một nhóm, trừ các giá trị bắt buộc phải đi cùng nhau để giữ tương thích.

1. **Pool PostgreSQL**
   - Xác nhận `max_connections`, ngân sách 34/100, mọi replica, migration/tool clients và các dịch vụ khác dùng chung PostgreSQL.
   - Áp dụng API `2`, Worker `3`; rollout/recreate đồng bộ tiến trình API/Worker.
   - Xác minh mỗi API có `DB_POOL_MAX=2`, Worker có `DB_POOL_MAX=3`; không dùng `connection_limit` trong URL làm bằng chứng pool runtime.
   - Theo dõi `pg_stat_activity`, lock wait, pool-waiting clients, `too many clients`, API P95 và Worker flush. Histogram pool-acquire-wait chưa có mẫu hợp lệ trong các lượt Phase 1–6; không báo cáo nó bằng 0 nếu không có telemetry.

2. **Truy vấn / Index PostgreSQL**
   - Phase 2 không thêm index/migration; giữ bản sửa batching lookup thiết bị đăng ký. Không chạy lệnh `DROP INDEX` trong rollout hoặc rollback này.
   - Nếu release tương lai cần query/index, tạo một migration riêng cho đúng một thay đổi, thu EXPLAIN/ANALYZE trước-sau, đo workload ghi và đọc, duyệt rollback riêng trước khi triển khai.
   - Chạy `prisma migrate deploy` chỉ sau khi xác nhận target database và backup. Migration đã áp dụng không tự động rollback theo image; ưu tiên migration sửa tiến về phía trước, không chạy `migrate reset` trên Staging có dữ liệu cần giữ.

3. **Worker / Shards / Batch**
   - Giữ 1 Worker, `WORKER_SHARDS=2`, batch `250/500/100`, poll `250 ms`; các batch là ba hằng độc lập.
   - Không thay batch bằng cách sửa một biến chung. Batch hiện không được expose thành biến môi trường; đổi batch đồng nghĩa release code mới.
   - Trước khi đổi shard count, drain attempt queue, kết thúc/flush phiên đang mở, dừng đồng bộ toàn bộ API và Worker, rồi mới đặt cùng `WORKER_SHARDS` cho cả hai vai trò và khởi động lại đồng bộ.

### Checklist bắt buộc sau từng đợt

- [ ] Ghi commit SHA, image digest, ngày giờ, người triển khai, pool/shards/batch, replica count và config snapshot trước/sau.
- [ ] Xác nhận backup PostgreSQL mới nhất đọc được; không xóa hoặc tái tạo Redis/PostgreSQL volume.
- [ ] Đã chạy config validation, migration review và CI phù hợp với thành phần thay đổi.
- [ ] Smoke test: tất cả API, Worker, PostgreSQL, Redis và load balancer healthy; `GET /v0/health` trả trạng thái sẵn sàng, database kết nối được, không `overloaded`.
- [ ] Kiểm tra cấu hình **trên mọi replica**, không chỉ container đầu tiên; API `DB_POOL_MAX=2`, Worker `DB_POOL_MAX=3`, tất cả `WORKER_SHARDS=2`.
- [ ] Chạy benchmark xác nhận ngắn `150 req/s × 60s` trên perf/Staging test stack cô lập, fixture/session mới và máy phát tải riêng khi đo Linux.
- [ ] Chốt phiên test và đối soát: attempts khớp số request được chấp nhận; duplicates `0`, queue/pending/backlog sau flush `0`; kiểm tra attendance/history/audit và integrity.
- [ ] Lưu kết quả P95/P99, lỗi ứng dụng (đặc biệt 503), HTTP 502/transport, queue peak, flush duration, CPU/RAM và `too many clients`.
- [ ] Nếu bất kỳ mục toàn vẹn nào sai hoặc Backpressure/lỗi hạ tầng không giải thích được, dừng rollout; giữ queue và chuyển sang rollback an toàn.

Lệnh kiểm tra smoke/config trong Docker Compose (health endpoint phải phản ánh DB connected và không overloaded):

```bash
docker compose -f docker-compose.yml ps
curl --fail --silent --show-error "$STAGING_URL/v0/health"
for container_id in $(docker compose -f docker-compose.yml ps -q backend-api backend-worker); do
  docker exec "$container_id" printenv APP_ROLE DB_POOL_MAX WORKER_SHARDS
done
```

**Không dùng fixture benchmark hiện tại để gọi endpoint trên Staging thật:** `rate.js` chứa token attestation kiểm thử cố định và chỉ hợp lệ trong perf environment cô lập (`NODE_ENV=test`, `LOAD_TEST_MODE=true`, database `gps_attendance_loadtest`). Với Staging ứng dụng chạy `NODE_ENV=production`, `LOAD_TEST_MODE=false`, cần tài khoản/phiên test được duyệt và token attestation thật; nếu chưa có harness tương thích thì chỉ chạy smoke test nghiệp vụ an toàn, không mở tải 150 req/s lên phiên/lớp thật.

## Phần 3 — Sổ tay hoàn tác khẩn cấp

### Điều kiện kích hoạt

Kích hoạt khi xuất hiện lỗi 5xx/503 vượt chính sách, `too many clients`, Worker không drain, health không sẵn sàng, bất thường dữ liệu hoặc latency tăng rõ rệt sau release. Báo người điều phối Pilot; tạm dừng tạo phiên/check-in mới qua cơ chế maintenance của load balancer/ingress. Không dùng thao tác sửa/xóa trực tiếp dữ liệu nghiệp vụ để làm biến mất cảnh báo.

### Nếu queue còn dữ liệu: giữ nguyên shard và drain trước

1. Tạm ngừng nhận check-in mới ở ingress; **giữ Worker đang chạy** để tiếp tục ghi attempts. Nếu nghi ngờ lỗi của Worker mới, khởi động lại Worker bằng image trước đó nhưng giữ nguyên `WORKER_SHARDS` hiện tại.
2. Theo dõi dashboard `attendance_attempt_queue_backlog` và log Worker. Đợi queued/pending attempts về 0 và mọi session flush cần thiết hoàn tất.
3. Khi cần kiểm tra trực tiếp trong môi trường Docker Compose có Redis service tên `redis`, các lệnh sau chỉ đọc key:

   ```bash
   # Mỗi queue key là ZSET; kiểm tra từng key độc lập, không cộng global index
   # với shard keys vì index có thể phản chiếu cùng attempt.
   docker compose -f docker-compose.yml exec -T redis \
     redis-cli --scan --pattern 'attendance:attempts:queue*' |
   while IFS= read -r key; do
     printf '%s ' "$key"
     docker compose -f docker-compose.yml exec -T redis redis-cli ZCARD "$key"
   done
   docker compose -f docker-compose.yml exec -T redis \
     redis-cli HLEN attendance:attempts:pending
   docker compose -f docker-compose.yml exec -T redis \
     redis-cli ZCARD attendance:attempts:pending-index
   ```

   Nếu Redis yêu cầu xác thực, cấp `REDISCLI_AUTH` qua secret injection của môi trường vận hành; không đặt password trực tiếp trong command line. Chỉ xem queue đã drain khi mọi queue/shard ZSET, pending hash và pending index đều bằng 0, dashboard xác nhận backlog bằng 0 và đối soát session flush hoàn tất.

4. Chỉ sau khi drain xong mới dừng đồng bộ API và Worker để đổi shard. Nếu queue không drain được, **không** đổi shard, không xóa key; giữ Redis/AOF/volume nguyên vẹn, chặn traffic mới và phục hồi Worker tương thích shard hiện tại.

### Rollback pool và image

Pool rollback an toàn Medium: API `4`, Worker `6`, ngân sách `52/100`. Giữ `ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD=2000`. Ví dụ sửa `.env` qua secret-safe editor:

```dotenv
DB_POOL_API_MAX=4
DB_POOL_WORKER_MAX=6
WORKER_SHARDS=2
ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD=2000
```

Sau đó recreate API/Worker bằng image digest đã ghi trước đó. Lệnh bên dưới minh họa topology Docker Compose, nhưng phải thay tag image trong release manifest bằng **digest đã xác minh**:

```bash
docker compose -f docker-compose.yml up -d \
  --scale backend-api=3 \
  --scale backend-worker=1 \
  --force-recreate backend-api backend-worker load-balancer
docker compose -f docker-compose.yml ps
```

Chỉ đặt `WORKER_SHARDS=1` khi queue đã drain và mọi API/Worker được dừng trước đó. Nếu chưa drain được, giữ shard hiện tại `2` và rollback pool/image trước; shard mapping không được trộn giữa tiến trình cũ/mới.

### Rollback đồng bộ shard về control 1

Sau khi đã xác nhận queue/pending bằng 0, tạm ngừng ingress rồi:

```bash
docker compose -f docker-compose.yml stop backend-api backend-worker
```

Đặt cùng một giá trị cho mọi service trong `.env`:

```dotenv
WORKER_SHARDS=1
DB_POOL_API_MAX=4
DB_POOL_WORKER_MAX=6
ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD=2000
```

Khởi động đồng bộ trên image digest đã duyệt:

```bash
docker compose -f docker-compose.yml up -d \
  --scale backend-api=3 \
  --scale backend-worker=1 \
  --force-recreate backend-api backend-worker load-balancer
docker compose -f docker-compose.yml ps
```

Xác minh cả ba API và Worker có `WORKER_SHARDS=1`, pool `4/6`, health sẵn sàng; chạy smoke test và đối soát rồi mới mở ingress. Giá trị shard 1 là control topology Phase 3; việc chuyển về đó chỉ an toàn sau drain.

### Xử lý schema/index và dữ liệu

- Phase 2 không thêm index/migration, do đó rollback Phase 2 không có thao tác schema. Không drop index đang tồn tại.
- Nếu bản phát hành tương lai đã áp dụng migration, không coi việc rollback image là rollback schema. Thực hiện migration sửa tiến về phía trước; chỉ dùng `DROP INDEX CONCURRENTLY` cho index mới có migration/script rollback đã review và xác nhận không còn dependency.
- Không chạy `FLUSHALL`, `FLUSHDB`, `DEL`, `UNLINK`, `ZREM` hàng loạt hoặc xóa Redis/PostgreSQL volume để xử lý backlog. Queue Redis là dữ liệu nghiệp vụ chưa persist; giữ nguyên AOF/volume và để Worker tương thích drain.
- Không chạy `docker compose down -v`, `prisma migrate reset`, restore đè database hoặc script verifier mang tính xóa trên Staging có dữ liệu cần giữ.

## Chế độ vận hành Pilot trên máy trạm đơn (Single-Host Laptop Mode)

Chế độ này dành cho pilot và kiểm thử có toàn bộ API, Worker, PostgreSQL, Redis, công cụ quan sát và load generator chạy trên **một laptop cá nhân**. Không yêu cầu máy chủ Linux hoặc phần cứng bổ sung. Do `k6` dùng chung CPU/RAM với Docker, không dùng mức 200 req/s từ sizing cũ làm mục tiêu cho chế độ này.

Ngưỡng vận hành khuyến nghị là **`80–100 req/s`**, tương đương **4.800–6.000 lượt điểm danh/phút** theo tốc độ nạp danh nghĩa. Đây là dải tải mục tiêu để kiểm tra trên máy cụ thể, không bảo đảm mọi laptop đạt được; kết quả còn phụ thuộc giới hạn CPU/RAM, nhiệt độ, Docker Desktop và ứng dụng nền.

Giữ nguyên cấu hình vàng đã tối ưu cho máy đơn:

| Thành phần | Cấu hình giữ nguyên |
|---|---|
| API / Worker | `3 API / 1 Worker` |
| PostgreSQL pool | API `2`, Worker `3` |
| `WORKER_SHARDS` | `2` trên tất cả API và Worker |
| Batch | attempt `250`, roster `500`, attendance `100`; polling `250 ms` |
| Backpressure | `ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD=2000`, luôn bật |

### Checklist chuẩn bị laptop trước giờ mở lớp

- [ ] Cắm nguồn AC, tắt chế độ tiết kiệm pin/ngủ tự động và đặt máy ở nơi thoáng; không chạy soak trong giờ học.
- [ ] Đóng ứng dụng nền nặng (VM, build/test lớn, đồng bộ/backup, trình duyệt nhiều tab); để trống đủ RAM và dung lượng đĩa cho Docker volumes, log và fixture.
- [ ] Xác nhận Docker Desktop/Engine đang ổn định, CPU/RAM quota không bị giới hạn ngoài dự kiến; PostgreSQL, Redis, cả ba API, Worker và health checks đều healthy trước khi bắt đầu.
- [ ] Giới hạn Docker log rotation. Perf Compose local đặt logging driver `local`, `max-size=10m`, `max-file=3`; cấu hình này có hiệu lực khi container được tạo lại. Nếu dùng cấu hình Docker khác, kiểm tra daemon/Compose có giới hạn tương đương thay vì để log tăng vô hạn. Đổi cấu hình daemon trước giờ học vì có thể cần restart Docker.
- [ ] Mở HTTPS tunnel đã được phê duyệt để thiết bị Android/iOS thật truy cập API trên laptop; kiểm tra chứng thư TLS và kết nối từ mạng di động. Chỉ expose ingress ứng dụng cần thiết, tuyệt đối không expose PostgreSQL/Redis; bảo vệ tunnel bằng cơ chế truy cập phù hợp và không đưa token vào log.
- [ ] Kiểm tra cấu hình vàng `3 API / 1 Worker`, pool `2/3`, shards `2`, Backpressure `2000`; không scale thêm tiến trình hoặc tăng ngưỡng để vượt cảnh báo.
- [ ] Chạy smoke test bằng một thiết bị thật, xác nhận login, phiên điểm danh, GPS/check-in và theo dõi queue/backlog; giữ `LOAD_TEST_MODE=false` trên ứng dụng pilot thật.
- [ ] Chỉ chạy Laptop Soak trên perf stack cô lập với database/Redis test riêng. Không trỏ fixture/token test đến cơ sở dữ liệu hoặc API đang phục vụ lớp học.

### Laptop Continuous Soak 30 phút

Runner `--laptop-soak` cố định warm-up `40 req/s × 20s`, sau đó một lượt soak liên tục `100 req/s × 1800s`; sau k6, runner kiểm tra trước-flush, flush queue, kiểm tra sau-flush rồi cooldown `20s`. Mặc định fixture phân bố trên 10 session. Dry-run không khởi động hoặc dừng container:

Cold-path attendance được upsert theo batch 500 hàng, sắp xếp theo
`(session_id, user_id)` trước khi ghi. Không áp dụng PostgreSQL tuning hoặc
PgBouncer cho perf stack mặc định nếu chưa có benchmark chứng minh chúng cải
thiện thông lượng và không làm tăng lỗi/backpressure.

Các named volume của perf stack được giữ lại sau mỗi lượt chạy. Khi cần một
lượt nghiệm thu sạch, đặt tên volume PostgreSQL, Redis và fixture mới thay vì
xóa volume cũ:

```powershell
$env:PERF_POSTGRES_VOLUME_NAME = 'gps-attendance-perf-soak-r02-postgres'
$env:PERF_REDIS_VOLUME_NAME = 'gps-attendance-perf-soak-r02-redis'
$env:PERF_DATA_VOLUME_NAME = 'gps-attendance-perf-soak-r02-data'
node scripts/run-perf-baseline.mjs --laptop-soak
```

```powershell
node scripts/run-perf-baseline.mjs --laptop-soak --dry-run
```

Chỉ chạy thực thi sau khi toàn bộ perf stack healthy, không có benchmark khác đang chạy và laptop còn đủ tài nguyên:

```powershell
node scripts/run-perf-baseline.mjs --laptop-soak
```

Runner tự kiểm tra `0` lỗi ứng dụng/Backpressure `503`, `0` lỗi `502`/transport, `0` duplicate, backlog/pending sau flush bằng `0`, `0` lỗi `too many clients`, đối soát attendance/history/audit/integrity và thu Docker stats 10 giây/lần. Báo cáo run có biểu đồ `resource-usage.svg`, `resource-peaks.json` theo API/Worker/PostgreSQL/Redis và dữ liệu nguồn `docker-stats.csv`. Một soak đơn không chứng minh độ lặp P95; ghi nhận P95/P99 như số đo của lượt đó, không đánh dấu stability đã nghiệm thu. Nếu tải gây Backpressure, OOM/container restart hoặc xu hướng RAM/backlog tăng liên tục, dừng kiểm thử an toàn, giữ guard và giảm tải trước lượt kế tiếp.

## Phần 4 — Nghiệm thu tùy chọn trên Linux/Staging

### Xác minh tải trên Linux native

`docker-compose.perf.linux.yml` là **stack benchmark cô lập** (`NODE_ENV=test`, `LOAD_TEST_MODE=true`, database/Redis riêng), không phải Compose ứng dụng Production. Chỉ dùng để đo topology/performance, không đưa test secrets hoặc test mode vào môi trường phục vụ lớp học.

1. Dùng Linux native Docker Engine, cố định/ghi nhận CPU và RAM; deploy 3 API/1 Worker, pool `2/3`, shards `2`, batch `250/500/100`; không dùng PgBouncer. Đặt firewall để cổng Nginx benchmark chỉ nhận IP máy phát tải; không expose PostgreSQL/Redis/API.
2. Khởi tạo fixture/session test mới trên perf target:

   ```bash
   docker compose -f docker-compose.perf.linux.yml up --build -d \
     --scale backend-api=3 backend-api backend-worker load-balancer
   mkdir -p .perf-data
   LOAD_USERS=9000 LOAD_SESSIONS=1 \
   docker compose -f docker-compose.perf.linux.yml run --rm prepare
   ```

3. Chuyển `.perf-data/load-data.json` qua SSH/SCP có bảo vệ tới checkout cùng revision trên **máy phát tải riêng**. Tệp có JWT kiểm thử tạm thời; hạn chế quyền đọc, không lưu trong artifact công khai và xóa ở hai máy sau đo.
4. Chạy Pilot benchmark từ máy phát tải; fixture phải có tối thiểu 9.000 user duy nhất cho 150 req/s × 60s:

   ```bash
   TARGET_BASE_URL=http://<staging-perf-host>:3100 \
   PERF_DATA_DIR=./.perf-data \
   K6_SCRIPT=rate.js \
   RATE_PER_SEC=150 \
   RATE_DURATION_SECONDS=60 \
   PERF_P95_MS=50 \
   docker compose -f docker-compose.perf.linux.yml \
     --profile load run --rm load
   ```

   Lặp đủ ba lượt; trước mỗi lượt chạy lại `prepare` với fixture/session mới và chuyển lại tệp dữ liệu mới sang máy phát tải. Chạy warm-up `40 req/s × 20s` riêng trước profile và cooldown sau flush. Nếu script/API đã thay đổi hoặc transport error xuất hiện, dừng và điều tra thay vì tăng concurrency.
5. Chạy verifier sau flush trên perf target:

   ```bash
   VERIFY_PHASE=after-flush \
   docker compose -f docker-compose.perf.linux.yml run --rm verify
   ```

6. Chạy Soak **liên tục ít nhất 30 phút** trên cùng Linux/Staging-like topology, sau warm-up riêng. Phase 6 chỉ chạy ba lượt 5 phút (15 phút tổng) và không đạt repeatability; không thay thế bước này. Theo dõi P95/P99, 503, queue/backlog, flush duration, `pg_stat_activity`, lock waits, pool waits, CPU/RAM theo thời gian.
7. Xác nhận Redis còn headroom CPU trong suốt steady-state (không bám một core bền vững), không có xu hướng tăng liên tục về RAM/backlog; queue trở về 0 sau khi tải dừng. Ghi rõ CPU limit và số liệu theo từng Redis node/process.
8. Đối soát mỗi fixture/session sau final flush: attempt count khớp accepted request; attendance record, history, audit và integrity count phù hợp; duplicates `0`, pending `0`, backlog `0`; không có lỗi `too many clients`, lock wait bất thường hay 502/transport.
9. Gỡ fixture/token kiểm thử bằng quy trình cleanup đã được duyệt sau khi lưu số liệu đã khử bí mật. Không xóa database/Redis volume để “dọn” Staging.

### Điều kiện mở Pilot trên Staging ứng dụng thật

Chỉ mở cho lớp học phần thử nghiệm sau khi người phụ trách vận hành và đại diện nghiệp vụ ký xác nhận toàn bộ:

- [ ] Smoke test đăng nhập, health, tạo phiên test, check-in và xem kết quả trên Android/iOS thật; staging dùng credentials/attestation thật của staging, `LOAD_TEST_MODE=false`.
- [ ] Đã hoàn thành một trong hai quy trình nghiệm thu tải đã chọn: (a) **Single-Host Laptop Mode** ở `80–100 req/s`, với laptop-soak `100 req/s × 1800s`; hoặc (b) Linux/Staging benchmark `150 req/s` từ máy phát tải riêng theo quy trình tùy chọn bên dưới. Không yêu cầu mua thêm máy chủ cho lựa chọn laptop.
- [ ] Với Laptop Mode, warm-up `40 req/s × 20s` và cooldown `20s` sau flush đã được áp dụng; tự động kiểm tra `0` lỗi 503/502/transport, `0` duplicates, backlog/pending bằng `0`, `0` lỗi `too many clients`, đối soát attendance/history/audit/integrity đạt và có biểu đồ/đỉnh CPU-RAM cho API, Worker, PostgreSQL, Redis. Lưu rõ kết quả của lượt đơn; không tuyên bố độ lặp P95 đã đạt nếu chưa chạy đủ lượt riêng.
- [ ] Nếu chọn Linux/Staging: ba fixture mới, app errors/503/502/transport đều `0`, dropped iterations `0`, P95 dưới ngưỡng đã thống nhất (mặc định test harness `50ms`) và độ lặp đạt `relative spread ≤20% OR absolute spread ≤5ms`.
- [ ] Soak liên tục 30 phút của topology đã chọn hoàn tất; P95/backlog không có xu hướng mất ổn định, Redis còn headroom CPU, RAM không tăng không kiểm soát và PostgreSQL không có lock/pool starvation.
- [ ] Backpressure 2,000, Rate Limit và integrity checks vẫn bật; thử cảnh báo/diễn tập rollback không làm mất queue.
- [ ] Đối soát sạch: duplicates `0`, backlog/pending `0`, không `too many clients`; báo cáo lưu fixture ID, image digest, commit SHA, resource limits, metrics, lỗi và người xác nhận.
- [ ] Có lịch trực/đầu mối rollback và quy trình hỗ trợ giảng viên trong giờ học.

Nếu một điều kiện chưa đạt, giữ Pilot đóng hoặc giới hạn thử nội bộ; không bỏ qua gate dựa trên việc một lượt benchmark đơn lẻ thành công.

## Kiểm kê tài liệu và bằng chứng Phase 1–6

| Giai đoạn | Kết quả được giữ trong runbook | Tài liệu/bằng chứng |
|---|---|---|
| 1 — PostgreSQL pool | Small `2/3`, ngân sách 34/100; Medium `4/6` là rollback 52/100; tuyệt đối không dùng 15/15 | [phase1-summary.md](../runs/pgpool-20261207T072927409Z-6776/phase1-summary.md), [pool-matrix.json](../runs/pgpool-20261207T072927409Z-6776/pool-matrix.json) |
| 2 — Query/index | Không thêm index; giữ sửa batching lookup thiết bị đã đăng ký; performance repeatability không đạt | [phase2-summary.md](../runs/phase2-preindex-20261207T1510/phase2-summary.md), [explain-plans.txt](../runs/phase2-preindex-20261207T1510/explain-plans.txt) |
| 3 — Worker/shard/batch | 3 API/1 Worker, shard 2, batch 250/500/100, poll 250ms; rollback shard 1 sau drain | [phase3-summary.md](../runs/phase3-summary.md), [phase3-rollback.json](../runs/phase3-rollback.json) |
| 4 — PgBouncer | Chưa triển khai; đánh giá lại khi đạt ngưỡng kết nối/pool wait đã ghi | [phase4-decision.md](../runs/phase4-decision.md) |
| 5 — Redis | Standalone/Sentinel; chưa sẵn sàng cho Cluster; không đổi key/hash tags trong rollout này | [phase5-summary.md](../runs/phase5-summary.md) |
| 6 — Sizing | 6 profile đã chạy; có Backpressure/độ biến động P95; continuous soak 30 phút (Laptop hoặc Linux) vẫn cần thực thi và lưu bằng chứng trước khi mở Pilot | [phase6-sizing-report.md](../runs/phase6-sizing-report.md), [phase6-sizing-results.csv](../runs/phase6-sizing-results.csv), [phase6-sizing-results.json](../runs/phase6-sizing-results.json) |

Các báo cáo dưới `runs/` đang bị Git ignore trong repository. Trước khi bàn giao cho nhóm khác, cần lưu trữ/đính kèm chúng trong kho tài liệu nội bộ được phê duyệt; không giả định các đường dẫn local trên sẽ có trong checkout mới. Hướng dẫn benchmark Linux gốc: [perf README](../server/attendance/perf/README.md).
