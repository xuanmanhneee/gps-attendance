# Báo cáo hạ tầng chịu tải của hệ thống GPS Attendance

## 1. Mục tiêu và phạm vi

Tài liệu mô tả hạ tầng xử lý tải đang được áp dụng trong hệ thống GPS Attendance, tập trung vào luồng check-in, xử lý bất đồng bộ, lưu trữ, cơ chế bảo vệ khi quá tải và kết quả benchmark hiện có.

Phạm vi số liệu được nêu rõ theo môi trường:

- **Cấu hình được chọn:** topology local 3 API / 1 Worker, pool PostgreSQL API/Worker 2/3, hai worker shard và Redis Standalone.
- **Kết quả thực nghiệm:** benchmark trên Docker Desktop/laptop, gồm các lượt 150–300 req/s và một lượt soak liên tục 100 req/s trong 30 phút.
- **Linux-native:** đã có Compose/runbook để chuẩn bị đo trên Linux với máy phát tải riêng; đây là phương án nghiệm thu tiếp theo, không phải kết quả đã đo.
- **Production:** chưa có đủ bằng chứng để tuyên bố hệ thống đã được nghiệm thu production hoặc đạt một SLA/công suất bảo đảm.

`req/s` là tốc độ phát request; `VU` là số virtual user đồng thời; throughput là tốc độ request thực sự được xử lý/được chấp nhận; latency là thời gian phản hồi. Các đại lượng này không thể thay thế cho nhau. Đặc biệt, kết quả burst theo VU không đại diện cho bài kiểm thử giữ tải cố định theo req/s.

## 2. Kiến trúc chịu tải

```mermaid
flowchart LR
    CLIENT["Mobile / Web / k6"]
    LB["Nginx Load Balancer"]
    API["3 API replicas<br/>NestJS / Fastify"]
    REDIS["Redis Standalone<br/>context, buffer, queue,<br/>rate limit, lease"]
    WORKER["1 Worker<br/>2 shards"]
    DB["PostgreSQL 16<br/>dữ liệu bền vững"]
    PROM["Prometheus"]
    GRAF["Grafana"]

    CLIENT --> LB --> API
    API <--> REDIS
    REDIS --> WORKER
    WORKER --> REDIS
    WORKER --> DB
    API --> DB
    API -. metrics .-> PROM
    WORKER -. metrics .-> PROM
    PROM --> GRAF
```

Trong perf stack, PostgreSQL và Redis nằm trên network riêng của Docker Compose và không publish trực tiếp ra host. Nginx được bind vào `127.0.0.1:3100`; Prometheus và Grafana lần lượt ở `127.0.0.1:9090` và `127.0.0.1:3301`. Đây là cấu hình kiểm thử cục bộ, không phải cấu hình ingress Internet cho production. Chi tiết triển khai xem [docker-compose.perf.yml](./docker-compose.perf.yml) và [hướng dẫn perf stack](./server/attendance/perf/README.md).

### Vai trò các thành phần

| Thành phần         | Vai trò trong xử lý tải                                                                                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nginx                | Nhận traffic benchmark và phân phối request đến API replicas.                                                                                                                          |
| API replicas         | Xác thực request, áp dụng policy nghiệp vụ và kiểm tra vị trí/phiên/thiết bị; ghi nhận kết quả check-in vào Redis thay vì chờ chuỗi ghi DB đồng bộ cho từng request. |
| Redis                | Chứa session context, roster/attendance buffer, attempt queue, rate-limit keys, worker leases và trạng thái phục vụ xử lý nhanh.                                                     |
| Worker               | Đọc attempt theo batch và ghi các bản ghi bền vững vào PostgreSQL; chia công việc theo hai shard.                                                                                  |
| PostgreSQL           | Nguồn dữ liệu bền vững cho attendance, attempts, history, audit, integrity và dữ liệu nghiệp vụ liên quan.                                                                        |
| Prometheus / Grafana | Thu thập và hiển thị HTTP, worker, queue, flush, Redis/PostgreSQL và tài nguyên container.                                                                                            |
| k6                   | Phát tải và đo response time từ góc nhìn máy phát tải. Trong bài laptop soak, k6 chạy cùng host nên tranh chấp tài nguyên với các service.                                |

