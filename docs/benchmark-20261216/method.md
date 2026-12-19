> Tài liệu lưu trữ. Cấu hình Compose đo tải nằm tại commit `359dffce0ced`. Chỉ chạy trong checkout riêng của phiên bản đó. Không chạy đo tải trên dữ liệu dùng chung.

# Giao thức so sánh ngày 16/12/2026

## Phiên bản

| Ký hiệu   | Nhánh                                                     | Ref được đo                                                                                                              |
| --------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| A · Phước | `2312718_PhamNguyenNgocPhuoc_Ke_Thua_He_Thong_Hoan_Chinh` | `origin` sau fetch, `cc11272086a7b418b509f567cd0fda9e4d788d22`, không có nhánh local cùng tên                            |
| B         | `standalone`                                              | Local `7ac5d2bf96fb3a53d7e0d850925ecc6712c6e51f`, hơn `origin/standalone` tại `e8dfe2c` 3 commit, không thiếu commit nào |

Chỉ đo mã đã commit. Thư mục làm việc có thay đổi chưa commit ở thiết bị, điểm danh, client và migration. Mã thử nghiệm được lấy bằng git archive nên không lẫn các thay đổi đó.

## Kiểm soát biến

- Docker Desktop Linux có 4 CPU và khoảng 5,8 GiB RAM. Một nhánh chạy tại một thời điểm, một tiến trình NestJS gồm cả tác vụ nền (A dùng APP_ROLE=all), tối đa 2 CPU, 2 GiB, DB_POOL_MAX=15 mỗi pool (A có hai pool với tổng trần 30, B một pool trần 15, chưa đo kết nối thực dùng), 4 luồng libuv, backlog 4.096. Đây là phép so sánh trên một máy nhỏ. A hỗ trợ tách API và worker, tài liệu pilot còn đề xuất 3 API và 1 worker. Chưa đo cấu hình đó.
- Mỗi lượt có project, mạng nội bộ và dữ liệu mới. PostgreSQL 16 Alpine tối đa 2 CPU, 2 GiB. Redis 7.4 Alpine tối đa 1 CPU, 512 MiB, maxmemory 384 MiB, noeviction, AOF everysec. Không mở cổng host. Các hạn mức dùng chung CPU vật lý với bộ phát tải và các dịch vụ có sẵn.
- Cùng bộ phát Node.js trong image A, tối đa 2 CPU và 2 GiB, cùng IP, HTTP keep-alive trực tiếp đến API. Không proxy, TLS, retry hay mạng di động. Một phiên mở, bán kính 100 m, tọa độ tâm 10/106, độ chính xác 10 m, mỗi người có JWT và thiết bị Android riêng đã được tin cậy. A tạo fixture trực tiếp ở PostgreSQL và Redis. B mở phiên qua API. Không tính thời gian chuẩn bị.
- Đo từ trước khi xin nonce đến khi nhận đủ phản hồi điểm danh. A gửi nonce, thiết bị tin cậy và token null theo đường miễn xác minh thiết bị tin cậy. B ký P-256 bằng khóa riêng của từng fixture, máy chủ kiểm chữ ký và tiêu thụ nonce, INTEGRITY_MODE mặc định off. Không có Google Play Integrity hoặc Apple App Attest thật. B tính cả chi phí ký trên máy phát tải. Kết quả phản ánh từng hợp đồng API, không tách riêng hiệu năng Fastify và Express.
- Một lượt đạt khi HTTP 200 (A) hoặc 201 (B), success=true và data.status=VALID. API đọc /v0/attendance-sessions/me cần 200 và success=true, chưa đối chiếu nội dung từng trường. Đếm riêng lỗi mỗi bước. Phân vị nearest-rank tính trên lượt thành công. ms là thời gian toàn đợt, spread là khoảng cách từ đầu đợt đến lần bắt đầu cuối, okPerSec là số thành công chia thời gian toàn đợt, không phải công suất duy trì.
- Bộ phát kiểm tra trùng user/device, tổng phản hồi, danh sách ID và tập người có mặt trong Redis. Sau mỗi bài tải lớn chạy thêm scripts/verify-load.ts của nhánh tương ứng. Lượt A mặc định có lỗi giới hạn dùng phép đối chiếu ID trực tiếp vì không thể kỳ vọng tất cả có mặt.

