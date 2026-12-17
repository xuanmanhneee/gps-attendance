# Phương pháp đo tải 10.000 sinh viên

Ngày 16/12/2026, sau khi fetch origin, các bản được đo là A (Phước, cc11272), B (standalone, 7ac5d2b) và C (integration/lms, 2b7ae0f). Không dùng mã chưa commit. Mỗi lượt tạo mới mạng Docker nội bộ, volume, database, một phiên điểm danh và 10.000 tài khoản, chạy riêng từng bản. PostgreSQL 16, Redis 7.4 AOF everysec, noeviction. Giữ các bản build A/B của [lượt trước](../method.md), C build từ hai Dockerfile của nhánh tương ứng.

## Ngân sách hệ thống

| Phần                   |                    A |                    B |                    C |
| ---------------------- | -------------------: | -------------------: | -------------------: |
| NestJS                 |  1,4 CPU / 1.280 MiB |    2 CPU / 2.048 MiB |  1,4 CPU / 1.280 MiB |
| Worker tách tiến trình |    0,6 CPU / 768 MiB |            Trong API |            Trong API |
| Deno + SQLite          |                    — |                    — |    0,6 CPU / 768 MiB |
| PostgreSQL             | 0,75 CPU / 1.536 MiB |                như A |                như A |
| Redis                  |    0,5 CPU / 512 MiB |                như A |                như A |
| **Tổng giới hạn**      | **3,25 CPU / 4 GiB** | **3,25 CPU / 4 GiB** | **3,25 CPU / 4 GiB** |

Đính chính theo docs/STAGING_ROLLOUT_AND_ROLLBACK.md của A và mã khởi tạo Prisma. DB_POOL_MAX áp dụng cho từng pool. A có hai pool mỗi tiến trình nên tổng trần là 2 × 10 cho API + 2 × 5 cho worker = 30 kết nối PostgreSQL. B và C mỗi bản có trần 15. Chưa đo số kết nối thực dùng. Dùng một API mỗi bên. Cố định hạn mức từng container, không tự chuyển phần còn rảnh. Đây là lựa chọn phân bổ để so sánh trên cùng máy, chưa tối ưu riêng từng sản phẩm. Docker Desktop Linux 4 CPU và 5,79 GiB RAM. Bộ phát độc lập 1 CPU / 1 GiB không tính vào chi phí dịch vụ nhưng cùng chia sẻ tài nguyên vật lý với các dịch vụ khác có sẵn. Không triển khai reverse proxy, web tĩnh, Prometheus, Grafana, email bên ngoài hay thiết bị thật.

## Một lượt điểm danh

- Dùng prepare-load.ts của từng nhánh để dựng phiên và danh sách. Android, tọa độ 10/106, sai số 10 m, bán kính 100 m, 10.000 ID riêng, mỗi ID gửi một lần. Phiên đã sẵn sàng, người dùng đã có token. Đo hai HTTP request từ lúc xin challenge đến khi nhận đủ kết quả, không retry. GET/đăng nhập, GPS, đồng bộ roster, mở phiên, gửi mail, chốt sau giờ đóng nằm ngoài chi phí này.
- A chạy production, APP_ROLE api và worker riêng. Chỉ trong container đo, nâng hạn mức challenge từ 5 lên 15.000/60 giây do bộ phát dùng một IP. Giữ nguyên kiểm soát tải của hàng đợi. Dùng thiết bị trusted và nonce, token nhà cung cấp null. Không áp dụng kết quả này cho cấu hình NAT mặc định.
- B chạy production với nonce, ký P-256 ở bộ phát, kiểm chữ ký trên server. C có 10.000 tài khoản SQLite tương ứng, đăng nhập thật qua Deno trước khi đo, đi cả hai bước qua Deno → NestJS. Danh sách phiên ở Attendance được tạo sẵn, chưa mô phỏng cả 10.000 học viên ghi danh trên giao diện LMS. Challenge của C trả nonce rỗng theo cấu hình integrity mặc định. Không có Play Integrity/App Attest trực tuyến. Mỗi nhánh thực hiện mức xác thực và lưu vết khác nhau.
- Chỉ tính HTTP đúng hợp đồng (A 200, B/C 201), success=true và status=VALID. Đếm theo từng bước lỗi. Đối chiếu tập ID Redis với phản hồi thành công sau từng nấc. missing là số ID thành công nhưng thiếu trong Redis, extra là ID có mặt dù client không nhận VALID. Các số đối chiếu là lũy kế trong phiên. Không suy ra mất dữ liệu chỉ từ HTTP timeout.

## Thước đo