## 3. Luồng dữ liệu và xử lý tải

### 3.1. Check-in và attempt queue

1. Client gửi check-in qua Nginx đến một API replica.
2. API xác thực JWT, role, rate limit và dữ liệu đầu vào; sau đó đánh giá session, roster, vị trí, timestamp, thiết bị và tín hiệu integrity.
3. API ghi nhận attempt và cập nhật trạng thái live trong Redis bằng các thao tác atomic phù hợp; attempt được đưa vào queue để xử lý bất đồng bộ.
4. Worker lấy attempt theo batch, ghi attempt/history/audit/integrity xuống PostgreSQL, rồi ACK/cập nhật queue để không xử lý lặp ngoài ý muốn.
5. Client nhận phản hồi HTTP từ API. Vì vậy thời gian phản hồi API không đồng nghĩa toàn bộ pipeline đã ghi xong các bảng PostgreSQL.

Attempt queue và attendance result buffer là hai cấu trúc riêng: queue giữ từng lượt gửi cần xử lý; buffer giữ trạng thái tổng hợp theo `(sessionId, userId)` để finalization tạo attendance record cuối cùng.

### 3.2. Batching và phân vùng worker

| Công đoạn                              |      Cấu hình đã chọn | Ý nghĩa                                                                                   |
| ----------------------------------------- | -------------------------: | ------------------------------------------------------------------------------------------- |
| Attempt queue                             | Tối đa 250 attempt/batch | Kích thước lô Worker lấy để ghi các dữ liệu liên quan.                           |
| Roster / attendance-buffer initialization |    Tối đa 500 user/batch | Nạp roster và trạng thái mặc định; không ghi đè trạng thái đã cập nhật.     |
| Final attendance flush                    |  Tối đa 100 record/batch | Upsert attendance theo từng lô trong transaction.                                         |
| Worker polling                            |             Khoảng 250 ms | Khoảng poll queue trong cấu hình đã chọn.                                             |
| Worker replicas / shards                  |        1 Worker / 2 shards | Tách công việc theo session/shard; shard không thay thế idempotency hoặc đối soát. |

Ba batch `250 / 500 / 100` thuộc ba công đoạn khác nhau, không phải một tham số batch chung. Thay đổi `WORKER_SHARDS` cần drain queue và cập nhật đồng bộ API/Worker theo runbook.

### 3.3. Finalization, tính lặp an toàn và phục hồi

Khi session đến thời điểm finalize, quy trình đóng băng buffer Redis, lấy snapshot, rồi bulk upsert attendance vào PostgreSQL. Buffer chỉ được dọn sau khi DB commit thành công. Nếu có tích hợp webhook, outbox được tạo trong transaction và gửi sau commit. Ràng buộc duy nhất `(sessionId, userId)` cùng thao tác upsert hỗ trợ tránh attendance trùng khi chạy lại.

Reconciler quét các session cần xử lý theo chu kỳ khoảng 60 giây, dùng Redis lease để tránh nhiều tiến trình xử lý cùng session; lỗi được ghi log để lượt kế tiếp có thể thử lại. Đây là cơ chế phục hồi ứng dụng, không loại bỏ nhu cầu backup, giám sát, kiểm tra durability và diễn tập lỗi hạ tầng.

Trong cấu hình perf, Redis bật AOF với `appendfsync everysec`, RDB snapshot và `maxmemory-policy noeviction`. `noeviction` tránh âm thầm loại key khi đầy, nhưng khi chạm ngưỡng bộ nhớ, thao tác ghi có thể thất bại. Với `everysec`, dữ liệu mới chưa fsync có thể bị mất khi sự cố xảy ra trước lần đồng bộ kế tiếp. Cần theo dõi Redis memory, lỗi ghi, backlog và thời gian drain.

