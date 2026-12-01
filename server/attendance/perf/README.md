# Cụm kiểm thử hiệu năng cục bộ (Local Performance Stack)

Stack này được cô lập hoàn toàn với `docker-compose.yml`: nó có dự án Compose riêng, các volume PostgreSQL/Redis riêng và image API riêng. PostgreSQL và Redis không mở cổng ra máy host; bộ cân bằng tải Nginx được gắn vào `127.0.0.1:3100`.

Chạy từ thư mục gốc của kho lưu trữ:

```powershell
docker compose -f docker-compose.perf.yml up --build -d --scale backend=3 load-balancer
docker compose -f docker-compose.perf.yml run --rm prepare
docker compose -f docker-compose.perf.yml up -d --scale backend=3 backend load-balancer
docker compose -f docker-compose.perf.yml run --rm --no-deps load
docker compose -f docker-compose.perf.yml run --rm --no-deps verify
docker compose -f docker-compose.perf.yml stats
```

Lệnh `prepare` tái sử dụng các tài khoản/người dùng có tiền tố `LOAD`, tạo phiên học mở và roster trong Redis, lên lịch flush cho từng phiên, rồi lưu token kiểm thử vào Docker volume riêng. Mặc định tạo một phiên; `LOAD_SESSIONS` cho phép chia sinh viên đều vào nhiều phiên (ví dụ 1.200 sinh viên, 20 phiên, 60 sinh viên/phiên). Số người dùng phải chia hết cho số phiên. Lệnh bỏ qua API tạo phiên/roster để phép đo tập trung vào hot path check-in; hãy kiểm thử riêng hai luồng chuẩn bị đó.

Các lượt thử điểm danh (attempt), kết quả xác thực integrity, sự kiện lịch sử (history) và nhật ký kiểm toán (audit) được lưu trữ bất đồng bộ bởi worker hỗ trợ Redis của từng API theo các lô idempotent. Lệnh `verify` đợi tối đa 180 giây (có thể cấu hình qua `VERIFY_TIMEOUT_MS`) để queue được ghi hết; với `VERIFY_PHASE=after-flush`, script cũng chờ buffer rỗng và đủ attendance records trong PostgreSQL.

Dữ liệu phiên và mốc định vị GPS mới nhất của giảng viên được đọc từ Redis trên hot path; bước tạo phiên sẽ nạp trước dữ liệu vào bộ nhớ đệm (cache), việc đóng hoặc hủy phiên sẽ làm mới cache, và mỗi lần giảng viên xác thực vị trí thành công mới sẽ cập nhật bản ghi cache tương ứng. Nginx perf dùng `worker_connections 4096`, upstream keepalive với tối đa 10.000 request mỗi kết nối và `proxy_buffering off` cho API JSON.

Bài kiểm thử mặc định khởi tạo chính xác 1.200 VUs, giữ mỗi VU ở rào chắn bắt đầu 2 giây, sau đó gửi một yêu cầu check-in cho mỗi VU để tạo burst đồng thời. Số lượng fixture và `LOAD_VUS` phải khớp nhau; với bài kiểm tra nhỏ hơn, đặt cả `LOAD_USERS` và `LOAD_VUS` cùng một giá trị. Khi fixture có nhiều hơn một phiên, k6 đồng thời chạy một trình duyệt giảng viên giả lập cho mỗi phiên; mỗi trình duyệt gọi endpoint trạng thái Redis sau mỗi 5 giây trong 60 giây. Endpoint chỉ đọc session context từ Redis cache và trạng thái từ Redis attendance buffer; cache miss trả HTTP 503 thay vì truy vấn PostgreSQL. Endpoint yêu cầu JWT cùng quyền sở hữu phiên. Các ngưỡng check-in là 0 yêu cầu HTTP thất bại, 100% kiểm tra thành công và p95 dưới 50 ms (`PERF_P95_MS` có thể cấu hình theo SLA đã thống nhất).

Với fixture một phiên, có thể bật thêm poller bằng `LECTURER_VUS` (mặc định 0); mỗi VU gọi live snapshot mỗi 5 giây trong 60 giây. Ví dụ sau kiểm tra 1.000 check-in cùng 10 poller và đặt ngưỡng latency trung gian 250 ms:

```powershell
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e LOAD_VUS=1000 `
  -e LECTURER_VUS=10 `
  -e P95_MS=250 `
  load
