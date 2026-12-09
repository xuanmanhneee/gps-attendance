# Runbook vận hành Pilot GPS Attendance

Quy trình triển khai cuốn chiếu, cấu hình chuẩn và hoàn tác chi tiết nằm trong [sổ tay Staging và rollback](./STAGING_ROLLOUT_AND_ROLLBACK.md).

## 1. Phạm vi và trách nhiệm

Áp dụng cho pilot giới hạn tại 1–2 khoa hoặc một số lớp học phần đã thống nhất. Trước ngày chạy, chỉ định:

- **Điều phối pilot:** liên hệ khoa, giảng viên, sinh viên và quyết định tạm dừng phiên.
- **Vận hành hệ thống:** theo dõi API, Redis, PostgreSQL, Grafana và xử lý sự cố.
- **Đầu mối dữ liệu:** đối soát kết quả, lưu bằng chứng và kiểm tra audit log.

Redis Sentinel giúp chuyển đổi master nhưng không thay thế backup. AOF `appendfsync everysec` vẫn có thể mất dữ liệu Redis mới ghi trong khoảng thời gian chưa flush xuống đĩa; PostgreSQL và backup đã kiểm chứng là căn cứ phục hồi dữ liệu bền vững.

## Chế độ vận hành Pilot trên máy trạm đơn (Single-Host Laptop Mode)

Chế độ này dành cho pilot và kiểm thử có API, Worker, PostgreSQL, Redis, giám sát và load generator chạy trên **một laptop cá nhân**; không cần máy chủ Linux hoặc phần cứng bổ sung. Load generator chia sẻ CPU/RAM với dịch vụ, vì vậy không chạy soak trong giờ học hoặc đồng thời với benchmark khác.

Ngưỡng vận hành khuyến nghị khi chạy đơn máy là **`80–100 req/s`** (tương đương **4.800–6.000 lượt điểm danh/phút** theo tốc độ nạp danh nghĩa). Đây là dải mục tiêu cần xác minh trên chính laptop, không phải cam kết năng lực; bắt đầu ở mức thấp và giảm tải nếu CPU/RAM, backlog hoặc độ trễ tăng không ổn định.

Giữ nguyên cấu hình vàng tiết kiệm tài nguyên đã tối ưu:

- API/Worker: **`3 API / 1 Worker`**.
- PostgreSQL pool: API **`2`**, Worker **`3`**.
- `WORKER_SHARDS=2` đồng nhất trên API và Worker.
- `ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD=2000`; không tắt hoặc nâng ngưỡng để che cảnh báo.

### Checklist laptop trước giờ mở lớp

- [ ] Cắm nguồn, tắt chế độ ngủ/tiết kiệm pin; đặt máy thoáng khí và bảo đảm đủ dung lượng trống.
- [ ] Đóng ứng dụng nền nặng; không chạy build, test, VM hoặc tác vụ đồng bộ lớn trong giờ học.
- [ ] Xác nhận Docker ổn định, cấu hình quota phù hợp và toàn bộ API, Worker, PostgreSQL, Redis cùng health checks đều sẵn sàng.
- [ ] Giới hạn Docker log rotation. Perf Compose local đặt `max-size=10m`, `max-file=3` bằng logging driver `local` (có hiệu lực khi tạo lại container); với Docker/Compose khác, xác nhận giới hạn tương đương đã có hiệu lực trước buổi học.
- [ ] Mở HTTPS tunnel được phê duyệt để thiết bị di động thật kết nối tới laptop; xác minh TLS và truy cập từ mạng di động. Chỉ expose ingress cần thiết, không expose PostgreSQL/Redis và không ghi token vào log.
- [ ] Kiểm tra cấu hình vàng, roster, địa điểm/tọa độ, phiên học và dashboard giám sát; chạy smoke test bằng thiết bị thật trước khi sinh viên check-in.
- [ ] Chỉ dùng Laptop Soak trên perf stack cô lập với database/Redis test riêng. Không dùng fixture hoặc token load-test với API/database đang phục vụ lớp; giữ `LOAD_TEST_MODE=false` trên pilot thật.