## 4. Giới hạn kết nối cơ sở dữ liệu

Cấu hình pool được chọn là `DB_POOL_MAX=2` cho API và `DB_POOL_MAX=3` cho Worker. Ngân sách được tính bảo thủ theo hai Prisma pool trên mỗi process, cộng tool pool và phần dự phòng quản trị:

```text
2 × ((3 API × 2) + (1 Worker × 3)) + 1 tool + 15 reserve = 34 connections
```

Với PostgreSQL `max_connections=100`, phần ngân sách ứng dụng ước tính là 34/100. Đây là phép sizing, không phải số lượng kết nối thực tế đang mở mọi lúc. Các phép đo trước đó ghi nhận đỉnh thực tế 7 connection trong workload được quan sát và không có lỗi `too many clients`; không nên suy rộng kết quả này thành đảm bảo khi tăng replicas hoặc đổi workload.

Benchmark pool cho thấy tier Small `2/3` được chọn vì đạt các gate của ma trận đo với ngân sách thấp nhất. Tier Medium `4/6` được giữ làm phương án rollback; tier Large `8/12` không đạt tính ổn định P95 trong ma trận đó. Chưa có bằng chứng đủ để cần thêm PgBouncer trong cấu hình hiện tại.

## 5. Bảo vệ khi quá tải

`BackpressureGuard` kiểm tra backlog của attempt queue; giá trị backlog được cache khoảng 500 ms để tránh truy vấn Redis lại trên từng request. Khi backlog **lớn hơn 2.000**, API từ chối check-in bằng HTTP `503 Service Unavailable`, mã `ATTENDANCE_SYSTEM_OVERLOADED` và `Retry-After: 5`. Client chỉ retry tối đa một lần khi mã lỗi và header hợp lệ.

Backpressure là cơ chế bảo vệ để tránh tiếp tục nhận tải khi Worker không theo kịp. Nó không làm tăng công suất xử lý và không chứng minh hệ thống có thể giữ một mức req/s vô hạn. Rate limiting theo account/device cũng áp dụng độc lập, nên kết quả benchmark cần xét fixture, policy và cấu hình route cụ thể.

## 6. Cấu hình benchmark và môi trường

### 6.1. Cấu hình laptop/local đang được dùng làm baseline

| Hạng mục           | Giá trị                                                                                           |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| Môi trường        | Docker Desktop trên laptop; perf stack có PostgreSQL/Redis volumes riêng với ứng dụng chính. |
| Host lúc chạy soak | Docker Desktop báo 12 CPU và khoảng 8.15 GiB RAM.                                                |
| Topology             | 3 API replicas, 1 Worker, Nginx.                                                                    |
| API / Worker pool    | 2 / 3; tool pool 1; dự phòng quản trị 15.                                                       |
| Worker               | 2 shards; polling khoảng 250 ms.                                                                   |
| Backpressure         | Ngưỡng backlog 2.000.                                                                             |
| Redis                | Standalone, AOF `everysec`, RDB snapshot, maxmemory 384 MiB, policy `noeviction`.               |
| PostgreSQL           | PostgreSQL 16; `pg_stat_statements` được bật trong perf stack.                                |
| Metrics              | Prometheus scrape riêng từng API replica và Worker; Grafana dashboard được provision.         |
| Soak đã đo        | Warm-up 40 req/s × 20 giây; tiếp theo 100 req/s × 1.800 giây; một repetition.                 |

Vì load generator chạy trên cùng laptop, phép đo bao gồm cạnh tranh CPU/RAM giữa k6 và stack. Kết quả không thể dùng như dự đoán trực tiếp cho một server Linux độc lập.

### 6.2. Phương án Linux-native cần nghiệm thu riêng

Repository có [docker-compose.perf.linux.yml](./docker-compose.perf.linux.yml) và hướng dẫn phát tải từ máy khác. Mục tiêu là chạy PostgreSQL, Redis, API, Worker và Nginx trên Docker Engine Linux; k6 chạy trên load generator độc lập để tránh tranh chấp tài nguyên trên máy đích.