```

Kết quả k6 có metric riêng `lecturer_poll_duration_ms` để tách p95 polling khỏi p95 check-in. Mặc dù lệnh k6 gọi API trực tiếp, `SessionDetailPage` của dashboard cũng cần được kiểm tra trên browser; `getLiveSnapshot` dùng GET fresh để không bị cache GET 30 giây che các lần cập nhật 5 giây.

### Kịch bản mixed outcome, retry và lecturer review

Script `check-in-mixed.js` yêu cầu đúng một session và mô phỏng 75% vị trí hợp lệ, 15% vùng biên, 5% ngoài geofence và 5% mock GPS. Hai nhóm cuối gửi tổng cộng bốn check-in mỗi người; một poller organizer xác thực vị trí và duyệt một phần attempt `REVIEW`. `LOAD_VUS` phải bằng `LOAD_USERS`.

```powershell
docker compose -f docker-compose.perf.yml run --rm `
  -e LOAD_USERS=1000 `
  -e LOAD_SESSIONS=1 `
  -e LOAD_SESSION_MINUTES=2 `
  -e LOAD_REVIEW_WINDOW_SECONDS=15 `
  -e LOAD_SESSION_RADIUS=25 `
  -e LOAD_LECTURER_VALIDATION_RADIUS=25 `
  prepare
docker compose -f docker-compose.perf.yml up -d --scale backend=3 backend load-balancer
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

Để chạy kịch bản đa phiên 20 lớp × 60 sinh viên, đồng thời mô phỏng 20 trình duyệt giảng viên:

```powershell
docker compose -f docker-compose.perf.yml run --rm `
  -e LOAD_USERS=1200 `
  -e LOAD_SESSIONS=20 `
  -e LOAD_SESSION_MINUTES=2 `
  -e LOAD_REVIEW_WINDOW_SECONDS=10 `
  prepare
docker compose -f docker-compose.perf.yml up -d --scale backend=3 backend load-balancer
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
docker compose -f docker-compose.perf.yml up -d --scale backend=3 backend load-balancer
docker compose -f docker-compose.perf.yml run --rm --no-deps load
docker compose -f docker-compose.perf.yml run --rm --no-deps verify
docker compose -f docker-compose.perf.yml run --rm `
  -e VERIFY_PHASE=after-flush `
  --no-deps verify
```

Bước xác minh `before-flush` yêu cầu tất cả sinh viên phải có bản ghi `present` trong Redis và chưa có bản ghi nào trong PostgreSQL. Bước `after-flush` yêu cầu tất cả sinh viên phải có bản ghi `present` trong PostgreSQL, bộ đệm Redis rỗng và không có attendance record trùng `userId`. Mỗi lần chạy kiểm thử cần một lần gọi `prepare` mới. Override review window chỉ thay đổi thời điểm job của perf fixture; không thay đổi cửa sổ review 24 giờ của luồng tạo phiên thông thường.

Để kiểm tra trường hợp hai người dùng đồng thời dùng chung một thiết bị và hai yêu cầu đồng thời từ một người dùng, hãy chuẩn bị một fixture riêng với ít nhất ba người dùng, sau đó chạy:

```powershell
docker compose -f docker-compose.perf.yml run --rm -e LOAD_USERS=3 prepare
docker compose -f docker-compose.perf.yml up -d --scale backend=3 backend load-balancer
docker compose -f docker-compose.perf.yml run --rm --no-deps --entrypoint k6 load run /scripts/check-in-race.js
```

Tài nguyên mặc định là 2 CPU / 2 GB cho mỗi container API, 2 CPU / 2 GB cho PostgreSQL, và 1 CPU / 512 MB cho Redis. Có thể ghi đè bằng các biến môi trường: `PERF_API_CPUS`, `PERF_API_MEMORY`, `PERF_DB_CPUS`, `PERF_DB_MEMORY`, `PERF_REDIS_CPUS` và `PERF_REDIS_MEMORY`. Mỗi instance API mặc định có một pool kết nối PostgreSQL tối đa 15 kết nối; có thể ghi đè bằng `PERF_DB_POOL_MAX` nhưng cần đảm bảo tổng số kết nối trên tất cả replica API và các client khác không vượt quá giới hạn kết nối cấu hình của PostgreSQL.

Runtime Node.js nhận `UV_THREADPOOL_SIZE=64` theo mặc định trong perf compose để kiểm thử cấu hình được yêu cầu; biến này có thể ghi đè. Đây chưa phải bằng chứng rằng libuv thread pool là nút thắt hoặc giá trị 64 cải thiện p95; hãy so sánh cùng tải và cùng tài nguyên trước khi chọn cấu hình production.

API kiểm thử hiệu năng sử dụng `LOG_LEVEL=error` để các log info theo từng request không gây nghẽn I/O console trên hot path được đo lường; các lỗi vẫn được ghi nhận đầy đủ. Cần duy trì đủ dung lượng máy host cho k6 và Docker Desktop. Số lượng fixture kiểm thử có thể thay đổi bằng `LOAD_USERS`; thời lượng phiên học thay đổi bằng `LOAD_SESSION_MINUTES`.

Trên production, check-in được giới hạn ở 5 request/phút cho mỗi tài khoản và 5 request/phút cho mỗi cặp tài khoản/thiết bị; endpoint check-in không áp IP throttle để tránh chặn sinh viên dùng chung Wi-Fi. Các endpoint đăng nhập chưa xác thực vẫn giữ giới hạn theo IP/thiết bị.

API hiệu năng cô lập này kích hoạt tính năng bỏ qua giới hạn tần suất (rate-limit bypass) chỉ dành cho kiểm thử và sử dụng một token attestation kiểm thử cố định. API chỉ chấp nhận token đó khi `NODE_ENV=test`, `LOAD_TEST_MODE=true` và tên cơ sở dữ liệu chính xác là `gps_attendance_loadtest`; tuyệt đối không bật các cài đặt này trên môi trường sản xuất (production).

Dừng stack mà không xóa dữ liệu kiểm thử:

```powershell
docker compose -f docker-compose.perf.yml down
```

Các token được tạo chỉ tồn tại trong Docker volume `perf_data`. Hãy xem volume đó như các thông tin xác thực kiểm thử và không bao giờ sử dụng stack này chống lại một API công khai.
