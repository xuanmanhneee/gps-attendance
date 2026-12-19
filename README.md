# GPS Attendance System

[API v2 và phân quyền](docs/integration/permissions-v2.md) · [Nghiệm thu](plans/perm-06.md) · [Kiến trúc](docs/architecture.md) ·
[Quy ước code](docs/conventions/)

Hệ thống điểm danh tự động sử dụng định vị GPS thời gian thực, kết hợp các cơ chế chống gian lận (giả mạo vị trí, trùng thiết bị) và kiến trúc đảm bảo chịu tải khi nhiều sinh viên điểm danh cùng lúc.

## Mục tiêu

- Cho phép sinh viên điểm danh bằng ứng dụng di động dựa trên vị trí GPS thực tế.
- Phát hiện và ngăn chặn các hành vi gian lận phổ biến:
  - **Giả mạo vị trí (location spoofing / mock location)**
  - **Trùng thiết bị** — một thiết bị được dùng để điểm danh hộ nhiều tài khoản
- Đảm bảo hệ thống hoạt động ổn định khi có lượng lớn yêu cầu điểm danh đến cùng lúc (đầu giờ học, đầu sự kiện).

> Lưu ý: hệ thống không hướng đến việc chặn tuyệt đối mọi hình thức gian lận, mà tập trung chặn các kịch bản phổ biến, nâng cao chi phí gian lận ở mức hợp lý cho một hệ thống quy mô trường học.

## Cấu trúc repo

```
gps-attendance/
├── server/                        # Backend API (NestJS) — @gps-attendance/attendance
├── demo/
│   └── lms/                       # Workspace LMS demo
│       ├── src/                   # API Deno + SQLite
│       ├── mobile-client/         # Expo / React Native
│       └── lms-web/               # React + Vite
├── client/
│   ├── admin-dashboard/           # Dashboard điểm danh
│   └── mobile-client/             # App điểm danh standalone
└── packages/
    ├── attendance-client/         # Client framework-agnostic cho luồng điểm danh mobile
    └── shared/                    # Type/DTO dùng chung giữa server, admin, mobile — @gps-attendance/shared
```

Attendance và LMS dùng hai workspace pnpm độc lập, mỗi workspace có lockfile riêng.

## Công nghệ sử dụng

| Thành phần      | Công nghệ                          |
| --------------- | ---------------------------------- |
| Backend         | NestJS + Prisma ORM 7 (PostgreSQL) |
| Admin Dashboard | React + Vite + TypeScript          |
| Mobile Client   | Expo SDK 54 (React Native)         |
| Package manager | pnpm workspace                     |

## Yêu cầu môi trường