Giá trị mặc định trong file Linux Compose là giới hạn tài nguyên tham khảo: API 4 CPU/4 GiB, PostgreSQL 4 CPU/4 GiB, Redis 2 CPU/1,5 GiB và Worker 2 CPU/2 GiB; Redis maxmemory 1 GiB. Đây là cấu hình chuẩn bị benchmark, không khẳng định đã chạy thực tế hay được chọn làm production sizing. Cần dùng secrets riêng, giới hạn firewall cho máy phát tải, thu thập metrics và đối soát sau flush. Hướng dẫn cụ thể nằm trong [perf README](./server/attendance/perf/README.md).

## 7. Kết quả thực nghiệm và cách diễn giải

### 7.1. Soak liên tục trên laptop

Run `20261208T052016398Z-20732` được ghi nhận với 3 API / 1 Worker, pool 2/3, 2 shards, backpressure 2.000 và 10 session fixture. Các artifact gốc nằm trong thư mục `runs/` trên worktree hiện tại và bị Git ignore; chúng có thể được xem tại máy này nhưng không được bảo đảm đi cùng bản clone/repository ở nơi khác.

| Chỉ số / gate                                     |                                                                                                Kết quả |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------: |
| Warm-up                                             |                                            40 req/s × 20 giây; 800 request gửi/hoàn tất/chấp nhận |
| Soak                                                |                                    100 req/s × 1.800 giây; 180.001 request gửi/hoàn tất/chấp nhận |
| HTTP/application failures / 503 / 502 / transport   |                                                                                            0 / 0 / 0 / 0 |
| Dropped iterations / duplicate / `tooManyClients` |                                                                                                0 / 0 / 0 |
| k6 P95 / P99                                        |                                                                                    10.592 ms / 25.753 ms |
| Kiểm tra flush chính thức                        |     Hết timeout 180 giây khi mới finalize 4/10 session; PostgreSQL có 88.540/180.100 attendance rows |
| Buffer khi timeout chính thức                     |                                                                                                  108.060 |
| Gate chính thức                                   | **FAIL** — `integrityReconciled=false`, `performancePassed=false`, `laptopSoakPassed=false` |
| Recheck sau khi Worker drain                        |    10/10 session, 180.100 rows, buffer/queue/pending/duplicate bằng 0; không thay đổi FAIL ban đầu |

Kết luận chính xác là request path hoàn thành tải với latency và lỗi HTTP như bảng, nhưng lượt soak **không đạt nghiệm thu end-to-end** vì verifier chính thức không thấy flush hoàn tất trong timeout. Recheck muộn cho thấy dữ liệu cuối cùng được đối soát đầy đủ, nhưng không hồi tố kết quả gate. Do chỉ có một repetition, tính ổn định P95 cũng chưa được đánh giá.

### 7.2. Tài nguyên trong lượt soak

Các đỉnh dưới đây là số đo container trên laptop, không phải sizing production:

| Service                    | Peak CPU |     Peak RAM |
| -------------------------- | -------: | -----------: |
| 3 API replicas, tổng hợp |  277.86% |    843.2 MiB |
| Worker                     |  126.08% |    426.5 MiB |
| PostgreSQL                 |   79.61% | 1,161.22 MiB |
| Redis                      |  101.18% |    363.2 MiB |

Redis sử dụng tối đa 363.2 MiB trên ngưỡng cấu hình 384 MiB, tức headroom trong phép đo này thấp. CPU phần trăm Docker có thể vượt 100% do sử dụng nhiều lõi. Cần theo dõi lại trên Linux-native với giới hạn tài nguyên rõ ràng.

### 7.3. Các mức tải khác đã ghi nhận

Các phép đo dưới đây thuộc các lượt/profile khác nhau; không gộp thành một cam kết throughput:

