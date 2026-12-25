---
theme: default
title: Hệ thống điểm danh theo vị trí
colorSchema: dark
fonts:
  sans: 'Be Vietnam Pro'
  mono: 'Fira Code'
transition: slide-left
layout: center
class: hero text-center
---

## Đồ án chuyên ngành

# Hệ thống điểm danh<br>dựa trên tín hiệu GPS

> Điểm danh đúng người, đúng nơi, đúng thời điểm

Nhóm 9 · Báo cáo cập nhật 25/12/2026

---
class: cards cols-2
---

## Nội dung

# Báo cáo và đánh giá

- Bài toán, mục tiêu và phạm vi
- Kiến trúc và quy trình điểm danh
- Hai thông báo phiên điểm danh
- Kết quả kiểm thử bảo mật và hiệu năng
- Hạn chế, kế hoạch hoàn thiện

### Nhóm thực hiện

- Phan Lê Xuân Mạnh · Backend và dữ liệu
- Mai Quý Phước · Admin Dashboard
- Phạm Nguyễn Ngọc Phước · Mobile
- GVHD: TS. Trần Nhật Quang

---

## Bối cảnh

# Vì sao cần số hóa điểm danh?

- Gọi tên hoặc ký giấy làm gián đoạn thời gian học.
- Khó xác minh người điểm danh có mặt tại địa điểm tổ chức.
- Dữ liệu rời rạc gây khó khăn khi tra cứu và tổng hợp.
- Lớp học và phiên điểm danh cần được quản lý tập trung, có phân quyền.

---
class: cards cols-2
---

## Mục tiêu

# Phạm vi hệ thống

### Mục tiêu

- Tạo và quản lý phiên điểm danh theo lớp, phòng và thời gian.
- Xác thực check-in dựa trên GPS và trạng thái thiết bị.
- Lưu lịch sử để truy vết các lần thử và kết quả xử lý.

### Phạm vi

- Admin Dashboard cho quản trị viên/người tổ chức.
- Mobile client cho người tham gia.
- Backend API, PostgreSQL, Redis.
- Không coi đánh giá local là chứng nhận vận hành production.

---
class: cards cols-3
---

## Người dùng

# Vai trò và chức năng

- **Admin:** Quản lý tài khoản, danh mục, phân quyền và thiết bị.
- **Organizer:** Quản lý lớp được phân công, tạo phiên và theo dõi kết quả.
- **Participant:** Xem phiên được phân bổ, check-in và xem lịch sử.

> Quyền truy cập được kiểm tra ở backend; giao diện client không thay thế kiểm soát quyền phía server.

---

## Kiến trúc

# Các thành phần chính

- **Admin Web:** React, Vite, TypeScript.
- **Mobile:** React Native, Expo.
- **Backend:** NestJS 11 chạy trên Fastify.
- **Dữ liệu:** PostgreSQL với Prisma; Redis cho cache và hàng đợi check-in.
- **Shared package:** kiểu dữ liệu và hợp đồng API dùng chung.
- **Vận hành:** Docker Compose cho môi trường phát triển và kiểm thử.

---

## Dữ liệu nghiệp vụ

# Phiên điểm danh và lịch sử

- `AttendanceSession`: tiêu đề, thời gian, trạng thái và cấu hình địa điểm.
- `AttendanceRecord`: trạng thái điểm danh hiện hành của từng người trong phiên.
- `AttendanceAttempt`: từng lần thử check-in, kết quả đánh giá và lý do.
- `AttendanceHistoryEvent` và audit log: dấu vết sự kiện nghiệp vụ.
- Session liên kết với lớp học phần, phòng, tòa nhà và ca học khi có cấu hình.

---

## Vòng đời

# Từ tạo phiên đến đóng phiên

1. Admin/organizer chọn lớp học phần và ca học hợp lệ.
2. Hệ thống lấy địa điểm, geofence và roster từ dữ liệu đã cấu hình.
3. Phiên chuyển trạng thái theo thời điểm mở/đóng.
4. Người tham gia nhận thông tin phiên, thực hiện check-in.
5. Hệ thống ghi nhận kết quả, lịch sử và tổng hợp trạng thái điểm danh.

**Lưu ý:** Luồng tạo phiên hiện tại dựa trên phòng/Building đã cấu hình; không phải nhập tọa độ tùy ý trong mọi trường hợp.

---

## Đánh giá check-in

# Không chỉ là “trong/ngoài bán kính”

- Backend kiểm tra JWT, trạng thái phiên, roster và giới hạn lượt thử.
- Tọa độ được so sánh với geofence; GPS accuracy được xem xét khi đánh giá.
- Kết quả có thể là **APPROVED**, **REVIEW** hoặc **REJECTED**.
- Trường hợp sát ranh giới hoặc tín hiệu chưa đủ tin cậy có thể được chuyển REVIEW.
- Cờ mock location do client gửi là một tín hiệu kiểm tra, không tự chứng minh GPS vật lý không thể bị giả mạo.

---

## Thông báo

# Cách thông báo được tạo và hiển thị

- Mobile kết hợp attendance history events từ API với trạng thái các phiên hiện tại.
- Thông báo được dựng trong ứng dụng; đây **không phải push notification** do server gửi.
- Badge chưa đọc được làm mới định kỳ 30 giây khi người dùng đã đăng nhập.
- Danh sách đã đọc/chưa đọc được lưu cục bộ bằng AsyncStorage theo người dùng.
- Chạm vào thông báo sẽ mở chi tiết phiên điểm danh.

---
class: cards cols-2
---

## Hai thông báo trọng tâm

# Có phiên điểm danh mới · Phiên đã mở

### 1. Phiên điểm danh mới

