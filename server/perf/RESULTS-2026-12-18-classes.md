# Standalone ngày 18/12/2026 · 60 lớp cùng điểm danh

Cả ba lượt đều có 3.000/3.000 sinh viên nhận VALID, không thử lại. Mỗi lượt có 60 giảng viên riêng, mỗi người tải danh sách 50 sinh viên của lớp mình 12 lần, cách nhau 5 giây. Cả 720 phản hồi đều đúng tập ID theo lớp. Sau khi phát tải, đọc lại từng lớp qua API và Redis, rồi chốt qua RecordsService hai lần. PostgreSQL khớp từng lớp ở cả hai lần, tổng cộng 3.000 dòng có mặt với 3.000 ID khác nhau mỗi lượt.

## Độ trễ p95 theo thao tác

Đơn vị ms. Hai lượt đều bắt đầu 50 sinh viên/giây trong 60 giây. Lượt dồn đầu giờ bắt đầu 1.500 sinh viên trong 15 giây đầu và 1.500 trong 45 giây sau. Thời gian toàn luồng tính từ lúc bắt đầu gửi yêu cầu của từng sinh viên đến lúc nhận VALID, gồm đăng nhập nếu cần.

| Thao tác | Đều, 300 đăng nhập | Đều, 900 đăng nhập | Dồn, 900 đăng nhập |
| --- | ---: | ---: | ---: |
| Đăng nhập | 52,88 | 54,68 | 196,61 |
| Tải phiên hiện tại | 5,49 | 6,14 | 65,17 |
| Xin challenge, ký và gửi điểm danh | 15,21 | 18,65 | 256,57 |
| Toàn luồng sinh viên | 63,41 | 68,65 | 366,88 |
| Giảng viên tải danh sách | 6,66 | 8,30 | 48,19 |

| Chỉ số | Đều, 300 | Đều, 900 | Dồn, 900 |
| --- | ---: | ---: | ---: |
| HTTP trong bài đo | 10.020 | 10.620 | 10.620 |
| Thời gian tới phản hồi cuối (giây) | 59,992 | 60,016 | 60,003 |
| Toàn luồng p99 (ms) | 70,72 | 81,33 | 582,11 |
| Toàn luồng tối đa (ms) | 223,36 | 165,68 | 710,39 |
| CPU API + PostgreSQL + Redis (CPU-giây) | 54,57 | 82,86 | 77,11 |
| RAM đỉnh ba dịch vụ (MiB) | 341,16 | 329,27 | 341,43 |

## Điều kiện và cách chạy lại

Một lần mỗi lịch phát. Dùng [standalone sau tối ưu JWT](RESULTS-2026-12-18.md), một API 2 CPU, PostgreSQL 0,75 CPU, Redis 0,5 CPU, tổng giới hạn 4 GiB. Bộ phát 1 CPU, 1 GiB cùng máy. Số đo tài nguyên gồm bước đọc lại API và Redis sau tải, không gồm khởi tạo và chốt. Mỗi lượt dùng mạng và dữ liệu Docker riêng.

Các lớp mở sẵn qua API. Sinh viên đăng nhập mới qua user/auth/login dùng bcrypt cost 10 và token vừa nhận. Số còn lại và giảng viên dùng token cấp trước. Mọi sinh viên gọi me?scope=current rồi xin challenge và ký P-256 bằng khóa thiết bị tin cậy riêng. Giảng viên gọi API chi tiết phiên, lệch nhau 80 ms. Chưa đo dựng giao diện, độ trễ mạng trường, lấy GPS thật, Google Play Integrity hay đăng nhập toàn trường. Cả ba lượt dưới hạn mức mặc định 1.000 đăng nhập/phút/IP.

Chạy từ gốc repo trong PowerShell với image bộ phát `gpsbench16:a` của [benchmark cũ](../../docs/benchmark-20261216/method.md). Lần đo này dùng image API `gpsbench:classes` từ `gpsbench18:verified` với script chuẩn bị nhiều lớp. Có thể build từ nguồn hiện tại bằng Dockerfile perf.

```powershell
docker build -f server/Dockerfile.perf -t gpsbench:classes .
& ./docs/benchmark-20261216/saturation/run.ps1 -Cases @('bclasses','bbusy','bpeak')
```