- **Node.js** >= 20.x (khuyến nghị dùng qua [nvm](https://github.com/nvm-sh/nvm))
- **pnpm** — bật qua corepack (đã có sẵn từ Node 16.13+):
  ```bash
  corepack enable
  ```
  Repo đã pin sẵn version pnpm trong `package.json` (`packageManager`), corepack sẽ tự dùng đúng version, không cần cài thủ công.
- App **Expo Go** trên điện thoại (Android/iOS) để chạy thử `mobile-client` mà không cần build native
  > Dự án đang dùng **Expo SDK 54** để đảm bảo tương thích với bản Expo Go hiện có trên CH Play/App Store. Nếu bản Expo Go trên máy bạn không khớp SDK, vào store cập nhật Expo Go lên bản mới nhất hoặc kiểm tra lại version SDK của project trong `demo/lms/mobile-client/package.json`.
  > Play Integrity thật cần bản Android build bằng package/signing của dự án và đã liên kết Play Console; Expo Go chỉ phù hợp để chạy các phần còn lại của app.
- **Docker** — bắt buộc để chạy PostgreSQL cho `server`.

## Cài đặt

Chạy các lệnh sau tại thư mục gốc. Chỉ cần cài workspace thứ hai khi chạy web hoặc mobile của LMS.

```bash
git clone https://github.com/xuanmanhneee/gps-attendance.git
cd gps-attendance
pnpm install
pnpm build:shared
pnpm -C demo/lms install  # tùy chọn
```

`pnpm install` sẽ tự động chạy `prisma generate` cho `server` (qua script `postinstall`) — không cần chạy thủ công.

## Database (PostgreSQL + Prisma)

`server` dùng PostgreSQL, chạy qua Docker, và Prisma ORM 7 để quản lý schema/migration.

### 1. Cấu hình biến môi trường

Copy file mẫu và điền giá trị thật:

```bash
cd server
cp .env.example .env
```

Đảm bảo `.env` có dòng `DATABASE_URL`, ví dụ:

```
DATABASE_URL="postgresql://user:password@localhost:5432/gps_attendance"
```

### 2. Khởi động Postgres qua Docker

```bash
docker compose -p gps-attendance-standalone -f docker-compose.yml up -d postgres redis
```

Kiểm tra container đã chạy: `docker ps`.

### 3. Chạy migration

```bash
pnpm --filter @gps-attendance/attendance prisma migrate dev
```

Trên DB sạch chạy `pnpm -C server exec prisma generate`, `pnpm -C server exec prisma migrate deploy` và `pnpm -C server exec prisma db seed`. Seed gán quyền trực tiếp cho từng người dùng. Xem [API quản lý quyền và S2S](docs/integration/permissions-v2.md).

Migration `20261221000000_direct_permissions` chuyển quyền của tài khoản hiện có sang User trước khi bỏ bảng nhóm. Nguồn S2S cần cấp quyền cho từng mã người dùng trước khi gọi nghiệp vụ.

Migration `20261220000000_internal_roles` xóa dữ liệu quyền và schema của adapter cũ. Dùng DB Attendance mới cùng seed, không chạy nâng cấp tại chỗ nếu cần giữ dữ liệu.

### 4. (Tuỳ chọn) Xem dữ liệu trực quan

```bash
pnpm --filter @gps-attendance/attendance prisma studio
```

> **Lưu ý cấu hình Prisma:** project dùng generator `prisma-client` với `moduleFormat = "cjs"` (trong `server/prisma/schema.prisma`) vì NestJS build theo CommonJS, không phải ESM. Đây là chủ đích — nhiều tutorial Prisma 7 trên mạng hướng dẫn theo ESM mặc định, **không áp dụng cho project này**. Code sinh ra nằm ở `server/src/prisma/generated/` (đã `.gitignore`, không commit), và biến kết nối `DATABASE_URL` được đọc qua `server/prisma.config.ts`, không nằm trong `schema.prisma`.

## Cổng cho tunnel

Khi tunnel chạy trên cùng máy với các dịch vụ, dùng bảng sau để trỏ từng
subdomain về đúng cổng trên máy chủ. Các cổng này khớp với nhánh `feature/lms-ui`.

| Dịch vụ | Subdomain | Đích tunnel |
| --- | --- | --- |
| Attendance API | `gps-api.imxuanmanh.io.vn` | `http://127.0.0.1:38000` |
| Attendance Dashboard | `gps.imxuanmanh.io.vn` | `http://127.0.0.1:38081` |
| LMS API | `lms-api.imxuanmanh.io.vn` | `http://127.0.0.1:38100` |
| LMS Web | `lms.imxuanmanh.io.vn` | `http://127.0.0.1:38082` |

API và dashboard chạy riêng. Dùng `PORT=38000` và
`CORS_ORIGINS` như trong `server/.env.example`. Đặt `EXPO_PUBLIC_API_URL` của
mobile và `VITE_API_BASE_URL` của Dashboard thành `https://gps-api.imxuanmanh.io.vn`.
Khi đổi URL, build lại APK. Nếu chạy trực tiếp trên máy có tunnel, khởi động
PostgreSQL và Redis theo mục 2 ở trên. Nếu đã có container cũ, dùng
`docker start gps-attendance-standalone-postgres-1 gps-attendance-standalone-redis-1`
để giữ nguyên volume và cấu hình cổng loopback.

## Chạy project

### Chạy hai backend bằng Docker

Lệnh sau build và chạy PostgreSQL, Redis, Attendance và LMS; migration
Attendance được áp dụng tự động khi container khởi động:

```bash
docker compose up --build -d
docker compose ps
```

- Attendance API tại `http://localhost:38000`, kiểm tra kết nối tại `/health`.
- Dashboard tại `http://localhost:38081`.
- LMS API tại `http://localhost:38100`.

Compose chạy Attendance ở chế độ production. Đặt `ENABLE_SWAGGER=true` nếu
cần xem `http://localhost:38000/api-docs` khi demo. Nếu không đặt `JWT_SECRET`,
container demo tạo khóa ngẫu nhiên mỗi lần khởi động nên access token cũ
hết hiệu lực. Để giữ khóa qua các lần khởi động, đặt `JWT_SECRET` ngẫu nhiên
dài ít nhất 32 ký tự. Đăng ký khóa tích hợp trong database Attendance. Chỉ cấu hình khóa thô cho backend LMS. Xem [cách dùng chung Attendance và dashboard](demo/lms/README.md).
Dữ liệu PostgreSQL, Redis và SQLite LMS nằm trong named volume nên vẫn
còn sau `docker compose down`.

```bash
docker compose logs -f attendance lms
docker compose down
```

Attendance seed không chạy tự động vì seed hiện không idempotent. LMS tự seed
SQLite khi khởi động và có thể sync sang Attendance qua hostname `attendance`.

Sau khi cài xong (và đã setup Database ở trên với `server`), chạy từng project bằng script ở root:

### 1. Server (NestJS)

```bash
pnpm dev:attendance
```

Với `server/.env` như trên, API chạy tại `http://127.0.0.1:38000`. Lệnh này tự build `shared` trước khi khởi động.

### 2. Admin Dashboard (React)

```bash
pnpm dev:admin
```

Dashboard chạy tại `http://127.0.0.1:38081`. Vite báo lỗi nếu cổng này đã được dùng.

### 3. Mobile Client (Expo)

Khởi động Attendance và LMS trước; mobile gọi API qua LMS tại cổng `38100` theo `demo/lms/.env.example`.

```bash
pnpm dev:mobile
```

Quét mã QR hiện trên terminal bằng app **Expo Go** để chạy thử trên điện thoại thật (khuyến nghị dùng thiết bị thật thay vì emulator, vì tính năng GPS/anti-spoofing cần thiết bị thật để hoạt động và kiểm thử chính xác).

> Nếu điện thoại và máy tính không cùng mạng WiFi, dùng `expo start --tunnel` (chạy trong `demo/lms/mobile-client`), hoặc kết nối qua USB bằng `adb reverse tcp:8081 tcp:8081`.

### 4. LMS demo (integration)

Sau khi đăng ký khóa trong Attendance và cấu hình INTEGRATION_API_KEY cùng ATTENDANCE_INTEGRATION_URL cho backend LMS theo [hướng dẫn](demo/lms/README.md):

```bash
pnpm dev:lms
pnpm dev:lms-web
```

Với cấu hình mẫu, API chạy tại `http://localhost:38100`, web tại `http://localhost:38082`.
Chi tiết luồng demo nằm trong `demo/lms/README.md`.

## Build & dọn cache

```bash
pnpm build          # build shared, server, admin-dashboard
pnpm clean           # dọn cache/output khi gặp lỗi build lạ
```

### Lưu ý khi sửa `packages/shared`

Server dùng bản đã build sẵn (`dist/`) của `shared`, không đọc trực tiếp file `.ts` nguồn. Nếu sửa `shared` trong lúc `server` đang chạy dev, mở thêm terminal chạy:

```bash
pnpm dev:attendance
```

để tự động build lại mỗi khi lưu file. (Admin dashboard và mobile không cần bước này — 2 project đó dùng bundler nên đọc thẳng file `.ts` nguồn, thay đổi có hiệu lực ngay khi lưu.)

## Cách hoạt động (tổng quan)

1. Giảng viên/quản trị tạo một **phiên điểm danh** (attendance session) qua admin dashboard, gồm: thời gian, vị trí trung tâm (toạ độ GPS), bán kính cho phép.
2. Sinh viên mở mobile app trong khung thời gian của phiên, ứng dụng lấy vị trí GPS hiện tại của thiết bị.
3. Server nhận yêu cầu điểm danh, kiểm tra:
   - Khoảng cách giữa vị trí sinh viên và tâm điểm phiên có nằm trong bán kính cho phép không.
   - Vị trí có dấu hiệu bị giả lập (mock location) không.
   - Thiết bị này đã dùng để điểm danh cho tài khoản khác trong cùng phiên chưa.
4. Kết quả điểm danh (hợp lệ / nghi ngờ gian lận) được ghi nhận và hiển thị trên admin dashboard để giảng viên xem xét.

## Trạng thái phát triển

Dự án đang trong giai đoạn phát triển ban đầu. Cấu trúc và API có thể thay đổi.

## Đóng góp

Repo dùng chung cho các thành viên trong nhóm đồ án. Khi thêm tính năng mới:

- Tạo branch riêng, không push trực tiếp lên `main`.
- Đặt tên commit rõ ràng, mô tả đúng thay đổi.
- Cập nhật README này nếu có thay đổi về cấu trúc hoặc cách chạy dự án.
