# 3.000 sinh viên đăng nhập mới và điểm danh với Integrity mô phỏng

Mỗi lượt có 60 lớp, mỗi lớp 50 sinh viên và một giảng viên. Cả 3.000 sinh viên đăng nhập bằng mật khẩu qua API với bcrypt cost 10. Chỉ người đăng nhập thành công mới dùng JWT vừa nhận để đọc phiên hiện tại, đăng ký lại thiết bị đã tin cậy, xin challenge và gửi điểm danh. Mỗi giảng viên dùng token có sẵn và tải danh sách 12 lần. Không thử lại.

Chạy Docker cô lập với NODE_ENV=test và INTEGRITY_MODE=mock. Chữ ký P-256 và nonce được kiểm tra thật. MockIntegrityVerifier kiểm tra token thử khớp nonce, không gọi Google. Số đo không bao gồm thời gian xin token trên Android, giải mã qua Google, hạn ngạch dịch vụ, GPS và mạng trường.

## Thử lại đăng nhập trên 2 CPU

Bốn lượt cùng bản build, 3.000 tài khoản từ một IP mỗi lượt, phát đều 50 người/giây trong 60 giây. API giới hạn 2 CPU, PostgreSQL 0,75 CPU, Redis 0,5 CPU. Không giới hạn IP cho login, refresh và logout. Giữ bcrypt cost 10, 3 tác vụ so sánh mật khẩu đồng thời và 500 chỗ chờ. Chỉ đăng nhập được thử lại. Bộ phát dùng FetchHttpClient của mobile và dashboard. Ở lượt đối chứng, bộ phát bỏ header Retry-After khỏi phản hồi 503 trước khi đưa cho client. Lượt bật thử lại chờ ngẫu nhiên 2–5 giây, tối đa hai lần khi nhận 503 SERVICE_UNAVAILABLE kèm Retry-After.

| Thứ tự | Thử lại | HTTP đăng nhập | VALID trong 60 s | VALID cuối | Lỗi cuối 503 | p95 toàn luồng thành công | Phản hồi cuối |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Tắt | 3.000 | 1.773 | 2.279 | 721 | 18,44 s | 73,96 s |
| 2 | Bật | 4.134 | 2.086 | 2.754 | 246 | 20,09 s | 78,27 s |
| 3 | Bật | 4.274 | 2.042 | 2.707 | 293 | 20,28 s | 77,99 s |
| 4 | Tắt | 3.000 | 2.098 | 2.606 | 394 | 14,25 s | 73,62 s |

Trên 6.000 lượt mỗi nhóm, tỷ lệ hoàn tất cuối tăng từ 81,42% lên 91,02% (+9,60 điểm phần trăm), số lỗi cuối giảm từ 1.115 xuống 539. Trong 1.489 lượt sinh viên phải thử lại, 950 lượt cuối cùng nhận VALID. Số HTTP đăng nhập tăng 40,13%. Tỷ lệ hoàn tất đúng hạn từ 64,52% lên 68,80%, nhưng hai lượt đối chứng chênh nhau 325 người. Chưa có bằng chứng ổn định về tăng thông lượng trong một phút. Thời gian chờ tăng và cả hai lượt bật thử lại đều còn lỗi.

Mỗi lượt có 720 lần xem danh sách đúng lớp. Đã đối soát thành công các ID nhận VALID với nhật ký Integrity mô phỏng, Redis và hai lần chốt PostgreSQL. Các bài này không tạo tải refresh/logout. Xoay token, từ chối token cũ và thu hồi token được kiểm tra riêng qua E2E.

## Sau khi bỏ giới hạn IP cho đăng nhập, trước khi thêm thử lại

Cả 3.000 sinh viên dùng chung một IP. Không đặt biến nâng hạn mức. Giữ giới hạn theo username, bcrypt cost 10, hàng chờ bcrypt, giới hạn tải điểm danh và kiểm tra thiết bị. Refresh và logout vẫn giới hạn theo IP. Không có HTTP 429 ở cả ba lượt.

