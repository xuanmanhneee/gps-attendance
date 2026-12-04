# GPS Attendance — Unified Architecture V2.5
## Hệ Thống Điểm Danh Sinh Viên Thông Minh Bằng Định Vị GPS & Chống Gian Lận Đa Tầng

[![Build status](https://img.shields.io/badge/build-backend%20%2B%20admin%20verified-brightgreen.svg)]()
[![Architecture](https://img.shields.io/badge/architecture-Unified%20V2.5-blue.svg)]()
[![Performance](https://img.shields.io/badge/Phase%201%20burst-1.000%20VU%20%7C%20HTTP%20p95%204.60s-orange.svg)]()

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
   - [4.5. Reconciler phục hồi phiên chưa chốt](#45-reconciler-phục-hồi-phiên-chưa-chốt)
   - [4.6. Sửa trạng thái thủ công & AuditLog](#46-sửa-trạng-thái-thủ-công--auditlog)
   - [4.7. Hạ tầng triển khai & Cách hệ thống hấp thụ tải](#47-hạ-tầng-triển-khai--cách-hệ-thống-hấp-thụ-tải)
5. [5. Cấu trúc thư mục Monorepo](#5-cấu-trúc-thư-mục-monorepo)
6. [6. Hướng dẫn cài đặt & Khởi chạy Local Development](#6-hướng-dẫn-cài-đặt--khởi-chạy-local-development)
7. [7. Danh mục API Endpoints & Chuẩn phản hồi](#7-danh-mục-api-endpoints--chuẩn-phản-hồi)
8. [8. Kiểm thử chịu tải cao với k6 (Benchmark 1.000 và 1.200 VUs)](#8-kiểm-thử-chịu-tải-cao-với-k6-benchmark-1000-và-1200-vus)
9. [9. Hướng dẫn kiểm thử & trạng thái nghiệm thu](#9-hướng-dẫn-kiểm-thử--trạng-thái-nghiệm-thu)
10. [10. Tài liệu quy ước & Báo cáo kỹ thuật liên quan](#10-tài-liệu-quy-ước--báo-cáo-kỹ-thuật-liên-quan)

---

## 1. GIỚI THIỆU TỔNG QUAN HỆ THỐNG

**GPS Attendance** là monorepo cho hệ thống điểm danh bằng GPS, gồm ứng dụng sinh viên, Admin Dashboard, backend REST API và các package dùng chung. Backend quản lý phiên học, roster, check-in, bằng chứng xác thực thiết bị, khiếu nại, lịch sử và tích hợp hệ thống học vụ.

Hệ thống hiện có **27 Prisma models**, ba role `admin` / `organizer` / `participant`, Location Registry, đối chiếu vị trí Dual-Anchor, Google Play Integrity trên Android, Redis check-in buffer, Async Staging Queue, scheduler/reconciler chốt phiên và Integration API kèm webhook outbox. Đây là mô tả cấu trúc hiện tại; không phải cam kết SLA hay xác nhận đã nghiệm thu production.

Các phép đo local Docker Desktop xác nhận tính toàn vẹn dữ liệu trước/sau flush và Zero-DB trên hot path. Trong lượt Phase 1 mới nhất (3 API + 1 worker), warm-up 100 request đạt `server_request_ms` p95 **43,23 ms**, nhưng burst 1.000 VU tăng lên **401,92 ms** (HTTP p95 **4,60 giây**); 0% lỗi HTTP và integrity/Zero-DB đạt, nhưng SLA latency `<250 ms` và mục tiêu nội bộ `<60 ms` chưa đạt. Xem giới hạn phép đo và các lượt đối chứng trước đó ở mục 8.

---

## 2. KIẾN TRÚC TỔNG THỂ & CÔNG NGHỆ SỬ DỤNG

```mermaid
graph TD
    subgraph Clients ["Tầng Khách (Client Apps)"]
        MC["📱 Mobile Client (Expo SDK 54)<br/>- Phiên hôm nay, lịch học, lịch sử<br/>- GPS, device ID, Android Play Integrity"]
        AD["💻 Admin Dashboard (React 19 / Vite)<br/>- Location Registry & lớp học phần<br/>- Tạo/theo dõi phiên, review, sửa trạng thái, Excel"]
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
        PG["🐘 PostgreSQL 16 Database<br/>- 27 Prisma Models<br/>- Academic roster & attendance evidence<br/>- Refresh rotation, integration & audit/outbox"]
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
| **Backend API** | NestJS 11, Fastify Adapter, TypeScript, Passport JWT | HTTP engine Fastify, Redis pipeline trên hot path, DI qua Repository Token |
| **ORM & Database** | Prisma 7, PostgreSQL 16 Alpine | 27 models quan hệ, migrations, transaction chốt sổ |
| **In-Memory & Cache** | Redis 7.4 Alpine (ioredis, Lua Scripts) | Attendance hot buffer, attempt staging queue, cache, rate limit, scheduler lease |
| **Web Dashboard** | React 19, Vite, React Router, Tailwind CSS, Leaflet, `xlsx` | Quản trị học vụ/địa điểm, theo dõi phiên, review và export |
| **Mobile App** | React Native, Expo SDK 54, Expo Router, SecureStore | Ứng dụng sinh viên, check-in GPS, lịch học/lịch sử |
| **Load Balancer** | Nginx 1.28 Alpine | Dynamic DNS Resolver, Keepalive 128 |
| **Performance Test**| k6, Docker Compose isolated stack | Kịch bản rate, burst, race, read và roster |

### 2.1. Package dùng chung `packages/shared`

`@gps-attendance/shared` chứa API contracts, DTO/types cho auth, users, attendance, integration và các mã lỗi theo namespace. `ApiResponse<T>` là discriminated union; client dùng `FetchHttpClient` với Bearer token, timeout và `ApiError`. Package được build trước backend/dashboard bằng `pnpm build:shared`; client có thể import types theo cấu hình workspace.

### 2.2. Mô hình dữ liệu PostgreSQL / Prisma

Schema hiện có **27 models** (không tính enums). Các nhóm nghiệp vụ:

| Nhóm | Models | Vai trò |
|---|---|---|
| Định danh & tổ chức | `Account`, `RefreshSession`, `User`, `Unit`, `Tag`, `UserTag` | Tách tài khoản đăng nhập khỏi hồ sơ người dùng; tổ chức dạng cây có `externalCode`; gắn nhãn; theo dõi refresh-token family/JTI |
| Location Registry | `Campus`, `Building`, `Room` | Cơ sở, tòa nhà đã hiệu chuẩn/tọa độ geofence, phòng học |
| Học vụ | `AcademicTerm`, `Course`, `CourseSection`, `TimetableSlot`, `ClassEnrollment` | Học kỳ, môn học, lớp học phần, lịch học và roster |
| Điểm danh | `AttendanceSession`, `AttendanceRecord`, `AttendanceAttempt`, `AttendanceHistoryEvent`, `LecturerLocationVerification` | Phiên, kết quả bền vững, attempt/evidence, lịch sử bất biến và anchor GPS của giảng viên |
| Integration / Outbox | `IntegrationClient`, `WebhookDelivery` | API key hash, cấu hình webhook và giao nhận sự kiện bền vững |
| Thiết bị, thông báo & kiểm toán | `RegisteredDevice`, `DeviceIntegrityCheck`, `Notification`, `UserNotificationState`, `PushToken`, `AuditLog` | Trust thiết bị, verdict integrity, thông báo/push và nhật ký audit |

`AttendanceSession.participantCriteria` được lưu JSON trong PostgreSQL để tái dựng roster filter sau Redis restart; cache Redis chỉ là bản đọc nhanh. Ràng buộc quan trọng gồm `AttendanceRecord @@unique([sessionId, userId])`, `RefreshSession.jti`/family rotation, `AttendanceSession @@unique([integrationClientId, externalId])`, và webhook unique theo client/session/event type. Tên model/cột PostgreSQL được ánh xạ bằng `@map` / `@@map` trong [schema.prisma](./server/attendance/prisma/schema.prisma).

### 2.3. Backend module map

NestJS được chia theo domain và DI qua repository tokens. Các module chính gồm `auth`, `users`, `account`, `units`, `tags`, `location-registry`, `attendance-sessions`, `attendance-record`, `attendance-check-in`, `attendance-validation`, `device-trust`, `integration`, `job-scheduler`, `redis`, `health`, `audit-log` và `common`. Prisma là kho bền vững; Redis phục vụ cache, hot buffer, queue, rate limit và lease. Các route cần danh tính dùng `JwtAuthGuard`; quyền theo role dùng thêm `RolesGuard`. Integration API sử dụng `IntegrationApiKeyGuard`; health/public auth có chính sách riêng.

### 2.4. Auth, định danh và refresh-token rotation

- JWT `sub`/`userId` đại diện **`User.id`**; `Account.id` chỉ dùng cho dữ liệu tài khoản và refresh session.
- Đăng nhập tách cổng theo đối tượng: `/v0/user/auth/*` cho `participant`; `/v0/admin/auth/*` cho `organizer` và `admin`.
- Access token và refresh token được phát hành riêng. Refresh token được hash khi lưu; refresh rotation chạy trong `UnitOfWork` transaction, nối chuỗi bằng `jti`, `familyId`, `replacedBySessionId`; token cũ bị replay kích hoạt reuse detection và thu hồi family.
- Logout thu hồi refresh-session family và blacklist access/refresh token/JTI trên Redis.

Quy tắc xác thực, `User.id`/`Account.id` và phân quyền chi tiết nằm trong [auth-guards.md](./docs/conventions/auth-guards.md) và [roles.md](./docs/conventions/roles.md).

---

## 3. CHUẨN HÓA ROLE & PHÂN QUYỀN NGƯỜI DÙNG

Theo quy ước [`docs/conventions/roles.md`](./docs/conventions/roles.md), hệ thống loại bỏ các role ngữ cảnh cũ (`student`, `lecturer`) và chuẩn hóa đồng bộ sang **3 role trung tính**:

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

- Người dùng phải nằm trong roster của phiên; mỗi cặp `(sessionId, userId)` có một attendance record. Check-in lặp lại sau khi đã có mặt trả conflict; giới hạn attempt, device reuse, device trust và attestation được xét trước khi ghi nhận.
- Trước check-in, một Redis pipeline đọc session context, lecturer anchor, device-trust state và roster-warmed marker trong một lượt mạng. Lecturer anchor và device trust dùng compact string; context phiên cùng roster/device trust được pre-warm. Với fixture 1.000 VU đã pre-warm, bộ đếm fallback DB của check-in ghi `checkInDatabaseReads = 0`; đây là telemetry cho các fallback lookup được instrument, không phải phép đo tổng mọi câu SQL của toàn hệ thống. Cache miss ngoài kịch bản này vẫn phải theo fallback/fail-closed policy tương ứng.
- Check-in được đánh giá thành `VALID`, `REVIEW` hoặc `REJECTED`. `AttendanceAttempt` lưu trạng thái và lý do thẩm định; `REVIEW` là kết quả cần người tổ chức xử lý, không phải trạng thái của `AttendanceRecord`.
- Lua scripts bảo vệ thao tác atomic trên buffer, chống ghi trùng thiết bị và quản lý snapshot/flush. Các index Redis như `attendance:open-buffers` và lookup theo user giúp phục vụ danh sách phiên/trạng thái đang mở; Redis không thay thế ràng buộc unique và dữ liệu roster trong PostgreSQL.
- Tham số runtime mặc định: `HTTP_BACKLOG=4096`, `DB_POOL_MAX=15` **mỗi API replica**, Nginx upstream keepalive `128`. Tăng pool làm tăng tổng connection theo số replica; benchmark local chưa chứng minh tăng pool giải quyết được latency burst.
- `APP_ROLE=api | worker | all` tách vòng đời tiến trình: `api` chỉ phục vụ HTTP, `worker` chạy queue attempt, scheduler/reconciler và webhook outbox mà không mở listener, `all` là mặc định khi chạy local trực tiếp. Docker Compose chạy API và worker thành service riêng.
- Riêng route check-in gắn Fastify JSON Schema đã biên dịch trước khi vào Nest pipeline; `coerceTypes` tắt để giữ hành vi không ép kiểu ngầm, dữ liệu sai vẫn trả `ApiResponse` với mã `COMMON_VALIDATION_ERROR`.
- Rate limit production của check-in là **5 request/phút cho mỗi tài khoản** và **5 request/phút cho mỗi cặp tài khoản/thiết bị**; không giới hạn theo IP Wi-Fi dùng chung. Hai bộ đếm được cập nhật bằng một Redis Lua evaluation. Các endpoint đăng nhập chưa xác thực vẫn giữ giới hạn IP/thiết bị.
- Mobile Android xin nonce gắn với user/session/device rồi yêu cầu Google Play Integrity Standard token. Backend xác minh token, package, request hash/nonce, thời gian và verdict thiết bị/app; nonce được consume một lần. Android attestation thất bại không trở thành `VALID`; một số verdict nghiêm trọng bị từ chối, còn thiết bị chưa được xác minh có thể được giữ ở `REVIEW`. Play Integrity cần cấu hình project và chưa được chứng minh trên thiết bị/staging thật trong các benchmark local.
- iOS dùng native Expo module gọi Apple App Attest: tạo khóa trong Secure Enclave, đăng ký attestation object một lần, rồi ký assertion gắn nonce cho mỗi check-in. Backend lưu public key/counter trên `RegisteredDevice` và từ chối assertion không hợp lệ hoặc counter bị phát lại. Cần cấu hình App ID, Apple Root CA và entitlement đúng môi trường; luồng này vẫn cần được xác nhận bằng fixture Apple hợp lệ và thiết bị iOS thật trước production.
- Giảng viên có thể hiển thị QR HMAC ngắn hạn tại `GET /v0/attendance-sessions/:id/dynamic-qr`; app mobile quét và gửi `qrToken` cùng check-in. QR chỉ nâng một số verdict `REVIEW` do vùng biên/accuracy thấp thành `VALID`; không bỏ qua GPS bị từ chối, mock location, device block hoặc attestation.
- Kiểm tra timestamp GPS cho phép dữ liệu cũ tối đa 120 giây và lệch tương lai tối đa 30 giây.
- Lua script bảo đảm tính nguyên tử của thao tác Redis; điều đó **không đồng nghĩa** toàn bộ request có độ trễ sub-millisecond. Kết quả benchmark hiện tại được ghi ở mục 8.
- Redis Compose bật AOF `appendfsync everysec`, RDB snapshot `save 300 100` và `maxmemory-policy noeviction`. `/v0/health` báo trạng thái `degraded` cùng cảnh báo nếu `attendance:attempts:queue` vượt 2.000 phần tử; lỗi không truy vấn được queue được báo là `error`.

### 4.2. Hàng đợi bất đồng bộ Async Staging Queue

Các attempt và bằng chứng liên quan được stage vào Redis để worker ghi theo batch. Redis queue là luồng ghi bất đồng bộ, tách biệt với các lượt đọc context đã được pipeline hóa trên hot path:

- Dữ liệu được stage tạm vào Redis Hash và Sorted Set `attendance:attempts:queue`.
- Worker nền `@Interval(250)` quét hàng đợi mỗi 250ms, gom thành các lô 250 records và thực thi `createMany` với cờ `skipDuplicates: true` xuống PostgreSQL.
- Store chuyển attempt cùng kết quả xử lý, history, device-integrity và audit evidence vào PostgreSQL theo các batch idempotent; `queueId` / `sourceKey` giúp nhận diện retry và tránh bản ghi phụ trùng.
- Queue Redis là staging bất đồng bộ, không phải kho bền vững độc lập. Nếu Redis bị mất trước khi worker ghi xong, dữ liệu chưa flush khỏi queue có thể mất; persistence/AOF và monitoring Redis vẫn là yêu cầu vận hành.

### 4.3. Cơ chế Two-Phase Session Flush sang PostgreSQL

- Sau `closeAt` và khi hết review window (24 giờ ở luồng thông thường), **Redis Job Scheduler** (quản lý phân tán qua Redis ZSET với cơ chế lease/heartbeat và retry) kích hoạt job `attendance-session.flush`. Perf fixture có thể rút ngắn review window chỉ để kiểm thử.
- **Pha 1 (`BEGIN_SESSION_FLUSH_SCRIPT`):** Bật cờ `attendance:buffer-flushing:${sessionId} = 1`, từ chối mọi check-in mới và chụp snapshot toàn bộ danh sách điểm danh qua lệnh `HVALS`.
- **Ghi dữ liệu:** Backend chia nhỏ thành các lô 100 records (`FLUSH_BATCH_SIZE = 100`) và cập nhật hàng loạt xuống bảng `attendance_records` trong PostgreSQL bên trong transaction.
- **Pha 2 (`COMPLETE_SESSION_FLUSH_SCRIPT`):** Sau khi PostgreSQL xác nhận ghi thành công, dọn Redis Hash buffer.
- Khi tạo phiên, roster và attendance records mặc định `absent` được tạo bền vững trước; roster đồng thời được nạp Redis theo lô. Redis phục vụ đường đọc/ghi nhanh, PostgreSQL là căn cứ phục hồi roster và trạng thái cuối cùng.
- Roster được nạp theo batch (tối đa 500 user/lô) bằng thao tác `HSETNX`, tránh ghi đè một check-in đã có nếu khởi tạo được chạy lại.
- Phiên tích hợp chỉ phát webhook `session.finalized` khi finalize thành công; bản ghi outbox được tạo trong transaction chốt sổ để không tách rời trạng thái dữ liệu với sự kiện.

### 4.4. Thẩm định Geofence & Mỏ neo kép (Dual-Anchor)

- Tính khoảng cách theo công thức Haversine mặt cầu ($R = 6.371.000\text{ m}$).
- Phân định 3 vùng hình học theo sai số GPS: $\text{INSIDE}$ ($d + \epsilon \le r$), $\text{OUTSIDE}$ ($d - \epsilon > r$), $\text{UNCERTAIN}$ ($|d - r| \le \epsilon$). Trường hợp chắc chắn ngoài geofence hoặc mock location bị từ chối.
- **Mỏ neo kép (Dual-Anchor):** Anchor chính là geofence của Building/session; anchor hỗ trợ là vị trí mới nhất của giảng viên đã xác minh (`LecturerLocationVerification`). Với điểm đo vùng biên, verdict gần giảng viên (`NEAR`, mặc định ≤25m) có thể mở đường `REVIEW` (`NEAR_LECTURER`), không tự động chuyển thành `VALID`. Kết quả `FAR`/`NO_DATA`, GPS accuracy và integrity coefficient cùng ảnh hưởng tới `REVIEW` hoặc `REJECTED`.
- Điểm confidence hiện dùng trọng số integrity 35, mock 25, location 40, với ngưỡng `VALID` ≥80, `REVIEW` ≥60, thấp hơn là `REJECTED`; các điều kiện cứng (mock/ngoài vùng, device blocked, unsupported attestation) có thể từ chối trước bước tính điểm.

### 4.5. Reconciler phục hồi phiên chưa chốt

`SessionFlushReconcilerService` chạy mỗi 60 giây và tìm các phiên `open`/`closed` chưa có `finalizedAt`, quá hạn review window 24 giờ cộng đệm an toàn 2 phút. Nó dùng Redis lease phân tán 120 giây, gia hạn mỗi 30 giây, và xử lý tối đa 50 phiên mỗi lượt. Với mỗi phiên đến hạn, service gọi lại luồng flush hiện có; thao tác finalization/outbox có tính idempotent. Vì roster/attendance defaults đã được lưu ở PostgreSQL trước khi nạp Redis, reconciler có thể hoàn tất phiên ngay cả khi key scheduler hoặc buffer Redis không còn. Lỗi từng session được ghi log để lượt kế tiếp thử lại.

### 4.6. Sửa trạng thái thủ công & AuditLog

`PATCH /v0/attendance-sessions/:sessionId/records/:userId/status` nhận trạng thái `present`, `absent`, `late` hoặc `excused` cùng lý do bắt buộc 5–500 ký tự. Endpoint yêu cầu JWT và role `organizer` (chủ phiên) hoặc `admin`.

- Nếu phiên còn ở Redis buffer, cập nhật qua Lua nguyên tử và gán `updateBy` cho actor để check-in sinh viên không ghi đè điều chỉnh.
- Nếu đã ở PostgreSQL, repository cập nhật trong transaction.
- Cả hai đường ghi audit event bất biến `ATTENDANCE_STATUS_OVERRIDDEN` với giá trị cũ/mới, actor và lý do. Có thể truy nguyên thay đổi qua AuditLog/history.
- Admin Dashboard cung cấp dialog sửa trạng thái và export `.xlsx` hai sheet: `Tong_Hop_Phien` (tên phiên, giảng viên, thời gian, địa điểm/tọa độ, số lượng theo status và tỷ lệ chuyên cần) và `Danh_Sach_Diem_Danh` (STT, mã SV, họ tên, đơn vị, trạng thái, giờ check-in, khoảng cách GPS, thiết bị, ghi chú/review note).

### 4.7. Hạ tầng triển khai & Cách hệ thống hấp thụ tải

#### Sơ đồ luồng request và luồng ghi

```text
Mobile Client / Admin Dashboard
              |
              v
     Nginx Load Balancer
   backlog=4096, keepalive=128
              |
              v
      +--------------------+
      | backend-api x N    |
      | APP_ROLE=api       |
      | Fastify / NestJS   |
      +--------------------+
              |
      Redis pipeline + Lua
      /        |         \
 session    attendance   attempt queue
 context    hot buffer   + rate-limit/cache
      \        |         /
              |
       backend-worker
       APP_ROLE=worker
       /              \
 attempt/audit      session flush,
 batch persistence  scheduler/reconcile
       \              /
        PostgreSQL
```

Sơ đồ thể hiện cách triển khai Compose hiện có, không phải topology HA production. `docker-compose.yml` khởi chạy một service `backend-api`, một `backend-worker`, một PostgreSQL, một Redis và một Nginx; không cấu hình tự động scale hoặc failover cho database/proxy. Stack benchmark tách biệt dùng ba API replica và một worker để đo khả năng scale ngang của lớp HTTP. Nginx dùng DNS Docker động, upstream keepalive và chuyển tiếp tới API; worker không mở HTTP listener.

#### Tải được tiếp nhận và xử lý như thế nào

1. **Tiếp nhận kết nối:** Nginx chấp nhận kết nối qua `listen backlog=4096`, phân phối request đến các địa chỉ API trong upstream và tái sử dụng tối đa 128 kết nối keepalive. `HTTP_BACKLOG=4096` cấu hình hàng đợi accept của API. Đây là giới hạn hàng đợi/kết nối, không phải cam kết 4.096 request/giây hay một mức VU cố định.
2. **Xác thực và kiểm tra payload:** API chạy Fastify/NestJS, JWT, rate limit và Fastify JSON Schema đã biên dịch cho route check-in. JSON sai kiểu không bị âm thầm ép kiểu. Rate limit check-in production là 5 request/phút theo tài khoản và 5 request/phút theo cặp tài khoản/thiết bị; các bộ đếm dùng Redis.
3. **Đọc context trên hot path:** API đọc session context, lecturer anchor, device trust và roster marker bằng một Redis pipeline. Với fixture benchmark đã pre-warm, các fallback DB được instrument bằng `checkInDatabaseReads` bằng 0. Cache miss không được hiểu là dữ liệu hợp lệ: một số đường fail-closed, còn fallback lecturer anchor được đếm riêng.
4. **Ghi nhận đồng bộ vào Redis:** Check-in cập nhật attempt và attendance hot buffer qua Redis/Lua scripts có tính nguyên tử, chống ghi trùng và giữ trạng thái nhất quán giữa các request cạnh tranh. API không chờ mỗi attempt/audit evidence được ghi tuần tự vào PostgreSQL trước khi hoàn thành luồng staging.
5. **Ghi bền vững bất đồng bộ:** Worker đọc attempt queue mỗi 250 ms, tối đa 250 attempt trên mỗi shard/lô, rồi batch insert các attempt, history, device-integrity và audit evidence vào PostgreSQL. `queueId` cùng `skipDuplicates` hỗ trợ retry idempotent. `WORKER_SHARDS=1` giữ hành vi một shard; khi tăng số shard, worker dùng `sessionId % WORKER_SHARDS` để phân vùng queue và khóa Redis theo shard. Mọi API và worker phải dùng cùng một giá trị `WORKER_SHARDS`; dừng toàn bộ tiến trình API/worker trước khi đổi shard count. Worker đầu tiên sẽ lập chỉ mục lại các attempt đang chờ một cách atomic từ queue toàn cục.
6. **Chốt attendance record:** Attendance records đang mở được giữ trong Redis hot buffer; sau khi session đóng và review window kết thúc, scheduler bắt đầu two-phase flush sang PostgreSQL theo lô 100. PostgreSQL giữ roster/default `absent` và là nguồn dữ liệu bền vững; Redis phục vụ đường nóng và staging.

#### Cấu hình đo tải Phase 1 và ý nghĩa số liệu

| Thành phần trong perf stack | Cấu hình lượt đo Phase 1 |
|---|---|
| Nginx | Một load balancer; upstream tới 3 API; backlog 4.096, keepalive 128 |
| Backend API | 3 replica, mỗi replica giới hạn 2 CPU / 1 GiB RAM; `DB_POOL_MAX=15` mỗi process |
| Background worker | 1 process `APP_ROLE=worker`, giới hạn 2 CPU / 1 GiB RAM |
| PostgreSQL | Một container, giới hạn 1,5 CPU / 1.536 MiB RAM |
| Redis | Một container, giới hạn 1 CPU / 512 MiB RAM; AOF `everysec`, RDB `save 300 100`, `noeviction` |
| Workload | 100 request warm-up, sau đó burst 1.000 VU; review window rút ngắn chỉ trong perf fixture |

`1.000 VU` là 1.000 virtual users đồng thời trong kịch bản k6, **không đồng nghĩa 1.000 request/giây**. Kết quả lượt Phase 1 local: warm-up 100/100 thành công với `server_request_ms` p95 43,23 ms; burst 1.000 VU thành công 1.000/1.000, 0% lỗi HTTP và 3.000/3.000 checks, nhưng `server_request_ms` p95 tăng lên 401,92 ms và HTTP p95 là 4,60 giây — vượt checkpoint p95 250 ms và mục tiêu nội bộ 60 ms. CPU peak API quan sát khoảng 113–168% trên mỗi replica theo giới hạn 2 CPU. Kết quả này chứng minh luồng xử lý và tính toàn vẹn dữ liệu dưới workload đó, **không chứng minh SLA latency đạt hoặc xác lập công suất production an toàn**.

Trước/sau flush, verifier xác nhận đủ 1.000 attempt/attendance record, `checkInDatabaseReads=0` trong counter được theo dõi, không còn buffer/queue tồn đọng và không có record trùng. Đây là phép đo trên Docker Desktop local; overhead proxy, scheduler của host, CPU contention và cấu hình máy có thể ảnh hưởng đáng kể đến end-to-end p95. Các số liệu từng lượt khác nhau không nên so sánh như A/B nếu cấu hình và điều kiện chạy không đồng nhất; bảng kết quả chi tiết nằm ở mục 8 và [báo cáo perf](./server/attendance/perf/README.md).

#### Giới hạn chịu tải và vận hành

- **API scale ngang được, nhưng chưa có auto-scaling:** benchmark Compose chủ động scale ba API replica. Root Compose và cấu hình triển khai hiện tại chưa khai báo autoscaler, health-based orchestration nhiều node hoặc multi-zone failover.
- **Database connection pool tăng theo process:** `DB_POOL_MAX=15` áp dụng cho từng API process. Ba API có thể tạo tối đa 45 connection từ pool API nếu các pool mở hết; worker và migration process còn có thể cần thêm connection. Không tăng pool chỉ dựa trên một lượt benchmark: pool 30 chưa loại bỏ p95 burst cao.
- **Backpressure và telemetry:** `/v0/health` phân biệt `degraded` với `overloaded`; check-in trả HTTP 503, `ATTENDANCE_SYSTEM_OVERLOADED` và `Retry-After: 5` khi backlog vượt ngưỡng cấu hình. `/health/metrics` xuất backlog, tổng database fallback reads, batch flush duration, HTTP latency, outcome rates và Event Loop p95/p99/utilization. Mẫu Prometheus/Grafana nằm trong `infra/monitoring/`.
- **Redis persistence không đồng nghĩa HA:** Base Compose vẫn chạy một Redis instance. `docker-compose.ha.yml` là cấu hình tham khảo riêng cho một master, hai replica và ba Sentinel; ứng dụng dùng `REDIS_SENTINELS`, `REDIS_MASTER_NAME` và tùy chọn `REDIS_SENTINEL_PASSWORD` khi kết nối qua Sentinel, còn `REDIS_HOST`/`REDIS_PORT` tiếp tục là chế độ mặc định standalone. `noeviction` tránh loại bỏ key im lặng khi chạm ngưỡng memory; khi Redis hết bộ nhớ, ghi mới có thể lỗi và cần monitoring/xử lý.
- **Công suất hiện được xác nhận có giới hạn phạm vi:** benchmark chạy local Docker Desktop, không phải Linux native hoặc staging/production. Cần nhiều lượt lặp có điều kiện đồng nhất, telemetry CPU/queue/DB đầy đủ và kiểm thử trên Linux trước khi công bố ngưỡng VU/RPS hoặc SLA production.

---

## 5. CẤU TRÚC THƯ MỤC MONOREPO

```text
gps-attendance/
├── packages/
│   └── shared/                       # @gps-attendance/shared: API contracts, DTOs, error codes
├── server/
│   └── attendance/                   # NestJS 11 API
│       ├── prisma/                   # Prisma 7 schema & migrations
│       ├── perf/                     # k6 scripts, compose stack & guide
│       ├── scripts/                  # prepare-load.ts, verify-load.ts
│       └── src/
│           ├── auth/, account/       # Login, JWT, refresh rotation, accounts
│           ├── attendance-check-in/  # Check-in, attempt queue, challenge
│           ├── attendance-record/    # Redis hot buffer, flush, history, overrides
│           ├── attendance-sessions/  # Sessions, roster, reviews, reconciler
│           ├── attendance-validation/# Geofence, Dual-Anchor, score/timestamp
│           ├── common/               # Database, guards, audit, Play Integrity
│           ├── device-trust/         # Registered device trust state
│           ├── integration/          # API key, sync API, webhook outbox worker
│           ├── job-scheduler/        # Redis ZSET scheduler and leases
│           ├── location-registry/    # Campus, Building, Room management
│           ├── units/, users/, tags/ # Organization & user profile
│           └── redis/, health/       # Redis access, metrics and health
├── client/
│   ├── admin-dashboard/              # React 19 + Vite Admin Web
│   │   └── src/                      # Pages, API clients, Leaflet map, Excel export
│   └── mobile-client/                # React Native + Expo SDK 54
│       └── src/app/                  # Expo Router: tabs, attendance, history, profile
├── docs/
│   ├── conventions/                  # API, modules, auth, naming, role conventions
│   └── integration/                  # OpenAPI 3.1 integration contract
├── docker-compose.yml                # Compose ứng dụng; yêu cầu POSTGRES_PASSWORD/JWT_SECRET
├── docker-compose.perf.yml           # Stack chạy Benchmark cô lập (3 API + Nginx)
├── .env.example                      # Mẫu biến môi trường Compose (thay placeholder trước khi chạy)
├── nginx.conf                        # Cấu hình cân bằng tải Dynamic Upstream
├── Phan_Tich_He_Thong.md             # Báo cáo kỹ thuật phân tích toàn diện V2.5
└── package.json                      # Workspace Scripts gốc
```

### 5.1. Admin Dashboard

- **Location Registry:** Quản lý Campus/Building/Room; Building cần hiệu chuẩn và `verified` trước khi được dùng làm tọa độ/radius của phiên.
- **Học vụ & roster:** Quản lý Unit tree, users/tags, Course/AcademicTerm/CourseSection, enrollment và timetable. Bộ lọc người tham gia có thể kết hợp criteria tổ chức với danh sách lớp học phần.
- **Tạo/chỉnh sửa phiên:** Wizard chọn lớp/slot/địa điểm; modal Leaflet cho phép kéo tâm và handle bán kính, radius được snap theo bước 10m. Khi session đã `open`, UI chỉ gửi trường được phép như `closeAt`; server vẫn xác thực độc lập.
- **Theo dõi phiên:** Trang chi tiết tải roster, smart-poll trạng thái phiên và cho phép chủ phiên/admin review. Có dialog đổi trạng thái thủ công kèm lý do bắt buộc và nút xuất báo cáo Excel hai sheet.
- **Các màn quản trị khác:** Dashboard/statistics, sessions, users, devices, units/tags, location registry, course sections, message/notifications và login.

### 5.2. Mobile Client

- Expo Router có tab chính `index` (phiên trong ngày/check-in), `schedule`, `history` và `profile`; các route phụ gồm login, session detail, attendance location, profile details và notifications.
- Luồng check-in thu thập tọa độ/accuracy/mock flag, thông tin thiết bị, request nonce và Android Play Integrity token; location permission hoặc attestation error được báo thay vì âm thầm coi là xác thực thành công.
- Device ID được lưu qua lớp storage bảo mật của ứng dụng; access/refresh token được quản lý trong auth provider. Logout gọi API thu hồi token và luôn dọn token local.
- Lịch sử có filter trạng thái/học kỳ và điều hướng đến chi tiết phiên. Dev screen/reset device ID chỉ mở khi build là `__DEV__` **và** `EXPO_PUBLIC_ENABLE_DEV_TOOLS=true`; không đưa công cụ kiểm thử vào cấu hình production.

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
APP_ROLE=all
NODE_ENV=development
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/gps_attendance?schema=public"
REDIS_HOST="localhost"
REDIS_PORT=6379
JWT_SECRET="<replace-with-a-long-random-secret>"
REFRESH_TOKEN_SECRET="<replace-with-a-different-long-random-secret>"
CORS_ORIGIN="http://localhost:5173,http://localhost:8081"
```

Policy điểm danh được nạp một lần khi API/worker khởi động. Khi chạy backend trực tiếp, đặt `ATTENDANCE_POLICY_PATH` thành đường dẫn JSONC (mặc định local trỏ tới `config/attendance-policy.example.jsonc`). Root Docker Compose mount file từ `ATTENDANCE_POLICY_FILE` vào `/run/config/attendance-policy.jsonc`; để dùng policy tùy chỉnh, sao chép mẫu thành file riêng, cập nhật `ATTENDANCE_POLICY_FILE` trong `.env`, rồi khởi động lại API/worker. Không cần build lại image. Nếu bỏ `ATTENDANCE_POLICY_PATH`, ứng dụng dùng policy mặc định; nếu file được cấu hình nhưng không đọc được hoặc schema không hợp lệ, ứng dụng dừng khởi động. Xem [mẫu policy](./server/attendance/config/attendance-policy.example.jsonc) và [checklist nghiệm thu attestation staging](./docs/ATTESTATION_STAGING_CHECKLIST.md).

Các trường đang được áp dụng từ policy gồm trọng số/ngưỡng confidence score, cửa sổ review và giới hạn request toàn cục/theo tài khoản/thiết bị. Các trường policy khác còn giữ trong mẫu để bảo toàn tài liệu trước đây nhưng chưa thay đổi hành vi runtime. Các decorator `@Throttle` theo route cụ thể vẫn giữ nguyên giới hạn riêng để không làm yếu bảo vệ hiện có.

Mobile Client có [`.env.example`](./client/mobile-client/.env.example): đặt `EXPO_PUBLIC_API_URL` thành URL mà thiết bị truy cập được (IP LAN hoặc HTTPS tunnel); Android Play Integrity cần `EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER`. Mặc định `EXPO_PUBLIC_ENABLE_DEV_TOOLS=false`. Không đưa secrets vào biến `EXPO_PUBLIC_*`; các giá trị này được đóng vào bundle client.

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

Chạy backend trực tiếp mặc định `APP_ROLE=all` để tiện phát triển local. Trong Docker Compose, API và worker được tách thành `backend-api` và `backend-worker`; chỉ API mở HTTP listener.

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
| **Auth** | `POST` | `/v0/user/auth/login` | Public + rate limit | Đăng nhập `participant` |
| **Auth** | `POST` | `/v0/user/auth/refresh` | Refresh token | Xoay vòng token; chỉ chấp nhận participant |
| **Auth** | `POST` | `/v0/user/auth/logout` | Token tùy chọn | Thu hồi refresh family và blacklist access/JTI |
| **Auth** | `POST` | `/v0/admin/auth/login` | Public + rate limit | Đăng nhập `organizer` / `admin` |
| **Auth** | `POST` | `/v0/admin/auth/refresh` | Refresh token | Xoay vòng token; chỉ organizer/admin |
| **Auth** | `POST` | `/v0/admin/auth/logout` | Token tùy chọn | Thu hồi refresh family và blacklist access/JTI |
| **User** | `GET` | `/v0/users/me` | Logged In | Lấy thông tin hồ sơ cá nhân hiện tại |
| **User** | `GET` | `/v0/users` | `admin` | Lấy danh sách toàn bộ người dùng |
| **Account**| `POST` | `/v0/accounts` | `admin` | Tạo tài khoản đăng nhập mới |
| **Session**| `POST` | `/v0/attendance-sessions` | `organizer`, `admin` | Tạo phiên điểm danh mới (nạp roster vào Redis) |
| **Session**| `POST` | `/v0/attendance-sessions/:id/lecturer-location-verification` | `organizer`, `admin` | Ghi nhận anchor GPS của giảng viên, không đổi tâm phiên |
| **Check-in**| `POST` | `/v0/attendance/attestation-challenge` | `participant` | Cấp nonce một lần gắn user/session/device |
| **Check-in**| `POST` | `/v0/attendance/check-in` | `participant` | Gửi GPS, thiết bị và bằng chứng attestation |
| **Session**| `GET` | `/v0/attendance-sessions/me` | JWT | Danh sách phiên của participant kèm trạng thái cá nhân |
| **Live session** | `GET` | `/v0/attendance-sessions/:id/live-attendance` | Chủ phiên (`organizer`) hoặc `admin` | Poll snapshot roster; hỗ trợ `ETag` / `If-None-Match` và trả `304 Not Modified` khi version không đổi |
| **Session detail** | `GET` | `/v0/attendance-sessions/:id/detail` | JWT + quyền domain | Tải chi tiết phiên và danh sách record cho Dashboard |
| **Review** | `POST` | `/v0/attendance-sessions/:id/attempts/:attemptId/review` | Chủ phiên (`organizer`) hoặc `admin` | Phê duyệt hoặc từ chối một attempt `REVIEW` |
| **Override** | `PATCH` | `/v0/attendance-sessions/:sessionId/records/:userId/status` | Chủ phiên (`organizer`) hoặc `admin` | Đổi present/absent/late/excused, lý do bắt buộc và audit |
| **History** | `GET` | `/v0/attendance/records/mine` | JWT | Lịch sử chi tiết của participant hiện tại |
| **History** | `GET` | `/v0/attendance/records/summary` | JWT | Tổng quan chuyên cần cá nhân |
| **Registry**| `GET` | `/v0/location-registry/buildings` | Logged In | Lấy danh mục tòa nhà, bán kính và tọa độ geofence |
| **Integration** | `PUT` | `/v1/integration/units` | `X-Api-Key` | Đồng bộ cây Unit theo `externalCode`, tối đa 2.000 mục/request |
| **Integration** | `PUT` | `/v1/integration/users` | `X-Api-Key` | Đồng bộ tối đa 500 hồ sơ, không tạo Account |
| **Integration** | `POST` | `/v1/integration/sessions` | `X-Api-Key` | Tạo phiên với tối đa 5.000 studentCodes; idempotent theo client/externalId |
| **Integration** | `GET` | `/v1/integration/sessions/:externalId` | `X-Api-Key` | Đọc trạng thái phiên |
| **Integration** | `GET` | `/v1/integration/sessions/:externalId/records` | `X-Api-Key` | Đọc records kèm cờ `finalized` |
| **Integration** | `POST` | `/v1/integration/sessions/:externalId/cancel` | `X-Api-Key` | Hủy phiên pending/open; phiên đã đóng trả 409 |

---

Integration API băm SHA-256 API key đã cấp, so sánh an toàn thời gian hằng và giới hạn mặc định 60 request/phút/client bằng Redis sliding window (429 có `Retry-After`). `PUT /units` sắp xếp dependency cha/con trước upsert; `PUT /users` cô lập lỗi theo từng phần tử. `POST /sessions` trả 201 khi tạo mới, 200 khi nội dung canonical giống nhau, 409 khi `externalId` được dùng cho nội dung khác và 422 kèm mã user không tồn tại/không đúng role.

Live snapshot lưu version counter trong Redis và trả `ETag: "v{version}"`; khi `If-None-Match` khớp, controller trả `304` trước khi đọc toàn bộ attendance hash hoặc serialize roster. Admin Dashboard gửi ETag ở các lần polling tiếp theo và giữ nguyên roster khi nhận `304`.

Khi phiên tích hợp finalize, transaction tạo webhook outbox `session.finalized`. Worker gửi `X-Event-Id`, `X-Event-Type`, `X-Timestamp` và `X-Signature: sha256=<hex>`; chữ ký là HMAC-SHA256 (`X-Timestamp + "." + rawBody`). Request timeout là 10 giây, retry exponential (1s tăng lũy thừa, tối đa 60s giữa các lần) đến tối đa 8 lần. Contract đầy đủ nằm tại [integration-openapi.yaml](./docs/integration/integration-openapi.yaml).

## 8. KIỂM THỬ CHỊU TẢI VỚI K6 (BENCHMARK 1.000 VÀ 1.200 VUS)

Hệ thống tích hợp sẵn bộ kiểm thử hiệu năng độc lập trong file [`docker-compose.perf.yml`](./docker-compose.perf.yml), sử dụng công cụ **k6** để bắn tải đồng thời 1.200 sinh viên check-in:

```powershell
# 1. Khởi động cụm cô lập với 3 API replicas và Nginx trên cổng 3100
docker compose -f docker-compose.perf.yml up --build -d --scale backend-api=3 backend-api backend-worker load-balancer

# 2. Tạo fixture 20 lớp × 60 sinh viên; rút ngắn thời gian chỉ trong perf test
docker compose -f docker-compose.perf.yml run --rm `
  -e LOAD_USERS=1200 `
  -e LOAD_SESSIONS=20 `
  -e LOAD_SESSION_MINUTES=2 `
  -e LOAD_REVIEW_WINDOW_SECONDS=10 `
  prepare

# `run prepare` có thể scale API xuống một replica; khôi phục 3 replicas trước khi bắn tải
docker compose -f docker-compose.perf.yml up -d --scale backend-api=3 backend-api backend-worker load-balancer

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

### Kết quả baseline: một phiên × 1.000 sinh viên (01/12/2026)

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

### A/B đường nóng và chẩn đoán p95 (local Docker Desktop, 02/12/2026)

- **Môi trường:** 1 session × 1.000 sinh viên, 3 backend replicas (giới hạn 2 CPU / 2 GiB mỗi replica), PostgreSQL giới hạn 2 CPU / 2 GiB, Redis giới hạn 1 CPU / 512 MiB. So sánh `DB_POOL_MAX=15` với `DB_POOL_MAX=30`; mỗi lượt dùng fixture mới.
- **Burst, pool 15:** 1.000/1.000 check-in thành công, 0% lỗi HTTP, 3.000/3.000 checks; p50 **2,31 giây**, p95 **4,89 giây**. API `server_handler_ms` p95 **209 ms**, `server_request_ms` p95 **226 ms**, trong khi `X-Upstream-Header-Time` p95 **4.859 ms**.
- **Burst, pool 30:** 1.000/1.000 thành công, 0% lỗi HTTP, 3.000/3.000 checks; p50 **1,84 giây**, p95 **4,50 giây**. API handler p95 **245 ms**, request p95 **263 ms**, upstream-header p95 **4.501 ms**. Chênh lệch p95 chỉ **0,39 giây (~8%)** trong một lượt đo mỗi cấu hình; đây chưa phải kết quả lặp đủ để khẳng định cải thiện có ý nghĩa.
- **Read, 100 VU trong 15 giây:** pool 15 đạt 7.928 request, p50 **59,98 ms**, p95 **594,87 ms**; pool 30 đạt 22.892 request, p50 **43,45 ms**, p95 **156,36 ms**. Cả hai lượt đều 0% lỗi và mọi check đọc session thành công. Đây là API đọc session, không phải phép đo Redis-only.
- **Tính toàn vẹn:** `verify-load.ts` trước flush xác nhận `buffer=1000`, `bufferPresent=1000`, `postgres=0`; sau flush xác nhận `postgres=1000`, `postgresPresent=1000`, `buffer=0`, pending/queued bằng 0, không trùng record; outbox payload có đủ 1.000 record ở cả hai lượt.
- **Chẩn đoán:** tăng pool không xóa được độ trễ burst. Trong các mẫu `docker stats` quanh tải, backend chạm khoảng **200% CPU** trên giới hạn 2 CPU; PostgreSQL ở dưới giới hạn CPU của container. Đồng thời p95 đo bên ngoài proxy khoảng 4,5–4,9 giây nhưng `server_request_ms` p95 chỉ khoảng 0,23–0,26 giây. Bằng chứng hiện nghiêng về cạnh tranh CPU/lập lịch và overhead Docker Desktop/proxy-k6 hơn là pool PostgreSQL hoặc các lượt duyệt REVIEW; chưa đủ để quy kết chính xác một thành phần duy nhất.
- **Quyết định:** giữ mặc định `DB_POOL_MAX=15`, chưa tách pool đọc/duyệt. Pool 30 làm tăng trần kết nối tổng từ 45 lên 90 trên ba replicas nhưng chỉ cải thiện nhẹ p95 burst trong một cặp đo. Các lệnh k6 đặt ngưỡng chẩn đoán `P95_MS=6000` để thu thập latency; điều này không có nghĩa đạt SLA 250 ms/50 ms.

### A/B Fastify + Redis Pipeline (local Docker Desktop, 02/12/2026)

Lượt đối chứng dùng 1.000 VU, 3 API replicas (2 CPU / 1 GB mỗi replica), PostgreSQL (1,5 CPU / 1.536 MB), Redis (1 CPU / 512 MB), review window 10 giây. Fixture cuối được mở trong 3 phút để xác minh được cả hai pha flush.

| Chỉ số | Express baseline | Fastify + Redis Pipeline | Thay đổi |
|---|---:|---:|---:|
| `server_request_ms` p50 | 29,87 ms | 31,27 ms | +4,7% |
| `server_request_ms` p95 | 117,18 ms | 98,21 ms | -16,2% |
| `server_handler_ms` p95 | Chưa có số liệu đối chứng | 92 ms | Chưa kết luận |
| `http_req_duration` p50 | 811,99 ms | 1,20 s | Xấu hơn |
| `http_req_duration` p95 | 1,64 s | 1,97 s | +20,1% |
| Lỗi HTTP check-in | 0% | 0% (0/1.000) | Không đổi |

- k6 ghi nhận 1.000/1.000 check-in thành công và 100% functional checks; lệnh vẫn trả mã 99 do ngưỡng `http_req_duration` p95 `<50 ms` không đạt.
- `before-flush`: `bufferPresent=1000`, `persistedAttempts=1000`, `postgres=0`, pending/queued = 0, `checkInDatabaseReads=0`.
- `after-flush`: `postgres=1000`, `postgresPresent=1000`, `buffer=0`, pending/queued = 0, `duplicateRecords=0`, một session finalized và một outbox delivery chứa đủ 1.000 records.
- `docker stats` trong burst ghi nhận CPU/RAM peak: backend-1 **14,39% / 278,8 MiB**, backend-2 **13,75% / 218,2 MiB**, backend-3 **129,51% / 265 MiB**. Không có CPU peak Express được lưu trong cùng điều kiện tải nên chưa thể khẳng định mức giảm 30–40%. Chi tiết nằm trong [perf benchmark report](./server/attendance/perf/README.md).
- Kết luận: Zero-DB và integrity đạt; latency nội bộ p95 có cải thiện so với baseline nhưng vẫn cao hơn mục tiêu 60–75 ms, p50 vẫn trên 20 ms và end-to-end p95 chưa cải thiện.

### Kết quả Phase 1: warm-up và tách API/Worker (local Docker Desktop, 03/12/2026)

- **Cấu hình:** 3 API (`APP_ROLE=api`, 2 CPU / 1 GB mỗi replica) và 1 worker (`APP_ROLE=worker`), PostgreSQL 1,5 CPU / 1.536 MB, Redis 1 CPU / 512 MB, review window 10 giây.
- **Warm-up:** 100/100 check-in thành công, 0% lỗi, 300/300 checks; `server_request_ms` p50 **33,43 ms**, p95 **43,23 ms**; HTTP p50 **112,53 ms**, p95 **168,32 ms**.
- **Burst 1.000 VU sau warm-up:** 1.000/1.000 thành công, 0% lỗi, 3.000/3.000 checks. `server_request_ms` p50 **126,62 ms**, p95 **401,92 ms**; `server_handler_ms` p95 **359,3 ms**; HTTP p50 **2,26 giây**, p95 **4,60 giây**. k6 trả mã 99 vì ngưỡng latency p95 `<50 ms` không đạt; mục tiêu Phase 1 `<60 ms` cũng không đạt.
- **Tài nguyên lấy mẫu bằng `docker stats`:** API-1 peak **168,07% / 236,8 MiB**, API-2 **113,19% / 236,7 MiB**, API-3 **120,18% / 216,1 MiB**; worker **101,19% / 267,4 MiB**. Không có số đo Express cùng lượt/resource limit để kết luận mức giảm CPU.
- **Before-flush:** `bufferPresent=1000`, `persistedAttempts=1000`, `postgres=0`, pending/queued = 0, `checkInDatabaseReads=0`.
- **After-flush:** `postgres=1000`, `postgresPresent=1000`, `buffer=0`, pending/queued = 0, `duplicateRecords=0`, 1 finalized session và 1 webhook delivery có 1.000 records.
- Warm-up đạt nhưng không dự đoán được tải burst: p95 của lượt 1.000 VU cao hơn lượt Phase 1 trước đó. Toàn vẹn dữ liệu đạt; **latency chưa nghiệm thu**. Chi tiết ở [báo cáo perf](./server/attendance/perf/README.md).

### Các kịch bản k6 có sẵn

Trong stack cô lập, `check-in.js`/`burst.js` bắn burst, `rate.js` tạo arrival rate ổn định, `check-in-race.js` kiểm tra race, `read.js` đo đọc session và `roster.js` đo live snapshot 1.000 dòng. Chọn script bằng `--entrypoint k6`; ví dụ:

```powershell
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e LOAD_VUS=1000 -e RATE_PER_SEC=100 -e RATE_DURATION_SECONDS=10 `
  --entrypoint k6 load run /scripts/rate.js
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e READ_VUS=100 -e LOAD_DURATION=30s `
  --entrypoint k6 load run /scripts/read.js
docker compose -f docker-compose.perf.yml run --rm --no-deps `
  -e ROSTER_VUS=5 -e LOAD_DURATION=30s `
  --entrypoint k6 load run /scripts/roster.js
```

`prepare-load.ts` đánh dấu fixture là phiên tích hợp để `verify-load.ts` đối chiếu `finalizedAt`, số outbox event và số record có trong payload; endpoint webhook trong fixture chỉ loopback và không gửi dữ liệu ra dịch vụ ngoài.

### Trạng thái production

Chưa nghiệm thu production: cần benchmark Linux native và xác minh truy vấn DB/telemetry tích hợp. Google Play Integrity và Apple App Attest đã có luồng tích hợp nhưng chưa được xác nhận trên thiết bị thật/staging; riêng App Attest còn cần kiểm chứng attestation chain với fixture hợp lệ. Không bật `LOAD_TEST_MODE` ngoài stack test và không dùng `deviceId` thay cho chứng thực phần cứng.

### Demo check-in trên Expo Go

Expo Go không có native module Play Integrity. Client tự nhận diện Expo Go và chỉ trong `__DEV__` mới dùng demo token; không cần cờ mobile riêng. Để backend chấp nhận token demo, đặt `ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS=true` trong môi trường backend development rồi khởi động lại backend. Backend chỉ chấp nhận token khi `NODE_ENV` chưa đặt hoặc là `development`, và dừng bootstrap nếu cờ này bật trong production. Bản ghi sẽ có verdict/lý do `EXPO_GO_DEMO_ATTESTATION_BYPASSED`; đây không phải bằng chứng Play Integrity, chỉ dành cho demo và không dùng cho staging/production. Khi chạy custom dev client hoặc bản phát hành, cần cấu hình project number thật và dùng Play Integrity thật.

Thiết bị có trạng thái `TRUSTED` do admin duyệt được miễn mọi lỗi attestation để tiếp tục check-in, ngoại trừ trạng thái thiết bị `BLOCKED`. Lượt điểm danh vẫn lưu verdict attestation gốc cùng `DEVICE_ATTESTATION_FAILED` và `DEVICE_ATTESTATION_WAIVED_BY_ADMIN` để đối soát quyết định duyệt.

---

## 9. HƯỚNG DẪN KIỂM THỬ & TRẠNG THÁI NGHIỆM THU

### Các lệnh build và test

```powershell
# Build shared package, backend và Admin Dashboard
pnpm build

# Backend unit tests và E2E tests
pnpm --filter @gps-attendance/attendance test -- --runInBand
pnpm --filter @gps-attendance/attendance test:e2e -- --runInBand

# Mobile lint/type validation
pnpm --filter @gps-attendance/mobile-client lint
pnpm --filter @gps-attendance/mobile-client exec tsc --noEmit
```

Admin Dashboard có các file unit test dùng Node test runner nhưng hiện chưa khai báo `test` script trong `client/admin-dashboard/package.json`; không nên giả định `pnpm --filter @gps-attendance/admin-dashboard test` đã được cấu hình. Khi chạy test suite, dùng Node runtime hỗ trợ trực tiếp TypeScript test files hoặc gọi runner phù hợp với cấu hình workspace.

### Kết quả xác minh gần nhất

- Backend unit tests: **222 passed, 3 skipped**; backend build thành công.
- Backend E2E: **20/20 passed** (5/5 suites) khi đặt `APP_ROLE=all` và dùng Redis test cô lập ở cổng 6380; Redis hiện hữu không bị xóa hoặc reset.
- Docker Compose configs và perf image build thành công; kiểm thử perf ghi nhận 0% lỗi HTTP và toàn vẹn dữ liệu/Zero-DB đạt trước, sau flush, nhưng không đạt mục tiêu latency.
- Admin Dashboard lần xác minh trước: production build thành công; Node test runner **125 passed, 0 failed** (không chạy lại trong lượt Phase 1 này).
- `git diff --check` sạch tại thời điểm xác minh.
- Build Admin phát ra cảnh báo non-fatal về một bundle chunk lớn hơn 500 kB. Đây là cảnh báo tối ưu hóa tải trang, không phải lỗi build.
- Kết quả trên xác nhận backend/Admin và Package 5A theo workspace hiện tại; không được diễn giải thành mobile device acceptance, production deployment, hoặc đạt SLA hiệu năng.

## 10. TÀI LIỆU QUY ƯỚC & BÁO CÁO KỸ THUẬT LIÊN QUAN

- [Báo Cáo Hoàn Thành Hợp Nhất Dự Án V2.5 (Phan_Tich_He_Thong.md)](./Phan_Tich_He_Thong.md)
- [Quy ước Chuẩn hóa API Response & Error Codes](./docs/conventions/api-response.md)
- [Quy ước Xác thực & Auth Guards](./docs/conventions/auth-guards.md)
- [Quy ước Cấu trúc Module NestJS & DI](./docs/conventions/module-structure.md)
- [Quy ước Đặt tên & Phong cách Lập trình](./docs/conventions/naming.md)
- [Quy ước Ba Role Hệ Thống](./docs/conventions/roles.md)
- [Hướng dẫn Chi tiết Kiểm thử Tải (Performance Testing Guide)](./server/attendance/perf/README.md)
- [Runbook Vận hành Pilot](./docs/PILOT_RUNBOOK.md)

---

*© 2026 GPS Attendance System. Bản quyền thuộc về Đồ Án Chuyên Ngành.*
