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

- **Node.js 24** để chạy Vite với cấu hình TypeScript và script tạo khóa demo.
- **pnpm** — bật qua corepack (đã có sẵn từ Node 16.13+):
  ```bash
  corepack enable
  ```
  Repo đã pin sẵn version pnpm trong `package.json` (`packageManager`), corepack sẽ tự dùng đúng version, không cần cài thủ công.
- Điện thoại cài ứng dụng native có module `AttendanceKey`. Expo Go chỉ dùng để xem giao diện. Xem [cách chạy qua ADB](demo/lms/README.md#5-kiểm-thử-android-qua-usb).
- **Docker** — bắt buộc để chạy PostgreSQL cho `server`.

## Cài đặt

Chạy các lệnh sau tại thư mục gốc. Chỉ cần cài workspace thứ hai khi chạy web hoặc mobile của LMS.

```bash
git clone --branch integration/lms https://github.com/xuanmanhneee/gps-attendance.git
cd gps-attendance
pnpm install
pnpm build:shared
pnpm -C demo/lms install --frozen-lockfile  # khi chạy LMS
```

`pnpm install` sẽ tự động chạy `prisma generate` cho `server` (qua script `postinstall`) — không cần chạy thủ công.

## Database (PostgreSQL + Prisma)

`server` dùng PostgreSQL, chạy qua Docker, và Prisma ORM 7 để quản lý schema/migration.

### 1. Cấu hình biến môi trường

Trên máy mới, tạo file cấu hình và đặt JWT_SECRET ngẫu nhiên dài ít nhất 32 ký tự. Nếu đã có file cấu hình, giữ nguyên giá trị đang dùng.

```bash
cp server/.env.example server/.env
cp client/admin-dashboard/.env.example client/admin-dashboard/.env
```

Đặt `VITE_API_BASE_URL=http://127.0.0.1:38000` trong `client/admin-dashboard/.env` khi chạy cục bộ. Đảm bảo `server/.env` có dòng `DATABASE_URL`, ví dụ:

```
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5430/gps_attendance"
```

### 2. Khởi động Postgres qua Docker

```bash
docker compose up -d --wait postgres redis
```

Kiểm tra container đã chạy: `docker ps`.

### 3. Chạy migration

```bash
pnpm -C server exec prisma generate
pnpm -C server exec prisma migrate deploy
```

Trên DB demo mới chạy `pnpm -C server exec prisma db seed` để tạo tài khoản Dashboard `admin01` với mật khẩu ban đầu `admin01`. Chỉ dùng trong môi trường demo giới hạn truy cập. Seed gán quyền trực tiếp cho từng người dùng. Xem [API quản lý quyền và S2S](docs/integration/permissions-v2.md).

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
PostgreSQL và Redis theo mục 2 ở trên. Không khởi động thêm Compose ở nhánh standalone.

## Chạy project

### Bật bản báo cáo trên Windows

Trên máy đã chuẩn bị, nhấp đúp [start-demo.cmd](start-demo.cmd). File này bật Docker Desktop nếu cần, chờ 6 dịch vụ sẵn sàng rồi mở [Dashboard](http://127.0.0.1:38081/) và [LMS](http://127.0.0.1:38082/). Dừng bằng nút Stop của nhóm `gps-lms-domain` trong Docker Desktop.

Lần đầu trên máy mới, chuẩn bị PostgreSQL, Redis, migration, dữ liệu demo và `server/.env` như phần cài đặt. Cấp `INTEGRATION_API_KEY` trong `.env` theo [hướng dẫn LMS](demo/lms/README.md#2-cấu-hình-khóa-cho-backend-lms). Chạy `docker compose build` trước khi bấm file. Cần build lại sau khi sửa code. Trình khởi động dùng image tại máy, không tải image, chạy migration hay seed.

Giữ trống các cổng 38000, 38081, 38082 và 38100 trước khi chuyển từ Node/Vite sang Docker. LMS gọi Attendance qua HTTPS nội bộ. Docker lưu chứng chỉ trong volume riêng. Truy cập hai trang trên máy không cần tunnel. Điện thoại dùng tên miền vẫn cần tunnel và Internet.

### Docker Compose dùng chung khi phát triển

Chạy từ gốc nhánh integration/lms. PostgreSQL (5430) và Redis (6370) phục vụ một Attendance API. Backend LMS (38100) giữ SQLite riêng và gọi Attendance qua HTTPS. API Attendance và hai giao diện chạy trên máy chủ.

Nếu tái sử dụng hai volume của standalone, đặt `ATTENDANCE_EXTERNAL_VOLUMES=true` trong `.env` ở gốc repo **trước bước khởi động PostgreSQL** và dừng container cũ. Trên máy mới, Compose tự tạo volume. Không dùng `docker compose down -v` khi cần giữ dữ liệu.

Với Standalone, chỉ chạy PostgreSQL và Redis như mục 2. Với LMS, hoàn thành hai bước dưới đây trước khi [cấu hình tích hợp](demo/lms/README.md#chạy-lms-với-attendance-dùng-chung). Mỗi tiến trình dùng một terminal riêng.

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

### 3. LMS và ứng dụng di động

Làm theo [hướng dẫn LMS](demo/lms/README.md) để cấp khóa API, cấu hình HTTPS và chạy backend LMS bằng Compose. Không chạy thêm `pnpm dev:lms` trên cùng cổng.

Trên dữ liệu demo mới, sau khi backend LMS hoạt động, chạy `docker compose exec -T lms deno task seed:permissions` **trước** khi đồng bộ danh mục lần đầu. Bước này cấp quyền cho 24 tài khoản demo mới. Người đã có trong Attendance giữ nguyên quyền.

Chạy `pnpm dev:lms-web` (38082) và [kiểm thử Android qua ADB](demo/lms/README.md#5-kiểm-thử-android-qua-usb). API LMS dùng cổng 38100. Đăng nhập web bằng `admin` hoặc `gv001`, mobile bằng `sv001`, mật khẩu demo `demo123`.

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