| Profile                        | Kết quả đã ghi nhận                                                              | Diễn giải                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Internal 150 req/s × 60 giây | Có các lượt đạt đối soát; P95 thay đổi đáng kể giữa một số lần lặp | Mức tham chiếu/pilot có điều kiện, tính lặp chưa đồng đều.                                     |
| 200 req/s × 300 giây         | Một ma trận có lượt 3 với 1.902 lỗi 503 và queue đỉnh 2.135                 | Không ổn định khi queue vượt ngưỡng backpressure.                                                   |
| 250 req/s × 300 giây         | Một profile không lỗi nhưng P95 không ổn định                                 | Không chứng minh năng lực duy trì 250 req/s ổn định.                                                |
| 300 req/s × 30 giây          | Burst có lỗi 503 và queue đỉnh 2.128                                             | Backpressure kích hoạt trong burst.                                                                       |
| 1.200 VU burst check-in        | 1.200/1.200 được chấp nhận, 0 lỗi HTTP; k6 P95 end-to-end khoảng 3.26 giây    | Đây là burst theo VU, không phải bài rate cố định 100 req/s; P95 vượt threshold của bài chạy. |

P95 trên k6 là thời gian đầu-cuối phía load generator. P95 histogram API/Prometheus chỉ đo thời gian xử lý phía server, nên hai số có thể khác đáng kể và không được dùng thay cho nhau. Panel Prometheus có dữ liệu cũng không đồng nghĩa toàn bộ pipeline đã flush và qua gate.

Tài liệu sizing benchmark hiện khuyến nghị `80–100 req/s` làm dải thận trọng cho pilot đơn máy, không phải SLA hoặc công suất đảm bảo. `150 req/s` là mức tham chiếu để bắt đầu có giám sát, không phải throughput production đã chứng nhận.

## 8. Quan sát vận hành

Các chỉ số cần xem cùng nhau:

- **HTTP:** request rate, P95/P99 theo route/status, `server_request_ms`, lỗi 503 Backpressure và lỗi 502/transport.
- **Event loop và CPU:** Event Loop delay/utilization, CPU, bộ nhớ/heap để phân biệt nghẽn xử lý Node.js với thời gian chờ phụ thuộc bên ngoài.
- **Redis:** memory so với maxmemory, latency, lỗi ghi, queue backlog/pending, trạng thái buffer và worker lease.
- **Worker:** attempt throughput, queue theo shard, thời gian batch/flush, restart và thời gian drain backlog.
- **PostgreSQL:** pool usage/wait, CPU/RAM, lock wait, query latency và số attendance rows sau finalize.
- **Tính toàn vẹn:** attempts được đối soát với history/audit/integrity, attendance, duplicates, pending/queue/backlog và buffer sau flush.

Histogram API thể hiện thời gian xử lý handler; histogram batch flush được ghi ở Worker. Panel có thể hiện “No data” khi route/worker chưa phát sinh observation trong cửa sổ truy vấn. Khi kiểm thử, cần tạo traffic trên endpoint đúng, xác nhận Prometheus scrape đúng từng replica và thực hiện verifier sau khi drain.

## 9. Redis HA và ranh giới kiến trúc

Runtime perf đang dùng Redis Standalone. Mã hỗ trợ kết nối Sentinel và repository có [docker-compose.ha.yml](./docker-compose.ha.yml) để mô phỏng một master, hai replica và ba Sentinel; cấu hình mẫu không đồng nghĩa đã diễn tập failover hoặc chứng minh RPO/RTO production.

Redis Cluster chưa được bật. Một số Lua script thao tác nhiều key có thể không tương thích trực tiếp với Cluster do yêu cầu các key nằm cùng slot (`CROSSSLOT`). Việc chuyển Cluster cần thiết kế lại key partitioning, script, client, migration và quy trình flush; không phải thay đổi chỉ bằng tăng replica Redis.

## 10. Khoảng trống và điều kiện nghiệm thu tiếp theo

Trước khi kết luận hạ tầng đạt yêu cầu production, cần:

1. Chạy benchmark Linux-native với load generator vật lý riêng và giới hạn CPU/RAM cố định.
2. Chạy lại continuous soak với verifier timeout phù hợp tốc độ drain; yêu cầu gate chính thức đối soát đủ attendance, attempt/history/audit/integrity và trạng thái Redis sau flush.
3. Lặp lại các profile để đo repeatability; báo cáo riêng latency API, latency đầu-cuối, throughput chấp nhận, tỷ lệ 503, queue peak và thời gian drain.
4. Đo headroom Redis ở tải mục tiêu, đặt cảnh báo trước maxmemory và kiểm tra hành vi khi Redis không thể ghi.
5. Diễn tập Worker restart/backlog recovery, Redis failover nếu dùng Sentinel, PostgreSQL backup/restore và quy trình rollback.
6. Hoàn tất kiểm chứng staging/thiết bị thật và quản lý secrets, TLS, firewall, giám sát và vận hành trước khi đưa ra kết luận production.

## 11. Mô hình công suất và nguyên tắc mở rộng

### 11.1. Quan hệ giữa lưu lượng vào và tốc độ xử lý

Ký hiệu:

- `λ`: tốc độ attempt được hoàn tất và đưa vào hàng đợi (attempt/giây).
- `μ`: tốc độ Worker thực sự persist và ACK attempt (attempt/giây).
- `Q`: số attempt đang đợi xử lý.
- `Qmax`: ngưỡng backpressure, mặc định hiện tại là 2.000.

Biến thiên backlog có thể diễn giải gần đúng như sau:

```text
Q(t + Δt) ≈ max(0, Q(t) + (λ - μ) × Δt)
```

Khi `λ <= μ`, Worker có thể giữ backlog ổn định hoặc drain về 0. Khi `λ > μ` kéo dài, queue tăng; nếu tốc độ chênh lệch tương đối ổn định, thời gian gần đúng để chạm ngưỡng là:

```text
time_to_backpressure ≈ (Qmax - Qcurrent) / (λ - μ)
```

Đây là mô hình giải thích, không phải dự báo năng lực đã đo. Thực tế còn phụ thuộc thời gian batch, phân phối session/shard, độ trễ DB, retry, CPU, network và thao tác Redis.

### 11.2. Scale-out theo tầng

| Thay đổi                  | Tác động dự kiến                                                                    | Giới hạn/cần đo                                                                                                                                    |
| --------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tăng API replicas          | Tăng khả năng nhận và xử lý request song song nếu API CPU/handler là nút thắt | Không tự tăng năng lực Worker hoặc DB; tổng PostgreSQL pool tăng theo số process; Redis vẫn là shared hot path                              |
| Tăng Worker replicas       | Có thể tăng drain rate khi worker CPU/batch là nút thắt                            | Cần lock/lease, shard, pool budget và đo DB capacity; thêm worker có thể làm tăng cạnh tranh pool/DB thay vì tăng throughput                |
| Tăng `WORKER_SHARDS`     | Chia session thành nhiều queue/lock độc lập hơn                                    | Không tự tạo worker capacity; mọi API/Worker cần cấu hình đồng nhất và đổi shard phải theo runbook để index được tái tạo an toàn |
| Tăng PostgreSQL pool       | Giảm chờ lấy connection nếu pool đang nghẽn                                        | Có thể làm DB quá tải hoặc vượt `max_connections`; chỉ tăng khi pool wait cao và DB còn headroom                                         |
| Tăng Redis memory          | Tạo thêm headroom cho queue/cache/buffer                                               | Không giải quyết giới hạn CPU/command throughput; cần đo key growth, memory fragmentation và durability                                        |
| Chuyển Redis sang Sentinel | Cải thiện khả năng phát hiện master lỗi và failover                              | Không tăng khả năng chia tải command như Redis Cluster; cần kiểm tra mất kết nối, độ trễ failover và dữ liệu chưa replicate          |