### Nghiệm thu Laptop Continuous Soak 30 phút

Trước khi mở pilot, có thể chạy một lượt kiểm tra liên tục: warm-up **`40 req/s × 20s`**, sau đó soak **`100 req/s × 1800s`**, flush/đối soát và cooldown **20s**. Kiểm tra kế hoạch mà không khởi động/dừng container:

```powershell
node scripts/run-perf-baseline.mjs --laptop-soak --dry-run
```

Chỉ thực thi khi perf stack healthy, không có lớp học hoặc benchmark khác dùng chung laptop:

```powershell
node scripts/run-perf-baseline.mjs --laptop-soak
```

Nghiệm thu tự động yêu cầu `0` lỗi ứng dụng/Backpressure `503`, `0` lỗi `502`/transport, `0` duplicate, backlog/pending sau flush bằng `0` và `0` lỗi `too many clients`. Runner ghi mẫu CPU/RAM Docker mỗi 10 giây cho API, Worker, PostgreSQL và Redis, cùng biểu đồ và đỉnh sử dụng tài nguyên. P95/P99 của một lượt là số đo quan sát; một lượt không chứng minh độ lặp P95. Nếu stack chưa healthy hoặc thiếu tài nguyên, hoãn soak và ghi rõ lý do/kết quả trong [báo cáo Laptop Soak](../runs/laptop-soak-30m-report.md), không tự ước lượng số liệu.

## 2. Trước khi mở phiên

### Cấu hình và khả năng phục hồi

- [ ] Xác nhận `ATTENDANCE_POLICY_PATH` trỏ tới file JSONC đã được duyệt, đọc được từ cả API và Worker. Ứng dụng kiểm tra policy lúc khởi động; sau khi thay đổi file, khởi động lại đồng bộ các process và xem log startup.
- [ ] So sánh `WORKER_SHARDS` trên mọi API và Worker. Giá trị phải giống nhau; không thay shard count khi còn process cũ đang chạy. Cấu hình đã chọn là `2`; chỉ rollback về `1` sau khi queue đã drain và API/Worker được dừng đồng bộ.
- [ ] Kiểm tra API, Worker, PostgreSQL, Redis/Sentinel và migrations ở trạng thái sẵn sàng; xác nhận Redis worker đang drain queue và không có lỗi kết nối lặp lại.
- [ ] Xác nhận backup PostgreSQL gần nhất đã tạo thành công, `pg_restore --list` đọc được archive và bản diễn tập restore gần nhất đạt.
- [ ] Nạp secrets từ secret manager, không từ file commit: JWT/QR secret, Play Integrity service credentials, Apple App Attest Root CA và App ID.
- [ ] Chạy `pnpm --filter @gps-attendance/attendance verify:attestation-env` trong môi trường staging. Với từng nền tảng cần nghiệm thu, hoàn tất checklist thiết bị thật trong [ATTESTATION_STAGING_CHECKLIST.md](./ATTESTATION_STAGING_CHECKLIST.md).

### Phiên, địa điểm và thiết bị

- [ ] Xác nhận lớp học phần, roster, thời gian mở/đóng phiên và phòng học đúng.
- [ ] Kiểm tra Building đã `verified` và tọa độ/radius phù hợp với địa điểm thực tế.
- [ ] Xác nhận giảng viên đăng nhập được, tạo phiên được và màn hình giám sát hiển thị roster.
- [ ] Kiểm tra app mobile staging trên Android/iOS thật; bật quyền Location/Camera cần thiết và cập nhật build đã được duyệt cho pilot.
- [ ] Gửi cho giảng viên đầu mối hỗ trợ và hướng dẫn báo lỗi gồm mã phiên, thời điểm và request ID; không gửi token, QR token hoặc dữ liệu bí mật qua nhóm chat.

## 3. Theo dõi khi phiên đang mở

