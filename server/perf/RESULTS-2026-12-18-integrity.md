# 3.000 sinh viên đăng nhập mới và điểm danh với Integrity mô phỏng

Mỗi lượt có 60 lớp, mỗi lớp 50 sinh viên và một giảng viên. Cả 3.000 sinh viên đăng nhập bằng mật khẩu qua API với bcrypt cost 10. Chỉ người đăng nhập thành công mới dùng JWT vừa nhận để đọc phiên hiện tại, đăng ký lại thiết bị đã tin cậy, xin challenge và gửi điểm danh. Mỗi giảng viên dùng token có sẵn và tải danh sách 12 lần. Không thử lại.

Chạy Docker cô lập với NODE_ENV=test và INTEGRITY_MODE=mock. Chữ ký P-256 và nonce được kiểm tra thật. MockIntegrityVerifier kiểm tra token thử khớp nonce, không gọi Google. Số đo không bao gồm thời gian xin token trên Android, giải mã qua Google, hạn ngạch dịch vụ, GPS và mạng trường.

## Kết quả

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

Dùng các image của [bài nhiều lớp](RESULTS-2026-12-18-classes.md). Chỉ thay cấu hình trong Docker thử. Từ gốc repo chạy PowerShell

```powershell
& ./docs/benchmark-20261216/saturation/run.ps1 -Cases @('bnat','bintegrity','bcapacity','bdeadline')
```