| Kịch bản | CPU API | Phát tải | VALID trước 60 giây | VALID cuối cùng | Lỗi đăng nhập | p95 đăng nhập | p95 toàn luồng | Phản hồi cuối |
| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: |
| bnat | 2 | 60 s | 2.057 | 2.561 | 439 HTTP 503 | 14.562 ms | 14.649 ms | 73,319 s |
| bdeadline | 4 | 59 s | 3.000 | 3.000 | 0 | 267 ms | 402 ms | 59,724 s |
| bcapacity | 4 | 60 s | 2.995 | 3.000 | 0 | 319 ms | 404 ms | 60,058 s |

Trên 2 CPU, API dùng 146,816 CPU-giây trong 73,67 giây đo và 504 sinh viên hoàn tất muộn. Ở lịch phát 60 giây, sinh viên cuối bắt đầu lúc 59,98 giây. P95 xem danh sách của giảng viên lần lượt là 370, 56 và 37 ms. Mỗi lượt có 720 lần xem đúng danh sách. Các ID thành công khớp nhật ký Integrity mô phỏng, Redis và hai lần chốt PostgreSQL theo từng lớp. Không thử lại khi lỗi.

## Kết quả trước khi bỏ giới hạn IP

Mỗi cấu hình chạy một lần từ một IP. Cột đúng hạn đếm phản hồi VALID đến trong 60 giây kể từ đầu bài. Cột cuối cùng gồm cả lượt đến muộn. P95 chỉ tính lượt thành công. Giới hạn CPU là trần của riêng API trên Docker Desktop có tổng cộng 4 CPU dùng chung với bộ phát, PostgreSQL và Redis.

| Kịch bản | Trần API | Hạn mức đăng nhập/IP/phút | Đúng hạn | Cuối cùng | Lỗi đăng nhập | p95 đăng nhập | p95 toàn luồng |
| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| bnat | 2 | 1.000 | 1.000 | 1.000 | 2.000 HTTP 429 | 7.904 ms | 7.969 ms |
| bintegrity | 2 | 3.000 | 2.120 | 2.625 | 375 HTTP 503 | 13.767 ms | 13.828 ms |
| bcapacity | 4 | 3.000 | 2.997 | 3.000 | 0 | 63 ms | 99 ms |
| bdeadline | 4 | 3.000 | 3.000 | 3.000 | 0 | 105 ms | 191 ms |

Ba lượt đầu phát đều 50 sinh viên/giây, sinh viên cuối bắt đầu theo lịch ở giây 59,98. Với trần API 2 CPU và hạn mức nâng trong Docker, API tiêu thụ 146,62 CPU-giây trong cửa sổ 73,47 giây. Có 505 người hoàn tất sau hạn, phản hồi cuối ở giây 73,256. P95 đăng nhập gần bằng toàn bộ thời gian xử lý. Hàng đợi bcrypt mặc định có 3 tác vụ chạy đồng thời, tối đa 500 chờ. Với trần 4 CPU, API dùng trung bình 2,69 CPU, phản hồi cuối ở giây 60,043.

Lượt bdeadline phát hết 3.000 sinh viên trong 59 giây, giữ hạn hoàn tất 60 giây. Cả luồng sinh viên và giảng viên kết thúc ở giây 59,724. P95 tải phiên là 11,77 ms, đăng ký lại thiết bị và điểm danh gộp là 60,51 ms, xem danh sách là 20,69 ms. RAM đỉnh ba dịch vụ là 346 MiB.

Ở cả bốn lượt, 720 lần đọc danh sách mỗi lượt đều đúng tập ID. Danh sách cuối theo từng lớp khớp Redis và PostgreSQL sau hai lần chốt. Tập ID có nhật ký CHECK_IN_VALID với integrity=valid khớp toàn bộ lượt thành công. Những người bị từ chối đăng nhập không đến bước Integrity.

## Chạy lại

Dùng bộ phát của [bài nhiều lớp](RESULTS-2026-12-18-classes.md). Kết quả cũ dùng bản có giới hạn IP và cấu hình thử trong bảng. Để chạy bản hiện tại từ gốc repo bằng PowerShell

```powershell
docker build -f server/Dockerfile.perf -t gpsbench:shared-ip .
$env:CLASSES_IMAGE='gpsbench:shared-ip'
& ./docs/benchmark-20261216/saturation/run.ps1 -Cases @('bnat','bdeadline','bcapacity')
& ./docs/benchmark-20261216/saturation/run.ps1 -Cases @('bcontrol','bretry','bretry','bcontrol')
```