Mở dashboard `GPS Attendance Operations` trong Grafana và theo dõi:

- `attendance_attempt_queue_backlog`: số attempt đang chờ Worker ghi xuống PostgreSQL.
- `attendance_batch_flush_duration_seconds`: độ trễ ghi batch.
- `attendance_http_request_duration_seconds`: latency HTTP theo route/status.
- `attendance_checkin_outcomes_total`: tốc độ và phân bố `VALID`, `REVIEW`, `REJECTED`.
- `gps_attendance_event_loop_delay_p95_seconds`, `gps_attendance_event_loop_delay_p99_seconds` và `gps_attendance_event_loop_utilization`.

Metrics được scrape theo từng API replica để không bỏ sót instance. Đọc xu hướng qua nhiều lần scrape, không kết luận từ một điểm dữ liệu đơn lẻ.

### Queue tăng hoặc xuất hiện HTTP 503

Mặc định, nếu queue vượt `ATTEMPT_QUEUE_BACKPRESSURE_THRESHOLD=2000`, check-in bị từ chối có chủ đích bằng `503 ATTENDANCE_SYSTEM_OVERLOADED` và `Retry-After: 5`. `/v0/health` chuyển `overloaded`; đây không đồng nghĩa dữ liệu hiện có đã mất.

1. Báo giảng viên pilot và yêu cầu sinh viên chờ ít nhất thời gian `Retry-After`; tránh refresh/retry liên tục.
2. Kiểm tra Worker còn hoạt động, log lỗi batch/Prisma, tình trạng PostgreSQL và Redis, cùng batch flush duration.
3. Nếu backlog vẫn tăng, tạm ngưng mở thêm phiên và giảm burst bằng cách cho lớp check-in theo nhóm nhỏ. Không tăng ngưỡng backpressure chỉ để bỏ qua cảnh báo.
4. Chỉ scale Worker theo kế hoạch đã kiểm thử. Nếu thay `WORKER_SHARDS`, dừng toàn bộ API và Worker, cập nhật cùng giá trị, triển khai đồng bộ rồi theo dõi shard backlog và lỗi ghi.
5. Sau khi queue giảm và health trở lại bình thường, cho giảng viên tiếp tục check-in. Đối soát các attempt bị trả 503 theo trạng thái client/server; không tự ghi nhận có mặt nếu chưa có bằng chứng nghiệp vụ.

## 4. Xử lý sự cố tại giảng đường

### GPS không ổn định trong phòng kín

1. Giảng viên xác nhận sinh viên đang ở đúng lớp và hiển thị QR động của chính phiên đang mở. Mã hết hạn sau **30 giây**; làm mới mã khi cần.
2. Sinh viên quét QR trong app và gửi lại check-in. Bảo đảm camera và quyền Location được cấp.
3. QR chỉ hỗ trợ một số trường hợp GPS `REVIEW` do sai số/vùng biên; QR không hợp thức hóa vị trí bị xác định ngoài geofence, mock location, device block hoặc attestation bị từ chối.
4. Nếu GPS vẫn không ổn định, ghi lại mã phiên, user, thời gian và request ID; giảng viên xử lý theo quy trình review hoặc sửa trạng thái có lý do. Không chia sẻ ảnh chụp QR/token ra ngoài lớp.

### Sửa trạng thái điểm danh

- Chỉ `admin`/`organizer` được phép dùng thao tác sửa trạng thái trên Dashboard/API. Route API tương ứng là `PATCH /v0/attendance-sessions/:sessionId/records/:userId/status`.
- Nhập lý do nghiệp vụ cụ thể, kiểm tra đúng phiên và sinh viên trước khi lưu. Thao tác ghi lịch sử/audit với actor, trạng thái cũ/mới và lý do (`ATTENDANCE_STATUS_OVERRIDDEN`).
- Nếu phiên đang chốt sổ hoặc API trả lỗi, không lặp thao tác bằng cách sửa trực tiếp database. Ghi nhận request ID và chuyển cho vận hành xử lý.

