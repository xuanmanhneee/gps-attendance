# Đăng nhập, điểm danh và xem báo cáo cùng lúc

Kịch bản `banalytics` phát 50 người/giây trong 60 giây, chia đều 60 lớp.
Mỗi người đăng nhập mới với bcrypt cost 10, đọc phiên rồi điểm danh.
Client thử lại tối đa hai lần khi nhận 503 kèm Retry-After.
Mỗi giảng viên đọc danh sách 12 lần, mỗi lần kèm một truy vấn
`scope: 'all'` lọc theo mã phiên và một mã người dùng trong lớp.
Mỗi báo cáo phải có đúng một lượt có mặt hoặc chưa điểm danh.

PostgreSQL dùng tối đa 0,75 CPU, Redis 0,5 CPU. API có 15 kết nối DB,
3 suất xác thực và 500 chỗ chờ. Integrity dùng mock với nonce và chữ ký
P-256 thật. Các phân vị chỉ tính yêu cầu thành công. RAM đỉnh gồm API,
PostgreSQL và Redis. Bài đo không bao gồm Google Play hay mạng di động.

## Kết quả

| API | VALID trong 60 s | VALID cuối | 503 đăng nhập cuối | p95 đăng nhập | p95 điểm danh | p95 báo cáo | RAM đỉnh |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 CPU lần 1 | 2.039 | 2.713 | 287 | 20.539 ms | 144,59 ms | 79,77 ms | 416 MiB |
| 2 CPU lần 2 | 1.899 | 2.579 | 421 | 21.812 ms | 190,01 ms | 99,46 ms | 366 MiB |
| 4 CPU | 2.916 | 3.000 | 0 | 1.782 ms | 76,61 ms | 40,86 ms | 337 MiB |

Ở lần đầu, 768 người thử lại và 481 người trong nhóm này hoàn tất.
Lần hai có 914 người thử lại, 493 người hoàn tất. Từ lượt thứ hai,
bộ phát kiểm tra thêm khóa đếm đăng nhập sai của cả 3.000 tài khoản
trước khi hết cửa sổ 300 giây. Cả hai lượt có kiểm tra đều không còn
khóa nào, kể cả nhóm 421 người bị từ chối do quá tải.

Với 4 CPU, không ai phải thử lại. Người cuối hoàn tất ở giây 61,53.
Cả ba lượt đều đạt 720/720 báo cáo và 720/720 lần đọc danh sách.
Tập ID thành công khớp Redis, nhật ký Integrity và PostgreSQL sau hai
lần chốt mỗi lượt. Các lượt đăng nhập thất bại được ghi vắng khi chốt.
Chỉ đo báo cáo một người trong lớp 50 người, chưa đo truy vấn toàn trường
hay chi phí phân trang sâu.

## Chạy lại

Từ gốc repo, dùng PowerShell với Docker Desktop. Script tạo project riêng
cho mỗi lượt và dọn volume khi kết thúc.

```powershell
docker build -f server/Dockerfile.perf -t gpsbench:analytics-recheck18 .
$env:CLASSES_IMAGE='gpsbench:analytics-recheck18'
$run = Resolve-Path ./docs/benchmark-20261216/saturation/run.ps1
& $run -Cases banalytics -AnalyticsCpu 2
& $run -Cases banalytics -AnalyticsCpu 4
```

Các lượt dưới đây dùng bản biên dịch bằng `pnpm build` trên Windows,
đóng gói server/dist và packages/shared/dist với dependencies Linux
từ image `gpsbench:retry` vì Docker Desktop mất kết nối khi biên dịch.
