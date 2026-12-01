# GPS Attendance — Unified Architecture V2.5
## Hệ Thống Điểm Danh Sinh Viên Thông Minh Bằng Định Vị GPS & Chống Gian Lận Đa Tầng

[![Build status](https://img.shields.io/badge/build-backend%20verified%20%7C%20full%20stack%20unverified-yellow.svg)]()
[![Architecture](https://img.shields.io/badge/architecture-Unified%20V2.5-blue.svg)]()
[![Performance](https://img.shields.io/badge/k6%20single--session-1.000%20VUs%20%7C%20p95%202.99s-orange.svg)]()

---

## 📖 MỤC LỤC

1. [1. Giới thiệu tổng quan hệ thống](#1-giới-thiệu-tổng-quan-hệ-thống)
2. [2. Kiến trúc tổng thể & Công nghệ sử dụng](#2-kiến-trúc-tổng-thể--công-nghệ-sử-dụng)
3. [3. Chuẩn hóa Role & Phân quyền người dùng](#3-chuẩn-hóa-role--phân-quyền-người-dùng)
4. [4. Động cơ chịu tải cao & Quy trình xử lý dữ liệu](#4-động-cơ-chịu-tải-cao--quy-trình-xử-lý-dữ-liệu)
   - [4.1. Luồng check-in và giới hạn độ trễ](#41-luồng-check-in-và-giới-hạn-độ-trễ)
   - [4.2. Hàng đợi bất đồng bộ Async Staging Queue](#42-hàng-đợi-bất-đồng-bộ-async-staging-queue)
   - [4.3. Cơ chế Two-Phase Session Flush sang PostgreSQL](#43-cơ-chế-two-phase-session-flush-sang-postgresql)
   - [4.4. Thẩm định Geofence & Mỏ neo kép (Dual-Anchor)](#44-thẩm-định-geofence--mỏ-neo-kép-dual-anchor)
5. [5. Cấu trúc thư mục Monorepo](#5-cấu-trúc-thư-mục-monorepo)
6. [6. Hướng dẫn cài đặt & Khởi chạy Local Development](#6-hướng-dẫn-cài-đặt--khởi-chạy-local-development)
7. [7. Danh mục API Endpoints & Chuẩn phản hồi](#7-danh-mục-api-endpoints--chuẩn-phản-hồi)
8. [8. Kiểm thử chịu tải cao với k6 (Benchmark 1.000 và 1.200 VUs)](#8-kiểm-thử-chịu-tải-cao-với-k6-benchmark-1000-và-1200-vus)
9. [9. Tài liệu quy ước & Báo cáo kỹ thuật liên quan](#9-tài-liệu-quy-ước--báo-cáo-kỹ-thuật-liên-quan)

---

## 1. GIỚI THIỆU TỔNG QUAN HỆ THỐNG

**GPS Attendance (Unified Architecture V2.5)** là giải pháp điểm danh thông minh tích hợp toàn diện cho các trường đại học và tổ chức giáo dục quy mô lớn. Hệ thống giải quyết trọn vẹn hai bài toán cốt lõi:
1. **Chịu tải đột biến (High-Concurrency Spike Load):** Có kịch bản kiểm thử đến 1.200 check-in đồng thời và bộ đệm Redis để giảm ghi đồng bộ vào PostgreSQL. Baseline 1 phiên × 1.000 sinh viên cùng 10 poller đạt 0% lỗi HTTP nhưng p95 check-in **2,99 giây**; lượt đa phiên 20 × 60 có p95 **4,01 giây**. Kịch bản mixed 1.000 sinh viên, 1.300 lượt thử và 50 lần duyệt đạt 0% lỗi HTTP, p95 check-in **2,09 giây**. Các lượt này chưa đạt checkpoint `<250 ms` hoặc mục tiêu `<50 ms`.
2. **Quản trị đào tạo chuẩn mực (Academic LMS/SIS Core):** Tích hợp sâu với hệ sinh thái học vụ gồm 25 bảng quan hệ: từ Location Registry (Cơ sở $\to$ Tòa nhà $\to$ Phòng học), Quản lý môn học, Lớp học phần, Thời khóa biểu, đến Danh sách sinh viên ghi danh và Hệ thống kiểm toán an ninh.

Hệ thống kết hợp nghiệp vụ học vụ với Redis Write-Behind, queue ghi bất đồng bộ và distributed flush. Đây là trạng thái tích hợp hiện tại, không phải xác nhận đã đạt SLA hoặc sẵn sàng production.

---

## 2. KIẾN TRÚC TỔNG THỂ & CÔNG NGHỆ SỬ DỤNG

```mermaid
graph TD
    subgraph Clients ["Tầng Khách (Client Apps)"]
        MC["📱 Mobile Client (React Native / Expo SDK 54)<br/>- Tra cứu phiên, bản đồ GPS trực quan<br/>- Thu thập sai số GPS & device integrity"]
        AD["💻 Admin Dashboard (React 19 / Vite / Tailwind)<br/>- Quản trị Location Registry & Lớp học phần<br/>- Tạo phiên học & Duyệt khiếu nại (Live Review)"]
    end

    subgraph LoadBalancer ["Tầng Cân Bằng Tải (Load Balancing)"]
        NGINX["⚖️ Nginx 1.28 Dynamic Upstream<br/>- Dynamic DNS Resolver (Docker 127.0.0.11)<br/>- Keepalive Connection Pooling (128 conns)"]
    end

    subgraph BackendCluster ["Cụm Xử Lý Ứng Dụng (NestJS Multi-Replica)"]
        API1["NestJS Node 1"]
        API2["NestJS Node 2"]
        API3["NestJS Node 3"]
    end

    subgraph SharedPackage ["Thư Viện Dùng Chung"]
        SHARED["📦 @gps-attendance/shared<br/>- ApiResponse<T> Discriminated Union<br/>- Error Code Namespaces & DTOs"]
    end

    subgraph InMemTier ["Tầng Lưu Trữ Tốc Độ Cao (Redis 7.4 Engine)"]
        R_BUF["Attendance Record Hash Buffer<br/>(attendance:buffer:sessionId)"]
        R_QUEUE["Async Staging Queue (ZSET + Hash)<br/>(attendance:attempts:queue)"]
        R_SCHED["Distributed Job Scheduler ZSET<br/>(Leasing 120s / Two-Phase Flush)"]
    end

    subgraph RelationalDB ["Tầng Lưu Trữ Bền Vững (PostgreSQL 16)"]
        PG["🐘 PostgreSQL 16 Database<br/>- 25 Models Prisma Schema<br/>- Idempotency via queue_id & source_key<br/>- Batch Flush Storage & Audit Logs"]
    end

    MC -->|REST API / HTTPS| NGINX
    AD -->|REST API / HTTPS| NGINX
    MC -.-> SHARED
    AD -.-> SHARED
    API1 & API2 & API3 -.-> SHARED

    NGINX --> API1
    NGINX --> API2
    NGINX --> API3

    API1 & API2 & API3 <-->|Atomic Redis Lua operations| InMemTier
    API1 & API2 & API3 <-->|Prisma ORM Connection Pool| PG
    InMemTier -->|Two-Phase Batch Flush / Asynchronous Workers| PG
```

### Bảng công nghệ chủ đạo:

| Phân hệ | Công nghệ sử dụng | Vai trò & Đặc điểm |
|---|---|---|
| **Core Monorepo** | `pnpm` workspaces (Node.js $\ge 20$) | Quản lý đa gói mã nguồn tối ưu bộ nhớ |
| **Backend API** | NestJS 11, TypeScript, Passport JWT | Kiến trúc module phân tầng, DI qua Repository Token |
| **ORM & Database** | Prisma 7, PostgreSQL 16 Alpine | Quản lý quan hệ 25 bảng học vụ, migrations |
| **In-Memory & Cache** | Redis 7.4 Alpine (ioredis, Lua Scripts) | Write-Behind Buffer, Async Staging Queue, Distributed Scheduler |
| **Web Dashboard** | React 19, Vite, React Router, Tailwind CSS | Quản trị viên, Wizard tạo phiên, duyệt review |
| **Mobile App** | React Native, Expo SDK 54, Expo Router | Ứng dụng sinh viên, bản đồ GPS |
| **Load Balancer** | Nginx 1.28 Alpine | Dynamic DNS Resolver, Keepalive 128 |
| **Performance Test**| k6, Docker Compose isolated stack | Kiểm thử chịu tải burst 1.200 VUs đồng thời |

---

## 3. CHUẨN HÓA ROLE & PHÂN QUYỀN NGƯỜI DÙNG

Theo quy ước [`docs/conventions/roles.md`](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/docs/conventions/roles.md), hệ thống loại bỏ các role ngữ cảnh cũ (`student`, `lecturer`) và chuẩn hóa đồng bộ sang **3 role trung tính**:

| Role Hệ Thống | Đối Tượng Sử Dụng | Quyền Hạn Nghiệp Vụ Cốt Lõi |
|---|---|---|
| `admin` | Quản trị viên hệ thống | Quản trị tài khoản, danh mục Location Registry (Campus-Building-Room), cơ cấu tổ chức (Unit), gán tag, cấp quyền. |
| `organizer` | Giảng viên / Người quản lý ca học | Tạo và cấu hình phiên điểm danh, xem danh sách sinh viên ghi danh, theo dõi check-in trực tiếp, phê duyệt/từ chối khiếu nại (Review). |
| `participant` | Sinh viên / Người tham gia | Xem danh sách phiên học được phân công, thực hiện check-in GPS, gửi giải trình khi rơi vào trạng thái Review, xem lịch sử điểm danh. |

> [!NOTE]
> Các hệ thống bên ngoài (như Canvas LMS, Blackboard, SIS) khi tích hợp qua API sẽ tự ánh xạ danh xưng của họ sang 3 role này tại tầng Adapter.

---

## 4. ĐỘNG CƠ CHỊU TẢI CAO & QUY TRÌNH XỬ LÝ DỮ LIỆU

### 4.1. Luồng check-in và giới hạn độ trễ
`POST /v0/attendance/check-in` thực hiện xác thực JWT, kiểm tra session/timestamp GPS, geofence, attempt/device và integrity; attendance record được ghi vào Redis buffer bằng thao tác nguyên tử.

- Rate limit production của check-in là **5 request/phút cho mỗi tài khoản** và **5 request/phút cho mỗi cặp tài khoản/thiết bị**; không giới hạn theo IP Wi-Fi dùng chung. Hai bộ đếm được cập nhật bằng một Redis Lua evaluation. Các endpoint đăng nhập chưa xác thực vẫn giữ giới hạn IP/thiết bị.
- Backend có nhánh Google Play Integrity cho Android, nhưng chưa nghiệm thu credential thật trên thiết bị/staging. iOS chưa có Apple App Attest; không tin cậy `deviceId` đơn thuần, và integrity chưa xác minh được sẽ cần xử lý `REVIEW`, không tự động thành `VALID`.
- Kiểm tra timestamp GPS cho phép dữ liệu cũ tối đa 120 giây và lệch tương lai tối đa 30 giây.
- Lua script bảo đảm tính nguyên tử của thao tác Redis; điều đó **không đồng nghĩa** toàn bộ request có độ trễ sub-millisecond. Kết quả benchmark hiện tại được ghi ở mục 8.

### 4.2. Hàng đợi bất đồng bộ Async Staging Queue
Các attempt và bằng chứng audit/history/integrity được stage vào Redis để worker ghi theo batch; một số nhánh vẫn có thể đọc PostgreSQL khi cache miss:
- Dữ liệu được stage tạm vào Redis Hash và Sorted Set `attendance:attempts:queue`.
- Worker nền `@Interval(250)` quét hàng đợi mỗi 250ms, gom thành các lô 250 records và thực thi `createMany` với cờ `skipDuplicates: true` xuống PostgreSQL.
- Migration dùng `queue_id` (UUID unique) và `source_key` unique để hỗ trợ idempotency khi worker retry ghi dữ liệu.

### 4.3. Cơ chế Two-Phase Session Flush sang PostgreSQL
- Sau `closeAt` và khi hết review window (24 giờ ở luồng thông thường), **Redis Job Scheduler** (quản lý phân tán qua Redis ZSET với cơ chế lease/heartbeat và retry) kích hoạt job `attendance-session.flush`. Perf fixture có thể rút ngắn review window chỉ để kiểm thử.
- **Pha 1 (`BEGIN_SESSION_FLUSH_SCRIPT`):** Bật cờ `attendance:buffer-flushing:${sessionId} = 1`, từ chối mọi check-in mới và chụp snapshot toàn bộ danh sách điểm danh qua lệnh `HVALS`.
- **Ghi dữ liệu:** Backend chia nhỏ thành các lô 100 records (`FLUSH_BATCH_SIZE = 100`) và cập nhật hàng loạt xuống bảng `attendance_records` trong PostgreSQL bên trong transaction.
- **Pha 2 (`COMPLETE_SESSION_FLUSH_SCRIPT`):** Sau khi PostgreSQL xác nhận ghi thành công, dọn Redis Hash buffer.

### 4.4. Thẩm định Geofence & Mỏ neo kép (Dual-Anchor)
- Tính khoảng cách theo công thức Haversine mặt cầu ($R = 6.371.000\text{ m}$).
- Phân định 3 vùng hình học: $\text{INSIDE}$ ($d + \epsilon \le r$), $\text{OUTSIDE}$ ($d - \epsilon > r$), $\text{UNCERTAIN}$ ($|d - r| \le \epsilon$).
- **Cơ chế Mỏ neo kép (Dual-Anchor Support):** Khi sinh viên ở vùng biên `UNCERTAIN`, hệ thống tự động đối chiếu khoảng cách với mốc GPS thực tế mới nhất của Giảng viên (`LecturerLocationVerification`). Nếu khoảng cách $\le 25\text{ m}$ (`NEAR`), hệ thống bảo vệ quyền lợi sinh viên bằng cách chuyển sang trạng thái **`REVIEW`** kèm lý do `NEAR_LECTURER` để giảng viên phê duyệt, tránh bị hủy oan uổng.

---

## 5. CẤU TRÚC THƯ MỤC MONOREPO

```text
gps-attendance/
├── packages/
│   └── shared/                       # Package TypeScript dùng chung
│       ├── src/api/                  # FetchHttpClient, ApiResponse<T>, Error Codes
│       └── src/types/                # DTOs: attendance, auth, device, units, users
├── server/
│   └── attendance/                   # Backend NestJS Core
│       ├── prisma/                   # Schema 25 models & 24 Migrations
│       ├── perf/                     # K6 load scripts & Benchmark guidelines
│       ├── scripts/                  # prepare-load.ts, verify-load.ts
│       └── src/
│           ├── account/              # Quản lý tài khoản đăng nhập (Admin only)
│           ├── attendance-check-in/  # Check-in service, Async queue store, checks
│           ├── attendance-record/    # Write-behind buffer (5 Lua scripts) & service
│           ├── attendance-sessions/  # Quản lý phiên học, cache Redis, mốc GV
│           ├── attendance-validation/# GeoService (Haversine), scoring, timestamp
│           ├── common/               # Device Attestation (Play Integrity), filters
│           ├── job-scheduler/        # RedisJobSchedulerService (ZSET, Lease, Flush)
│           ├── location-registry/    # Campus, Building, Room management
│           ├── units/                # Cây phân cấp tổ chức phòng ban/khoa viện
│           └── users/                # Quản lý hồ sơ người dùng & profile
├── client/
│   ├── admin-dashboard/              # React 19 + Vite + Tailwind CSS Dashboard
│   │   └── src/                      # Location Registry, Wizard tạo phiên, Live review
│   └── mobile-client/                # React Native + Expo SDK 54 Mobile App
│       └── src/app/                  # Expo Router: attendance active check-in map
├── docker-compose.yml                # Compose ứng dụng; yêu cầu POSTGRES_PASSWORD/JWT_SECRET
├── docker-compose.perf.yml           # Stack chạy Benchmark cô lập (3 API + Nginx)
├── .env.example                      # Mẫu biến môi trường Compose (thay placeholder trước khi chạy)
├── nginx.conf                        # Cấu hình cân bằng tải Dynamic Upstream
├── Phan_Tich_He_Thong.md             # Báo cáo kỹ thuật phân tích toàn diện V2.5
└── package.json                      # Workspace Scripts gốc
```

---

## 6. HƯỚNG DẪN CÀI ĐẶT & KHỞI CHẠY LOCAL DEVELOPMENT

### 6.1. Yêu cầu môi trường
- **Node.js:** $\ge 20.0.0$
- **pnpm:** $\ge 11.0.0$
- **Docker & Docker Compose**
- **Git**

### 6.2. Cài đặt các gói phụ thuộc
Tại thư mục gốc dự án:
```powershell
pnpm install
pnpm build:shared
```

### 6.3. Cấu hình biến môi trường
Local backend đọc `server/attendance/.env`; tạo file này từ mẫu `server/attendance/.env.example` và thay các placeholder bằng giá trị local. Root Compose đọc `.env` tại thư mục gốc; tạo từ `.env.example` và đặt `POSTGRES_PASSWORD`, `JWT_SECRET` riêng. Không commit file `.env` hoặc credentials.
```ini
PORT=3000
NODE_ENV=development
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/gps_attendance?schema=public"
REDIS_HOST="localhost"
REDIS_PORT=6379
JWT_SECRET="<replace-with-a-long-random-secret>"
REFRESH_TOKEN_SECRET="<replace-with-a-different-long-random-secret>"
CORS_ORIGIN="http://localhost:5173,http://localhost:8081"
```

### 6.4. Khởi chạy Database & Áp dụng Migrations
```powershell
# Khởi động PostgreSQL và Redis
docker compose up -d postgres redis

# Áp dụng migration schema vào cơ sở dữ liệu
pnpm --filter @gps-attendance/attendance exec prisma migrate deploy

# (Tùy chọn) Nạp dữ liệu mẫu ban đầu
pnpm seed:attendance
```

### 6.5. Khởi chạy ứng dụng
Mở các cửa sổ terminal riêng biệt để chạy từng phân hệ:

```powershell
# 1. Chạy Backend API NestJS (Cổng 3000, Swagger tại /api-docs)
pnpm --filter @gps-attendance/attendance dev

# 2. Chạy Admin Dashboard Web (Vite - Cổng 5173)
pnpm dev:admin

# 3. Chạy Mobile Client (Expo Router - Cổng 8081)
pnpm dev:mobile
```

---

## 7. DANH MỤC API ENDPOINTS & CHUẨN PHẢN HỒI

### 7.1. Chuẩn hóa Phản hồi `ApiResponse<T>`
Mọi endpoint đều trả về định dạng Discriminated Union:
```typescript
// Thành công (HTTP 200/201)
{
  "success": true,
  "data": { ... }
}

// Thất bại (HTTP 4xx/5xx)
{
  "success": false,
  "code": "ATTENDANCE_CHECK_IN_INVALID_LOCATION_TIMESTAMP",
  "message": "Vị trí GPS đã quá cũ hoặc thời gian thiết bị không hợp lệ"
}
```

### 7.2. Các Endpoint Nghiệp vụ Tiêu Biểu

| Nhóm | Phương thức | Đường dẫn API | Quyền truy cập | Mô tả nghiệp vụ |
|---|:---:|---|:---:|---|
| **Auth** | `POST` | `/v0/user/auth/login` | Public | Đăng nhập cho Participant (Sinh viên) |
| **Auth** | `POST` | `/v0/admin/auth/login` | Public | Đăng nhập cho Organizer / Admin |
| **User** | `GET` | `/v0/users/me` | Logged In | Lấy thông tin hồ sơ cá nhân hiện tại |
| **User** | `GET` | `/v0/users` | `admin` | Lấy danh sách toàn bộ người dùng |
| **Account**| `POST` | `/v0/accounts` | `admin` | Tạo tài khoản đăng nhập mới |
| **Session**| `POST` | `/v0/attendance-sessions` | `organizer`, `admin` | Tạo phiên điểm danh mới (nạp roster vào Redis) |
| **Session**| `POST` | `/v0/attendance/sessions/:id/lecturer-location` | `organizer` | Giảng viên gửi mốc tọa độ thực tế tại lớp |
| **Check-in**| `POST` | `/v0/attendance/check-in` | `participant` | Sinh viên gửi tọa độ GPS & thiết bị để điểm danh |
| **Live session** | `GET` | `/v0/attendance-sessions/:id/live-attendance` | Chủ phiên (`organizer`) hoặc `admin` | Poll trạng thái roster từ Redis khi phiên còn mở; cache miss trả 503, không fallback PostgreSQL |
| **Record** | `GET` | `/v0/attendance/records/session/:id` | `organizer`, `admin` | Xem danh sách kết quả điểm danh theo phiên |
| **Review** | `POST` | `/v0/attendance-sessions/:id/attempts/:attemptId/review` | Chủ phiên (`organizer`) | Phê duyệt hoặc từ chối một attempt đang ở trạng thái review |
| **Registry**| `GET` | `/v0/location-registry/buildings` | Logged In | Lấy danh mục tòa nhà, bán kính và tọa độ geofence |

---

## 8. KIỂM THỬ CHỊU TẢI VỚI K6 (BENCHMARK 1.000 VÀ 1.200 VUS)

Hệ thống tích hợp sẵn bộ kiểm thử hiệu năng độc lập trong file [`docker-compose.perf.yml`](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/docker-compose.perf.yml), sử dụng công cụ **k6** để bắn tải đồng thời 1.200 sinh viên check-in:

```powershell
# 1. Khởi động cụm cô lập với 3 API replicas và Nginx trên cổng 3100
docker compose -f docker-compose.perf.yml up --build -d --scale backend=3 load-balancer

# 2. Tạo fixture 20 lớp × 60 sinh viên; rút ngắn thời gian chỉ trong perf test
docker compose -f docker-compose.perf.yml run --rm `
  -e LOAD_USERS=1200 `
  -e LOAD_SESSIONS=20 `
  -e LOAD_SESSION_MINUTES=2 `
  -e LOAD_REVIEW_WINDOW_SECONDS=10 `
  prepare

# `run prepare` có thể scale API xuống một replica; khôi phục 3 replicas trước khi bắn tải
docker compose -f docker-compose.perf.yml up -d --scale backend=3 backend load-balancer

# 3. Kích hoạt k6; ngưỡng 250 ms là checkpoint trung gian
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e P95_MS=250 -e LOAD_VUS=1200 load

# 4. Kiểm tra dữ liệu trước flush
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e VERIFY_PHASE=before-flush verify

# 5. Sau closeAt + review window test, xác minh post-flush
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e VERIFY_PHASE=after-flush verify

# 6. Dừng containers (không xóa volumes)
docker compose -f docker-compose.perf.yml down
```

### Kết quả benchmark đa phiên (local Docker Desktop, 01/12/2026):
- **Kịch bản:** 20 phiên × 60 sinh viên; 1.200 check-in VU và 20 poller giảng viên, tổng tối đa 1.220 VU.
- **HTTP:** 1.200/1.200 check-in và 240/240 polling thành công; 0% lỗi HTTP.
- **Độ trễ:** p95 check-in **4,01 giây** (API handler 230 ms, API request 261 ms, Nginx upstream-header 4,006 giây). Kịch bản vượt ngưỡng p95 `<250 ms` và cũng chưa đạt mục tiêu cuối `<50 ms`; k6 trả mã 99 do ngưỡng latency bị vượt.
- **Post-flush:** `expected=1200`, `postgres=1200`, `postgresPresent=1200`, `buffer=0`, `pendingAttempts=0`, `queuedAttempts=0`, `duplicateRecords=0`. Fixture này tạo toàn bộ bản ghi `present`, chưa bao phủ đủ `review/absent`.
- Đây là kết quả local, không phải benchmark Linux native hoặc production; xem [báo cáo chi tiết](./Phan_Tich_He_Thong.md).

### Kết quả mới nhất: một phiên × 1.000 sinh viên
- **HTTP:** 1.000/1.000 check-in thành công, 0% lỗi HTTP; 3.000/3.000 checks k6 đạt.
- **Độ trễ:** p50 **1,58 giây**, p95 **3,10 giây**; API handler p95 **202,05 ms**, API request p95 **213,35 ms**, Nginx upstream-header p95 **3.096,15 ms**. Ngưỡng `<250 ms` bị vượt nên k6 trả mã 99 dù các request nghiệp vụ thành công.
- **Tài nguyên đỉnh trong cửa sổ lấy mẫu 90 giây (29 mẫu):** Backend tối đa **154,23% CPU / 286,1 MiB RAM** trên một replica; PostgreSQL **29,53% / 60,94 MiB**; Redis **30,47% / 5,996 MiB**. Đây là peak quan sát được bằng `docker stats`, không phải mức trung bình hay cam kết sizing.
- **Post-flush:** `expected=1000`, `postgres=1000`, `postgresPresent=1000`, `buffer=0`, `pendingAttempts=0`, `queuedAttempts=0`, `duplicateRecords=0`; worker cũng lưu 1.000 attempts, 2.000 history events, 2.000 audit logs và 1.000 integrity checks.
- Phép đo baseline này chạy trên Docker Desktop local với 3 API replicas; riêng lượt này tạo toàn bộ bản ghi `present`. Các trạng thái `review/absent` được kiểm thử trong kịch bản mixed bên dưới.

### Kiểm thử phục hồi và lecturer polling (01/12/2026)
- **Phục hồi:** Sau 1.000/1.000 check-in thành công, đã dừng một API replica và restart Redis. AOF giữ lại đủ `buffer=1000`; sau khi phiên đóng, scheduler flush thành công với `postgres=1000`, `buffer=0`, `pendingAttempts=0`, `queuedAttempts=0`, `duplicateRecords=0`. Đây là kiểm thử restart container trên perf stack với AOF `appendfsync everysec`/`noeviction`, không phải mô phỏng mất điện máy chủ.
- **Polling cùng tải:** 1.000/1.000 check-in và 120/120 live-poll request từ 10 VU giảng viên thành công, 0% lỗi HTTP; k6 ghi nhận 3.120/3.120 checks. Check-in p95 **2,99 giây** (vẫn vượt checkpoint 250 ms, nên k6 trả mã 99); live-poll p95 **67,27 ms**. Lượt không poller trước đó đo p95 check-in 2,73 giây; đây không phải A/B có kiểm soát nên chưa thể kết luận phần chênh lệch do polling. Post-flush cũng xác nhận đủ 1.000 bản ghi và không có queue tồn đọng hay trùng lặp.
- **Tài nguyên trong rerun polling (28 mẫu/~90 giây):** Backend 1 đạt 176,16% CPU / 273,3 MiB; backend 2 đạt 133,48% / 251,9 MiB; backend 3 đạt 123,36% / 322 MiB; PostgreSQL 18,99% / 49,28 MiB; Redis 37,02% / 8,316 MiB. Đây là peak quan sát trên Docker Desktop, không phải sizing production.
- **Trình duyệt thật:** Trang chi tiết tải được roster 1.000 sinh viên nhưng chỉ render 10 dòng mỗi trang. Phát hiện cache GET 30 giây làm poll thực tế cách nhau khoảng 35 giây; `getLiveSnapshot` đã chuyển sang GET fresh. Sau sửa, trình duyệt phát request mỗi khoảng 5 giây, thời gian phản hồi quan sát 10–41 ms. Chưa có telemetry độc lập để chứng minh số lần đọc PostgreSQL bằng 0.
- **Kịch bản mixed outcome/retry/review:** 750 sinh viên hợp lệ, 150 sinh viên vùng biên và 100 sinh viên bị từ chối (50 ngoài geofence, 50 mock GPS); nhóm bị từ chối thử tổng cộng 4 lần/người. k6 gửi 1.300 check-in, duyệt 50 attempt qua endpoint review hiện có; 1.351/1.351 checks thành công, 0% lỗi HTTP. `mixed_check_in_duration_ms` p95 là **2,09 giây**; p95 duyệt là **35,4 ms**. Script kiểm tra cả lý do `UNCERTAIN_BOUNDARY` + `NEAR_LECTURER`, `OUT_OF_RANGE`, `MOCK_LOCATION` và `TOO_MANY_ATTEMPTS`.
- **Xác minh mixed trước/sau flush:** Before-flush có buffer 1.000 (750 present, 250 absent), 50 attendance records present do duyệt, 1.300 attempts đã ghi; pending/queued đều 0. After-flush có 1.000 records (800 present, 200 absent), buffer/pending/queued đều 0, `duplicateRecords=0`. Attempt outcomes: `APPROVED=800`, `REVIEW=100`, `REJECTED=400`. `AttendanceRecord` không có trạng thái `review`; 100 attempt chưa duyệt được flush thành attendance `absent`. Luồng duyệt là Prisma transaction qua endpoint hiện có, không gọi `RESOLVE_REVIEW_SCRIPT`.

### Trạng thái production
Chưa nghiệm thu production: cần benchmark Linux native và xác minh truy vấn DB/telemetry tích hợp. Google Play Integrity trên thiết bị thật chưa được xác nhận; Apple App Attest chưa tích hợp. Không bật `LOAD_TEST_MODE` ngoài stack test và không dùng `deviceId` thay cho chứng thực phần cứng.

---

## 9. TÀI LIỆU QUY ƯỚC & BÁO CÁO KỸ THUẬT LIÊN QUAN

- [Báo Cáo Hoàn Thành Hợp Nhất Dự Án V2.5 (Phan_Tich_He_Thong.md)](./Phan_Tich_He_Thong.md)
- [Quy ước Chuẩn hóa API Response & Error Codes](./docs/conventions/api-response.md)
- [Quy ước Xác thực & Auth Guards](./docs/conventions/auth-guards.md)
- [Quy ước Cấu trúc Module NestJS & DI](./docs/conventions/module-structure.md)
- [Quy ước Đặt tên & Phong cách Lập trình](./docs/conventions/naming.md)
- [Quy ước Ba Role Hệ Thống](./docs/conventions/roles.md)
- [Hướng dẫn Chi tiết Kiểm thử Tải (Performance Testing Guide)](./server/attendance/perf/README.md)

---
*© 2026 GPS Attendance System. Bản quyền thuộc về Đồ Án Chuyên Ngành.*