Sự kiện phân bổ phiên cho người tham gia (`SESSION_ASSIGNED`).

> “Bạn đã được phân vào lớp [tên phiên].”

### 2. Phiên điểm danh đến hạn

- Trạng thái `pending`: nhắc thời điểm mở phiên.
- Trạng thái `open`: báo phiên đã mở và có thể điểm danh.

> “Bạn có thể điểm danh môn [tên phiên] ngay bây giờ.”

---

## Đánh giá thông báo

# Điều đã có và điều chưa đo được

### Đã có trong mã nguồn

- Hai luồng chính: phiên mới được phân bổ và nhắc phiên đang/chuẩn bị mở.
- Lọc phiên còn trạng thái `pending`/`open` mà người dùng chưa điểm danh.
- Có bộ lọc đã đọc/chưa đọc, tìm kiếm và badge số lượng.

### Chưa có số liệu đánh giá

- Chưa có thống kê số thông báo được tạo, mở hoặc bỏ qua.
- Chưa đo độ trễ hiển thị hay tỷ lệ người dùng check-in sau nhắc nhở.
- Do không có push, cập nhật phụ thuộc lần tải dữ liệu và đồng bộ badge định kỳ.

---

## Kiểm thử bảo mật

# Kết quả unit test có thể xác nhận

**11 test suites · 79/79 tests đạt** trong 4 nhóm:

- OAuth/JWT: 19 tests.
- Device attestation và nonce: 14 tests.
- GPS/geofence: 20 tests.
- RBAC, check-in và replay: 26 tests.

> Đây là kết quả unit test và rà soát mã nguồn; không thay thế kiểm thử HTTP E2E, Google Play Integrity thực, hoặc thiết bị thật.

Nguồn: `docs/security-test-results.md` (16/12/2026).

---

## Kiểm thử tải

# Check-in trên Docker Desktop

Đo `rate.js` với 3 API replica, 1 worker, PostgreSQL và Redis; k6 chạy cùng Docker Desktop.

| Tải và thời gian | Thông lượng | HTTP p95 | HTTP lỗi |
|---|---:|---:|---:|
| 150 req/s · 30 giây | 150,02 req/s | 11,28 ms | 0 |
| 175 req/s · 60 giây | 175,02 req/s | 24,85 ms | 0 |
| 200 req/s · 60 giây | 199,67 req/s | 177,46 ms | 0 |
| 250 req/s · 30 giây | 233,50 req/s | 1,67 giây | 15,75% |

Nguồn: `server/attendance/perf/README.md`, kết quả 04/12/2026. 200 req/s đạt một lượt nhưng chưa đủ lặp để xác lập giới hạn an toàn.

---

## Mạng mô phỏng

# Độ trễ khi thêm RTT khoảng 100 ms

- 150 req/s trong 30 giây: p95 **117,73 ms**, không lỗi.
- 200 req/s trong 60 giây: p95 **118,74 ms**, không lỗi.
- 250 req/s trong 30 giây: p95 **118,61 ms**, không lỗi.
- Cả 5 lượt có shaping được ghi nhận: 0 HTTP errors, 0 dropped iterations.

**Phạm vi:** Mô phỏng mạng trong Docker, mỗi chiều 50 ms delay, 10 ms jitter, 0,25% packet loss. Đây không phải phép đo mạng Wi-Fi/4G thật hay SLA production.

---

## Toàn vẹn dữ liệu

# Đối soát lượt 200 req/s trong 60 giây

- **12.001** check-in attempts của **12.001** người dùng khác nhau.
- **24.002** history events, **24.002** audit logs.
- **12.001** device-integrity checks.
- Hàng đợi Redis về **0**; check-in database fallback bằng **0**.
- Roster có 12.100 người; 99 người không gửi request nên chưa điểm danh.

Các số liệu là kết quả của một lượt kiểm thử local đã ghi nhận; không đồng nghĩa toàn bộ người dùng đã điểm danh thành công.

---

## Kết quả và giới hạn

# Diễn giải đúng số liệu

### Kết quả

- Các lượt tải 150–175 req/s không lỗi; 200 req/s có một lượt 60 giây không lỗi.
- Kiểm thử mạng mô phỏng đạt ngưỡng p95 dưới 250 ms ở các lượt được nêu.
- Kiểm thử bảo mật unit đạt 79/79.

### Giới hạn

- Kết quả thay đổi theo cấu hình tài nguyên, replica và cách tạo tải.
- Một lượt local 250 req/s không shaping bị quá tải; không thể khẳng định công suất production.
- Google OAuth/Integrity thực, thiết bị vật lý và HTTP E2E còn cần kiểm thử riêng.

---

## Hướng hoàn thiện

# Ưu tiên sau đánh giá

1. Lặp benchmark 200 req/s trong 5–10 phút trên Linux native với load generator riêng.
2. Chạy E2E trên staging cho đăng nhập, RBAC, check-in và xử lý replay.
3. Kiểm thử Google Play Integrity và mock GPS trên thiết bị Android thật.
4. Bổ sung đo lường thông báo: số lần gửi/hiển thị, độ trễ, lượt mở và check-in sau nhắc.
5. Đánh giá nhu cầu push notification; nếu triển khai, bổ sung quyền riêng tư và xử lý token thiết bị.

---
layout: center
class: hero text-center
---

# Kết luận

GPS Attendance đã có luồng phiên điểm danh, check-in, lưu vết và hai thông báo phiên cốt lõi.

> Kết quả thử nghiệm cho thấy tiềm năng vận hành, đồng thời chỉ rõ các bước cần kiểm chứng trước khi kết luận về production.

## Cảm ơn · Q&A