## Kịch bản

1. **Mặc định**. 300 tài khoản cùng IP xin challenge ngay sau khi chuẩn bị phiên rồi 300 người đọc danh sách phiên. Không sửa ứng dụng. Phản ánh NAT chung hoặc proxy gom IP. Các mạng có IP tách riêng có thể khác.
2. **Năng lực xử lý**. Để phân biệt hạn mức và khả năng xử lý, capacity.yaml chỉ thay mức 5 bằng 3.000 trong 60 giây trên route challenge của bản A trong container tạm. Có kiểm tra chỉ khớp một vị trí. Không đổi image gốc, mã repo, hạn mức đọc, các guard khác hay chế độ production. B giữ nguyên. Cả hai đều chạy đủ hai bước. Không áp dụng cấu hình thử này vào triển khai.
3. Dùng 2.550 người khác nhau mỗi phiên. Làm nóng 50, sau đó 1.000 người ở 200 lượt/giây trong 5 giây, 300 cùng lúc, 1.200 cùng lúc rồi 300 người đọc danh sách phiên. Nghỉ 1,5 giây giữa các đợt. Đây là tải ngắn, các đợt dùng chung cache trong một phiên. Thứ tự chính A–B–B–A–A–B.
4. **Kiểm tra lưu bền riêng**. Với -Flush, sau khi so Redis, khởi tạo Nest application context trong container API, gọi trực tiếp service chốt hai lần, so ID có mặt trong PostgreSQL sau mỗi lần và chạy verify-load sau chốt. Kiểm tra ghi lại an toàn, không kiểm tra thời gian đợi scheduler hoặc sự cố mất điện.

## Tái lập từ thư mục gốc với PowerShell 7 và Docker Desktop

Hai Dockerfile.perf dùng lockfile tương ứng. Digest base Node 24 bookworm slim đã đo là f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f (A) và 115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 (B). Tag Node của B, PostgreSQL và Redis có thể thay đổi theo thời gian.

```powershell
$dir = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
foreach ($rev in 'cc11272','7ac5d2b') {
  $src = New-Item -ItemType Directory -Path "$dir/$rev"
  git archive -o "$dir/$rev.tar" $rev server packages/shared package.json .npmrc pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json .dockerignore docker-compose.perf.yml
  tar -xf "$dir/$rev.tar" -C $src
}
docker build -t gpsbench16:a -f "$dir/cc11272/server/attendance/Dockerfile.perf" "$dir/cc11272"
docker build -t gpsbench16:b -f "$dir/7ac5d2b/server/Dockerfile.perf" "$dir/7ac5d2b"
./docs/benchmark-20261216/run.ps1
./docs/benchmark-20261216/run.ps1 -Cases b300,a300,a300,b300,b,acap -Flush
```

Mỗi lần chạy xóa riêng volume và container của project ngẫu nhiên vừa tạo. Image, cache build và thư mục giải nén dùng lại được. Chỉ dùng fixture thử nghiệm, không đưa thông tin đăng nhập thật vào mạng này.

## Kiểm tra bổ sung

API A chạy Node 24.23.0, B chạy 24.24.0 theo Dockerfile từng nhánh. Bộ phát luôn dùng Node 24.23.0. Hai phiên bản vá khác nhau là biến còn lại. Lượt thăm dò ban đầu khi build và lượt atest dùng token mô phỏng không được đưa vào dữ liệu chính. results.json lưu 14 lượt chính thức theo thứ tự chạy. a300, b300 là mặc định. acap và b là hai cấu hình đo năng lực. Hai lượt cuối dùng thêm -Flush.

Chạy Jest với NODE_ENV=test trên DB mới đã migrate, POSTGRES_RECOVERY_TEST_URL trỏ đến DB thử, REDIS_BUFFER_TEST_URL và REDIS_SCHEDULER_TEST_URL dùng DB Redis riêng số 3 và 4. B chạy pnpm test --runInBand .spec.ts. A chạy đoạn sau bằng node -e trong thư mục server/attendance của container, giữ nguyên source và cấu hình trên đĩa.

```js
const config = require('./package.json').jest;
config.transform[Object.keys(config.transform)[0]] = [
  'ts-jest',
  { isolatedModules: true },
];
require('jest').run(['--runInBand', '--config', JSON.stringify(config)]);
```