### Redis Sentinel failover

1. Kiểm tra trạng thái ba Sentinel và master được bầu; ví dụ trong cùng Docker network:

   ```sh
   redis-cli -h redis-sentinel-1 -p 26379 SENTINEL get-master-addr-by-name mymaster
   ```

2. Theo dõi log Redis/API/Worker trong lúc client reconnect. Không tự chạy `REPLICAOF` hoặc promote thủ công khi Sentinel còn đang bầu master.
3. Khi master mới ổn định, xác nhận API và Worker kết nối lại, queue backlog có xu hướng giảm và PostgreSQL tiếp tục nhận batch.
4. Nếu failover kéo dài hoặc dữ liệu queue có dấu hiệu thiếu, tạm dừng phiên mới, lưu log/metrics và báo người phụ trách. Đối soát PostgreSQL với lịch sử check-in trước khi cho pilot chạy tiếp.
5. Ghi lại thời điểm gián đoạn và ước lượng khoảng dữ liệu Redis có thể bị mất; không xem Sentinel là bản sao lưu độc lập.

## 5. Backup và đối soát cuối học kỳ

### Tạo backup và diễn tập restore

Trên máy quản trị Linux có `pg_dump`, `pg_restore` và `psql`, nạp kết nối từ secret manager bằng các biến `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, sau đó chạy:

```sh
bash scripts/backup-postgres.sh
```

Script tạo custom-format archive (`pg_dump -Fc`), xác minh bằng `pg_restore --list`, và xóa các file `gps-attendance-*.dump` cũ hơn 14 ngày **chỉ trong `BACKUP_DIR`**. Mặc định thư mục là `backups/postgres`; cấu hình thư mục lưu trữ hạn chế quyền truy cập và sao chép backup sang kho off-host được mã hóa theo chính sách của trường.

Workflow [db-backup-verify.yml](../.github/workflows/db-backup-verify.yml) chạy hàng tuần hoặc thủ công. Workflow này chỉ tạo database thử nghiệm tạm trong CI, rồi dump và restore để kiểm tra quy trình; **không** backup staging/production. Lịch backup dữ liệu thật phải được cấu hình trên hạ tầng vận hành và giám sát riêng.

Chỉ restore khi đã có phê duyệt và backup hiện trạng của database đích. Restore sẽ thay thế các object/data tương ứng trong archive; script bắt buộc xác nhận chính xác tên database:

```sh
# Nạp PGHOST/PGPORT/PGUSER/PGDATABASE và PGPASSWORD hoặc PGPASSFILE
# từ secret manager; không ghi credentials vào history hoặc log.
BACKUP_FILE=/secure/backups/gps-attendance-TIMESTAMP.dump \
RESTORE_CONFIRM=gps_attendance_staging \
bash scripts/restore-postgres.sh
```

Không thực hiện lệnh restore trên production chỉ để diễn tập. Diễn tập trong database cô lập có cùng major version PostgreSQL, kiểm tra số dòng và tính toàn vẹn nghiệp vụ trước khi xác nhận thành công.

### Đối soát dữ liệu

1. Đợi các phiên kết thúc review window và hoàn tất session flush. Kiểm tra attempt queue được drain; điều tra mọi attempt còn pending trước khi chốt báo cáo.
2. Tạo backup PostgreSQL đã xác minh và giữ một bản off-host theo chính sách lưu trữ.
3. So sánh roster với số bản ghi điểm danh theo từng phiên/trạng thái; rà soát `AttendanceAttempt`, lịch sử, audit override và danh sách `REVIEW` chưa xử lý.
4. Kiểm tra các sửa trạng thái có actor/lý do, rà soát record trùng hoặc thiếu, và đối chiếu ngoại lệ với biên bản của khoa.
5. Xuất báo cáo cuối kỳ theo quyền được cấp; lưu checksum, thời điểm backup, kết quả restore diễn tập và người nghiệm thu. Không đưa dữ liệu định danh sinh viên lên dashboard/log không được cấp quyền.