Tất cả mức scale ở trên là hướng thử nghiệm có điều kiện. Hệ thống hiện chưa có kết quả Linux-native lặp lại để xác nhận một cấu hình autoscaling hay công suất production cố định.

### 11.3. Ngân sách PostgreSQL khi scale

Prisma runtime hiện tạo hai pool độc lập trong mỗi process; vì vậy pool budget phải tính cả API, Worker, công cụ kiểm thử/di trú và các client quản trị:

```text
app_connections_max ≈ 2 × (API_replicas × API_pool_max
                         + Worker_replicas × Worker_pool_max)
                      + tool_pool_max
                      + admin_and_other_clients
```

Với cấu hình pilot 3 API, 1 Worker, API/Worker pool lần lượt 2/3, tool pool 1 và reserve 15:

```text
2 × ((3 × 2) + (1 × 3)) + 1 + 15 = 34
```

Đây là ngân sách bảo thủ theo cấu hình pool, không phải số connection luôn mở thực tế. Khi thay replica/pool, phải tính lại theo công thức và theo dõi các metric `total`, `idle`, `waiting` cùng thời gian acquire connection. Nếu PostgreSQL `max_connections` hoặc ngân sách ngoài ứng dụng thay đổi, các tier cũ không còn mặc nhiên an toàn.

### 11.4. Ngân sách Redis và durability

- Redis Standalone là một điểm xử lý chung cho cache, attempt queue, attendance buffer, lease và một số state bảo mật. Nhiều API replica không loại bỏ Redis khỏi critical path.
- `maxmemory-policy noeviction` tránh Redis âm thầm loại key khi đầy, nhưng không đảm bảo thao tác ghi vẫn thành công; memory exhaustion cần được phát hiện trước ngưỡng.
- AOF `appendfsync everysec` cùng RDB snapshot hỗ trợ phục hồi nhưng có cửa sổ dữ liệu gần nhất có thể mất khi host gặp sự cố. Vì vậy không được xem Redis persistence là thay thế PostgreSQL backup/restore.
- Nếu Redis unavailable, check-in phụ thuộc Redis không nên được coi là fail-open; các luồng cần cache/queue/buffer phải có cảnh báo và quy trình phục hồi rõ ràng.
- Redis Sentinel hỗ trợ discovery/failover master; replication bất đồng bộ có thể làm mất một phần write gần nhất khi failover. Phải đo và ghi nhận RPO/RTO thực tế bằng diễn tập.
- Redis Cluster chưa tương thích mặc định với các Lua script nhiều key nếu key không cùng hash slot. Không triển khai Cluster chỉ bằng cách thay endpoint hoặc tăng số node.

---

## 12. Ma trận trạng thái và tiêu chí nghiệm thu

### 12.1. Phân biệt các khái niệm kiểm thử

| Khái niệm              | Đo lường điều gì                                              | Không chứng minh điều gì                                                       |
| ------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `VU`                   | Số virtual user chạy đồng thời trong k6                        | Không tương đương trực tiếp với req/s                                      |
| Arrival rate (`req/s`) | Tốc độ iteration được lên lịch trong profile rate           | Không đảm bảo mọi request được chấp nhận hoặc hoàn thành               |
| HTTP success             | Request nhận response thành công theo định nghĩa script       | Không chứng minh attempt/history đã persist xong                                |
| API handler latency      | Thời gian xử lý phía server/handler                             | Không bao gồm toàn bộ network/client/proxy delay                                |
| k6 end-to-end latency    | Thời gian client quan sát từ lúc gửi đến lúc nhận response | Không chỉ ra một mình API là nút thắt                                        |
| Queue drained            | Attempt queue/pending đã được xử lý đến mức mong muốn    | Không chứng minh attendance đã finalize nếu session flush chưa chạy          |
| Session finalized        | Attendance đã được flush và session có `finalizedAt`       | Không chứng minh HA/backup restore/production security đã đạt                 |
| Build/unit/E2E pass      | Chất lượng code trong phạm vi test đã chạy                   | Không thay thế load test, thiết bị thật, failover hoặc nghiệm thu production |