- Tải mở theo đồng hồ, mỗi người có thời điểm bắt đầu riêng. Khoảng phát thực đo là spreadMs. lag95 là độ trễ p95 so với lịch phát, gồm cả thời gian xếp lượt trên máy phát. peak là số luồng điểm danh chưa kết thúc cao nhất tại bộ phát. Burst khởi chạy 10.000 tác vụ không đợi và cho phép tới 10.000 socket, không có nghĩa tất cả gói tin tới máy chủ đúng cùng mili giây.
- okSec = số VALID / thời gian từ đầu đợt tới phản hồi cuối, tính cả lỗi và thời gian xả yêu cầu HTTP. p95 tính trên người thành công, tách riêng tỷ lệ thành công. Quy ước để tìm khoảng bão hòa là giữ ít nhất 95% tốc độ yêu cầu, ít nhất 99% VALID và p95 dưới 1.000 ms. Đây là ngưỡng đánh giá trong bài, không phải SLA. Khi lag95 đáng kể, số đo phản ánh cả giới hạn bộ phát. Nấc vài giây chưa chứng minh khả năng duy trì lâu dài.
- Trong từng container đọc cgroup v2 cpu.stat (usage_usec) và memory.current mỗi 250 ms. Tính chênh lệch CPU tại hai mẫu gần mốc đầu/cuối nhất, cộng mọi dịch vụ. RAM cộng các mẫu cùng thời điểm gần nhất, bao gồm cache của cgroup. RAM đỉnh là đỉnh lấy mẫu, có thể bỏ qua đỉnh ngắn. Có tính chi phí nhỏ của bộ lấy mẫu và dịch vụ nền, không trừ idle.
- Cửa sổ tài nguyên bắt đầu ngay trước đợt và kết thúc 2 giây sau phản hồi cuối hoặc muộn hơn nếu hàng đợi attempt của A chưa hết (kiểm tra 250 ms, tối đa 90 giây). drain bao gồm 2 giây này. CPU-giây/1.000 = tổng thời gian CPU × 1.000 / VALID. GiB-giây/1.000 = RAM trung bình tính bằng GiB × thời gian cửa sổ × 1.000 / VALID. Không chia RAM đỉnh cho số người. Đọc đối chiếu Redis và thử chốt tách riêng sau cửa sổ đo.

## Cách chạy lại

Dùng PowerShell 7 và Docker Desktop Linux. Tạo image gpsbench16:a và gpsbench16:b theo [hướng dẫn build hai commit](../method.md). Chạy tiếp từ gốc repo, các lệnh benchmark chạy nối tiếp. Mỗi lần tạo tài khoản giả từ seed trong mạng nội bộ. Không đặt thông tin đăng nhập thật vào fixture.

```powershell
$src = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
git archive -o "$src.tar" 2b7ae0f server demo/lms packages/shared package.json .npmrc pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json .dockerignore
tar -xf "$src.tar" -C $src
docker build -t gpsbench16:lms "$src/demo/lms"
docker build -t gpsbench16:c -f "$src/server/Dockerfile.perf" $src
./docs/benchmark-20261216/saturation/run.ps1 -Cases cramp,aramp,bramp
./docs/benchmark-20261216/saturation/run.ps1 -Cases bburst,aburst,cburst,aminute,cminute,bminute
./docs/benchmark-20261216/saturation/run.ps1 -Cases ahigh,chigh
```

- ramp dùng các nhóm 1.000, 1.500, 2.000, 2.500, 3.000 người tại 100, 250, 400, 625, 1.000 lượt/giây tương ứng. high dùng 1.000, 2.500, 3.000, 3.500 người tại 250, 1.000, 1.500, 2.200 lượt/giây. Nhóm đầu của mỗi lượt chạy với cache vừa khởi tạo. Giữa nấc có thời gian chờ và đọc đối chiếu, không coi là tải liên tục.
- minute phát 10.000 người trong 60 giây. Sau phép đo, gọi hai lần service chốt theo [flush.cjs](../flush.cjs) và so trực tiếp tập ID có mặt trong PostgreSQL với fixture. Ghi mã thoát FLUSH và chạy truy vấn SQL độc lập. Cách này không đo chi phí hay thời gian kích hoạt scheduler tự động. burst dùng 10.000 người cùng khởi chạy, không tự gửi lại lỗi.
- Mỗi cặp dòng JSON đầu ra của driver gồm số liệu HTTP và cgroup của cùng đợt. Kiểm tra đủ DONE và xem riêng FLUSH vì lỗi chốt được giữ để so sánh, không dừng các nhánh sau. Khi kết thúc script dọn container, mạng và volume từng project. Các image giữ lại để chạy lại.

Kiểm tra bổ sung sau các nấc ngắn, mỗi bản một phiên mới và 10.000 lượt liên tục. Đây là ba phép kiểm tra tại mức riêng của mỗi nhánh, không dùng để xếp hạng ở cùng tải.

```powershell
./docs/benchmark-20261216/saturation/run.ps1 -Cases cedge,bedge,aedge
```

edge đặt mục tiêu 1.000 lượt/giây cho C và A, 325 cho B theo khoảng đã quan sát. Với C còn thử chốt và đọc lại Redis để kiểm chứng lỗi giao dịch ở bài một phút. Kịch bản chạy một lần cho mỗi cặp phiên bản và lịch tải. results.json dùng mã a, b, c như đầu trang, kết hợp hai dòng của mỗi nấc, kèm kết quả đối chiếu chốt. Lần lượt chạy các lệnh theo thứ tự liệt kê. 10.000 là số người một phiên, không phải số lớp hay số tài khoản hoạt động xuyên suốt nhiều giờ.

Để thu hẹp khoảng bão hòa, chạy thêm một đợt 10.000 người không nghỉ ở 625 lượt/giây cho A/C và 250 cho B.

```powershell
./docs/benchmark-20261216/saturation/run.ps1 -Cases amid,bmid,cmid
```

Cuối cùng chạy mức 400 lượt/giây cho hai bản chưa đạt đủ tiêu chí ở 625 lượt/giây.

```powershell
./docs/benchmark-20261216/saturation/run.ps1 -Cases alower,clower
```