### 12.2. Gate tối thiểu cho một lượt benchmark end-to-end

Một lượt benchmark chỉ được gọi là **đạt toàn pipeline** khi báo cáo cùng lúc có:

1. Manifest gồm commit/image digest, môi trường, topology, giới hạn CPU/RAM, pool sizes, shards, backpressure, profile và fixture.
2. Kết quả k6 có `sent`, `completed`, accepted, P50/P95/P99, HTTP errors, 503, transport errors và dropped iterations.
3. API và Worker metrics từ từng replica; thời gian lấy mẫu phải bao phủ toàn profile.
4. Queue/pending/buffer có số liệu trước tải, ngay sau tải và sau flush; không chỉ kiểm tra một thời điểm.
5. Đối soát AttendanceAttempt, AttendanceHistoryEvent, audit/integrity, AttendanceRecord, webhook outbox, duplicate và session finalized.
6. Không vượt pool/memory/CPU limits ngoài tiêu chí đã xác định; ghi rõ mọi cảnh báo hoặc retry.
7. Mọi điều kiện timeout và post-run recheck được báo cáo riêng. Recheck sau timeout không thay đổi verdict của gate ban đầu.
8. Ít nhất ba lần lặp cùng profile nếu muốn tuyên bố tính ổn định; lưu phân bố P95 qua các repetition, không chỉ chọn lượt tốt nhất.

### 12.3. Trạng thái hiện tại theo bằng chứng được mô tả

| Phạm vi                                         | Hiện trạng                                                                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Cấu trúc API/Worker/Redis/PostgreSQL và batch | Đã triển khai trong repository; hiệu năng phụ thuộc môi trường và chưa được đảm bảo chỉ từ cấu hình |
| Backpressure queue `> 2.000`                   | Đã có guard trả 503 và `Retry-After: 5`; cần đo tỷ lệ/độ ổn định khi tải liên tục                      |
| Pool PostgreSQL 2/3                              | Được chọn theo ma trận sizing local được mô tả; cần tính lại khi scale hoặc đổi DB                        |
| Laptop soak 100 req/s × 30 phút                | HTTP path không lỗi trong lượt được ghi nhận; gate flush chính thức FAIL do timeout                             |
| Recheck sau khi drain                            | Đã ghi nhận dữ liệu đầy đủ ở thời điểm kiểm tra sau; không hồi tố gate fail                              |
| Linux-native với load generator độc lập      | Compose và runbook đã có; chưa có bằng chứng đo/nghiệm thu được dẫn trong tài liệu này                   |
| Redis Sentinel                                   | Có Compose và hỗ trợ cấu hình; chưa có bằng chứng diễn tập failover/RPO/RTO                                   |
| SLA hoặc throughput production                  | Chưa xác lập/chưa được chứng nhận                                                                                |

---

## 13. Kết luận

Hệ thống hiện có mô hình chịu tải theo hướng tách API khỏi xử lý ghi bền vững: Nginx phân phối request đến ba API replicas; API xác minh và cập nhật trạng thái nóng trong Redis; Worker chia attempt theo hai shard, xử lý batch và PostgreSQL lưu dữ liệu bền vững. Attendance buffer được flush riêng theo lịch/reconciler. Pool nhỏ 2/3, batching, backpressure, idempotency, flush sau snapshot và reconciliation là các cơ chế chính để kiểm soát tải và phục hồi.

Trong lượt laptop soak 100 req/s × 30 phút được ghi nhận, request path có 0 lỗi HTTP và P95 k6 khoảng 10.592 ms, nhưng verifier chính thức timeout trước khi flush xong nên gate tổng thể **FAIL**. Recheck muộn thành công không thay đổi kết quả đó. Kết quả hiện có giúp xác định hướng tối ưu, nhưng chưa đủ cơ sở để tuyên bố đạt SLA, công suất production cố định hoặc nghiệm thu production.
