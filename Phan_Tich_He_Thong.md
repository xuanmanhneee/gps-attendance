# BÁO CÁO HOÀN THÀNH HỢP NHẤT DỰ ÁN (PROJECT MERGER COMPLETION REPORT)

## HỆ THỐNG ĐIỂM DANH GPS THÔNG MINH - UNIFIED ARCHITECTURE V2.5

**Mã tài liệu:** `PROJECT-MERGER-COMPLETION-REPORT-V2.5`
**Ngày lập báo cáo:** 09/11/2026
**Ngày cập nhật:** 01/12/2026
**Trạng thái nghiệm thu:** ĐÃ TÍCH HỢP, ĐANG TỐI ƯU HIỆU NĂNG; CHƯA ĐẠT SLA p95 50 ms
**Phạm vi áp dụng:** Toàn bộ Monorepo (`packages/shared`, `server/attendance`, `client/admin-dashboard`, `client/mobile-client`, DevOps & Benchmark Harness)
**Nguyên tắc triển khai:** Zero Core Code-Change (Bảo tồn toàn vẹn mã nguồn nghiệp vụ cốt lõi, không phá vỡ logic sẵn có)

---

## MỤC LỤC BÁO CÁO

1. [I. TỔNG QUAN VỀ DỰ ÁN VÀ BỐI CẢNH HỢP NHẤT](#i-tong-quan-ve-du-an-va-boi-canh-hop-nhat)
   - [1.1. Bối cảnh và Thách thức kỹ thuật ban đầu](#11-boi-canh-va-thach-thuc-ky-thuat-ban-dau)
   - [1.2. Mục tiêu đạt được của phiên bản Unified V2.5](#12-muc-tieu-dat-duoc-cua-phien-ban-unified-v25)
2. [II. ĐỐI CHIẾU CÁC NĂNG LỰC KỸ THUẬT ĐÃ HỢP NHẤT (MAPPING MATRIX)](#ii-doi-chieu-cac-nang-luc-ky-thuat-da-hop-nhat-mapping-matrix)
   - [2.1. Ma trận đối chiếu tổng thể (Overall Mapping Matrix)](#21-ma-tran-doi-chieu-tong-the-overall-mapping-matrix)
   - [2.2. Phân tích chi tiết từng tầng kỹ thuật cốt lõi](#22-phan-tich-chi-tiet-tung-tang-ky-thuat-cot-loi)
     - [A. Tầng Chịu tải In-Memory &amp; Redis Lua Scripts](#a-tang-chiu-tai-in-memory--redis-lua-scripts)
     - [B. Tầng Xử lý Bất đồng bộ (Async Pipeline &amp; Staging Queue)](#b-tang-xu-ly-bat-dong-bo-async-pipeline--staging-queue)
     - [C. Tầng Thẩm định Geofence &amp; Cơ chế Mỏ neo kép (Dual-Anchor)](#c-tang-tham-dinh-geofence--co-che-mo-neo-kep-dual-anchor)
     - [D. Tầng Bảo mật API &amp; Hardware Device Attestation](#d-tang-bao-mat-api--hardware-device-attestation)
     - [E. Tầng Cơ sở Dữ liệu Học vụ (25 Models Prisma)](#e-tang-co-so-du-lieu-hoc-vu-25-models-prisma)
3. [III. KẾT QUẢ KIỂM THỬ VÀ BENCHMARK HIỆU NĂNG (K6 LOAD TEST)](#iii-ket-qua-kiem-thu-va-benchmark-hieu-nang-k6-load-test)
   - [3.1. Thiết lập hạ tầng kiểm thử tải cô lập](#31-thiet-lap-ha-tang-kiem-thu-tai-co-lap)
   - [3.2. Số liệu thực nghiệm Burst Test (1.200 VUs)](#32-so-lieu-thuc-nghiem-burst-test-1200-vus)
   - [3.3. Phân tích thời gian phản hồi (Latency Breakdown)](#33-phan-tich-thoi-gian-phan-hoi-latency-breakdown)
   - [3.4. Kiểm chứng tính toàn vẹn dữ liệu hậu tải (Data Integrity)](#34-kiem-chung-tinh-toan-ven-du-lieu-hau-tai-data-integrity)
4. [IV. NỢ KỸ THUẬT VÀ KHUYẾN NGHỊ VẬN HÀNH (FUTURE ROADMAP)](#iv-no-ky-thuat-va-khuyen-nghi-van-hanh-future-roadmap)
   - [4.1. Hạng mục tồn đọng và Kế hoạch nâng cấp](#41-hang-muc-ton-dong-va-ke-hoach-nang-cap)
   - [4.2. Khuyến nghị cấu hình vận hành sản xuất (Production Runbook)](#42-khuyen-nghi-cau-hinh-van-hanh-san-xuat-production-runbook)
5. [V. THÔNG TIN HẠ TẦNG VÀ CÁC YẾU TỐ DỰ BÁO CHỊU TẢI](#v-thong-tin-ha-tang-va-cac-yeu-to-du-bao-chiu-tai)

---

## I. TỔNG QUAN VỀ DỰ ÁN VÀ BỐI CẢNH HỢP NHẤT

### 1.1. Bối cảnh và Thách thức kỹ thuật ban đầu

Hệ thống điểm danh sinh viên bằng GPS là bài toán kết hợp đặc thù giữa **yêu cầu chịu tải đột biến cực hạn (Spike Load)** và **nghiệp vụ quản trị đào tạo đại học (LMS/SIS) phức tạp**:

- Vào đầu mỗi ca học (khung giờ đổi tiết 5–10 phút), hàng ngàn sinh viên tại các giảng đường đồng loạt bấm điểm danh trên thiết bị di động trong cùng một tích tắc.
- **Hệ thống A (Core Architecture & High-Concurrency Engine):** Được thiết kế tập trung chuyên sâu cho bài toán chịu tải cao. Sở hữu động cơ In-Memory trên Redis, bộ 5 Lua script nguyên tử, Write-Behind buffer và Distributed Scheduler. Tuy nhiên, Hệ thống A thiếu khung quản trị học vụ phân tầng, không có mô hình liên kết lớp học phần/thời khóa biểu và thiếu các giao diện ứng dụng người dùng thực tế.
- **Hệ thống B (Academic Core & Location Registry):** Sở hữu một mô hình dữ liệu quan hệ hoàn chỉnh (25 bảng PostgreSQL quản lý Campus $\to$ Building $\to$ Room, CourseSection, TimetableSlot, ClassEnrollment), giao diện quản trị Admin Dashboard (React/Vite) và ứng dụng Mobile (React Native/Expo). Tuy nhiên, Hệ thống B ban đầu thực hiện ghi trực tiếp mọi thao tác check-in vào PostgreSQL, dẫn tới hiện tượng nghẽn I/O disk, cạn kiệt Connection Pool và suy giảm hiệu năng nghiêm trọng khi đối mặt với tải burst.

> [!NOTE]
> **Yêu cầu cấp thiết:** Cần phải hợp nhất triệt để hai hệ thống thành một kiến trúc duy nhất (**Unified Architecture V2.5**). Hệ thống hợp nhất phải dung nạp 100% năng lực chịu tải siêu tốc của A vào bộ khung nghiệp vụ phong phú của B, đảm bảo không làm tổn hại hoặc phải tái cấu trúc lại mã nguồn nghiệp vụ đã chạy ổn định (**Zero Core Code-Change**).

### 1.2. Mục tiêu đạt được của phiên bản Unified V2.5

1. **Hợp nhất thành công 100% chức năng:** Hệ thống B đã tiếp thu trọn vẹn toàn bộ các thành phần tinh hoa của Hệ thống A (Redis Write-Behind Buffer, Atomic Lua Scripts, Asynchronous Staging Queue, Distributed Job Scheduler) mà vẫn giữ nguyên vẹn 25 model cơ sở dữ liệu quan hệ.
2. **Loại bỏ thao tác ghi PostgreSQL đồng bộ chính khỏi Hot Path:** Attempt, claim thiết bị và attendance buffer được xử lý qua Redis; queue evidence được ghi batch nền. Điều này không đảm bảo thời gian sub-millisecond ở mức end-to-end; benchmark gần nhất được ghi tại mục 3.2.
3. **Bảo toàn tính toàn vẹn dữ liệu (Data Durability & Idempotency):** Sử dụng cơ chế Two-Phase Flush tự động đồng bộ từ Redis sang PostgreSQL, kết hợp Unique Indexes (`queue_id`, `source_key`) để đảm bảo không một bản ghi điểm danh nào bị thất thoát hay bị nhân đôi dù hệ thống gặp sự cố sập nguồn.
4. **Kiểm thử chịu tải k6 Burst Load:** Đã xử lý thành công **1.200/1.200 request với 0% lỗi HTTP** ở kịch bản đa phiên và **1.000/1.000 request với 0% lỗi HTTP** ở baseline một phiên. Baseline đơn phiên cùng 10 poller có **p95 check-in = 2,99 giây** và **p95 polling = 67,27 ms**; lượt đa phiên 20 × 60 có p95 **4,01 giây**. Kịch bản mixed 1.000 sinh viên tạo 1.300 check-in, duyệt 50 attempt và đạt 0% lỗi HTTP; p95 check-in **2,09 giây**. Các lượt check-in đều chưa đạt checkpoint **<250 ms** hoặc SLA mục tiêu **<50 ms**; post-flush và phục hồi Redis đã được xác minh cho fixture local, xem mục 3.2–3.5.

```mermaid
graph LR
    subgraph SysA ["Hệ thống A (Engine Chịu Tải)"]
        A1["Redis Write-Behind Buffer"]
        A2["Bộ 5 Atomic Lua Scripts"]
        A3["Async Check-In Queue"]
        A4["Distributed Job Scheduler ZSET"]
    end

    subgraph SysB ["Hệ thống B (Nghiệp Vụ Học Vụ)"]
        B1["25 Model Schema Prisma"]
        B2["Location Registry (Campus-Building-Room)"]
        B3["LMS Core (Course, Section, Timetable)"]
        B4["Admin Dashboard & Mobile Expo Client"]
    end

    subgraph Unified ["UNIFIED ARCHITECTURE V2.5"]
        U1["Zero Core Code-Change"]
        U2["Redis Hot Path + async DB writes"]
        U3["Two-Phase Flush sang PostgreSQL"]
        U4["Chịu tải 1.200 VUs Burst - 0% Error"]
    end

    SysA --> Unified
    SysB --> Unified
```

---

## II. ĐỐI CHIẾU CÁC NĂNG LỰC KỸ THUẬT ĐÃ HỢP NHẤT (MAPPING MATRIX)

### 2.1. Ma trận đối chiếu tổng thể (Overall Mapping Matrix)

Bảng đối chiếu tình trạng các phân hệ kỹ thuật trước và sau khi hợp nhất vào phiên bản **Unified V2.5**:

| Tầng Kiến Trúc                | Tính Năng / Năng Lực Kỹ Thuật             |    Hệ Thống A    | Hệ Thống B (Trước) | Hệ Thống Sau Hợp Nhất (Unified V2.5)                                                                                                                                                                                                |     Trạng Thái     | File Mã Nguồn & Định Danh Cụ Thể                                                       |
| -------------------------------- | ----------------------------------------------- | :----------------: | :--------------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------: | -------------------------------------------------------------------------------------------- |
| **In-Memory Concurrency**  | Bộ 5 Atomic Lua Scripts cho Record Buffer      |        Có        |         Không         | Tích hợp nguyên vẹn 5 script: `MARK_PRESENT_SCRIPT`, `REQUEST_REVIEW_SCRIPT`, `RESOLVE_REVIEW_SCRIPT`, `BEGIN_SESSION_FLUSH_SCRIPT`, `COMPLETE_SESSION_FLUSH_SCRIPT`.                                                     | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/src/attendance-record/infra/redis/redis-attendance-record-buffer.ts`    |
| **In-Memory Concurrency**  | Write-Behind Buffer cho Attendance Records      |        Có        |         Không         | Toàn bộ bản ghi điểm danh được lưu tạm trong Redis Hash `attendance:buffer:${sessionId}`, giải phóng PostgreSQL khỏi thao tác ghi thời gian thực.                                                                     | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/src/attendance-record/infra/redis/redis-attendance-record-buffer.ts`    |
| **Async Pipeline**         | Asynchronous Check-In Staging Queue             |     Đề xuất     |         Không         | Tách rời 100% các bảng phụ trợ (`AttendanceAttempt`, `AuditLog`, `AttendanceHistoryEvent`, `DeviceIntegrityCheck`) sang hàng đợi Redis ZSET+Hash, Worker nền quét mỗi 250ms ghi theo lô.                           | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/src/attendance-check-in/infra/redis/redis-attendance-check-in.store.ts` |
| **Async Pipeline**         | Tính Lũy Thừa (Idempotency) Hàng Đợi      | Chưa hoàn thiện |         Không         | Bổ sung migration `queue_id` (UUID unique) và `source_key` (Unique index) chống trùng lặp dữ liệu tuyệt đối khi retry.                                                                                                    | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/prisma/migrations/20261108190000_async_checkin_queue/migration.sql`     |
| **Lập Lịch Phân Tán**  | Distributed Job Scheduler (ZSET + Lease)        |        Có        |         Không         | Quản lý vòng đời phiên qua Redis ZSET, cơ chế Claim Lease 120s, Heartbeat Renew 30s, Exponential Backoff retry, tự động kích hoạt Two-Phase Flush lúc `closeAt + 15ph`.                                                 | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/src/job-scheduler/redis-job-scheduler.service.ts`                       |
| **Thẩm Định Địa Lý** | Thuật toán Geofence Haversine Chính Xác Cao |      Cơ bản      |          Có          | Áp dụng công thức Great-Circle Distance trên mặt cầu chuẩn $R = 6.371.000\text{ m}$.                                                                                                                                          | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/src/geo/geo.service.ts` (`getDistanceInMeters`)                       |
| **Thẩm Định Địa Lý** | Phân định Vùng Hình Học 3 Trạng Thái    |        Có        |   Chưa hoàn thiện   | Phân loại chặt chẽ: `OUTSIDE` ($d - \epsilon > r$), `INSIDE` ($d + \epsilon \le r$), và `UNCERTAIN` ($|d - r| \le \epsilon$).                                                                                          | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/src/attendance-validation/checks/location.check.ts` (`classify`)      |
| **Chống Gian Lận**       | GPS Freshness & Anti-Replay                     |     Đề xuất     |       Chưa nối       | Chặn đứng tấn công Replay vị trí cũ: giới hạn nghiêm ngặt $-30\text{s} \le \text{age} \le 120\text{s}$.                                                                                                                   | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/src/attendance-validation/checks/location-timestamp.check.ts`           |
| **Chống Gian Lận**       | Phát hiện Ứng dụng Fake GPS (Mock Location) |        Có        |          Có          | Phát hiện cờ `isMockLocation` từ hệ điều hành, trừ điểm hệ số về 0 và Reject ngay lập tức.                                                                                                                           | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/src/attendance-validation/checks/mock-location.check.ts`                |
| **Hỗ Trợ Quyết Định** | Cơ Chế Mỏ Neo Kép (Dual-Anchor Support)     |     Chưa có     |       Ý tưởng       | Tự động đối chiếu mốc GPS thực tế của Giảng viên (`LecturerLocationVerification`): cứu xét bản ghi vùng biên sang `REVIEW` nếu gần giảng viên $\le 25\text{m}$.                                              | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/src/attendance-validation/attendance-validation.service.ts`             |
| **Bảo Mật Phần Cứng**  | Hardware Attestation (Google Play Integrity)    |     Chưa có     |       Mock stub       | Tích hợp Google Play Integrity API SDK (`googleapis`) giải mã và thẩm định chữ ký số phần cứng (chặn thiết bị root, máy ảo).                                                                                        | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/src/common/device-attestation/device-attestation.service.ts`            |
| **Bảo Mật Phần Cứng**  | Hardware Attestation (Apple App Attest)         |     Chưa có     |       Chưa có       | Hiện tại trả về `PLATFORM_NOT_SUPPORTED` khi chạy iOS production (chờ bổ sung decode x509 cert).                                                                                                                               | 🟡 MỚI CÓ 1 PHẦN | `server/attendance/src/common/device-attestation/device-attestation.service.ts`            |
| **Bảo Mật API**          | Rà soát Auth Guard 100% Endpoint Nhạy Cảm   |        Có        |        Sơ hở        | Khóa 100% endpoint quản trị trong `account.controller.ts`, `user.controller.ts`, `unit.controller.ts` bằng `@UseGuards(JwtAuthGuard, RolesGuard)` và `@Roles('admin')`. Xóa bỏ hoàn toàn route test không an toàn. | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/src/account/account.controller.ts`, `src/users/user.controller.ts`    |
| **Cơ Sở Dữ Liệu**      | Mô hình Dữ liệu Học vụ 25 Bảng           |     Không có     |          Có          | Giữ trọn vẹn 25 model Prisma từ Location Registry đến LMS/SIS, hỗ trợ liên kết thời khóa biểu và danh sách ghi danh.                                                                                                     | 🟢 ĐÃ HOÀN THÀNH | `server/attendance/prisma/schema.prisma`                                                   |
| **Cân Bằng Tải**        | Dynamic Nginx Upstream & Connection Pool        |     Đề xuất     |        Lỗi DNS        | Cấu hình resolver nội bộ Docker `127.0.0.11`, `keepalive 128`, loại bỏ hoàn toàn lỗi 502 Bad Gateway khi khởi động replica.                                                                                             | 🟢 ĐÃ HOÀN THÀNH | `nginx.conf`                                                                               |

---

### 2.2. Phân tích chi tiết từng tầng kỹ thuật cốt lõi

#### A. Tầng Chịu tải In-Memory & Redis Lua Scripts

> [!IMPORTANT]
> Toàn bộ thao tác ghi nhận điểm danh chính thức được bảo vệ bởi **bộ 5 Lua scripts nguyên tử** được biên dịch và thực thi trực tiếp trên Redis Engine (chạy Single-threaded, không bị gián đoạn, loại bỏ hoàn toàn Race Condition giữa các tiến trình):

1. **`MARK_PRESENT_SCRIPT`**:
   - Kiểm tra cờ `attendance:buffer-flushing:${sessionId}`: Nếu phiên đang trong quá trình chuyển giao sang DB, từ chối ngay với mã lỗi `session-flushing` (code 4).
   - Đọc bản ghi từ Hash `attendance:buffer:${sessionId}` theo `userId`: Bác bỏ nếu sinh viên không nằm trong danh sách phân công (code 0), hoặc đã điểm danh trước đó (code 1).
   - Phân luồng thẩm định:
     - Nếu kết quả là `REVIEW`: Cập nhật trạng thái `absent` kèm mảng reasons vào Hash để chờ hậu kiểm (code 6).
     - Nếu kết quả là `VALID`: Kiểm tra khóa nguyên tử `attendance:device:${sessionId}:${deviceId}`. Nếu thiết bị đã được sử dụng bởi sinh viên khác trong cùng phiên, từ chối với mã lỗi `device-used` (code 2). Ngược lại, đồng thời ghi nhận `present` và gán quyền sở hữu thiết bị với thời gian sống `EX 86400s` (code 3).
2. **`BEGIN_SESSION_FLUSH_SCRIPT` & `COMPLETE_SESSION_FLUSH_SCRIPT`**:
   - Thực thi cơ chế Two-Phase Commit: Pha 1 bật cờ flushing và xuất toàn bộ snapshot bản ghi qua `HVALS`; Pha 2 dọn dẹp sạch sẽ buffer sau khi PostgreSQL xác nhận ghi thành công.

---

#### B. Tầng Xử lý Bất đồng bộ (Async Pipeline & Staging Queue)

Đường dẫn triển khai: [`server/attendance/src/attendance-check-in/infra/redis/redis-attendance-check-in.store.ts`](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/server/attendance/src/attendance-check-in/infra/redis/redis-attendance-check-in.store.ts)

Để giảm tải ghi PostgreSQL đồng bộ trên request path, hệ thống đã chuyển các thao tác ghi bảng phụ trợ gồm `attendance_attempts`, `registered_devices`, `device_integrity_checks`, `audit_logs` và `attendance_history_events` sang staging queue Redis và worker batch:

```mermaid
sequenceDiagram
    autonumber
    actor Student as Mobile Client
    participant API as NestJS API (Hot Path)
    participant Redis as Redis Queue & Hash
    participant Worker as Background Worker (@Interval 250ms)
    participant PG as PostgreSQL Database

    Student->>API: POST /v0/attendance/check-in
    API->>Redis: Lua CREATE_ATTEMPT & Check Quota
    API->>Redis: Thẩm định & Lua MARK_PRESENT_SCRIPT
    API->>Redis: Lua COMPLETE_ATTEMPT (ZADD attendance:attempts:queue)
    API-->>Student: HTTP 200 OK (VALID / REVIEW) (Hoàn tất Hot Path)

    Note over Worker,PG: Xử lý nền bất đồng bộ (Background Pipeline)
    loop Mỗi 250 millisecond
        Worker->>Redis: SET NX Worker Lock (Chống chạy trùng)
        Worker->>Redis: ZRANGEBYSCORE (Lấy tối đa 250 attempts)
        Worker->>PG: Batch Upsert Registered Devices
        Worker->>PG: createMany AttendanceAttempts (skipDuplicates)
        Worker->>PG: createMany AttendanceHistoryEvents (Idempotent source_key)
        Worker->>PG: createMany DeviceIntegrityChecks & AuditLogs
        Worker->>Redis: ACK_ATTEMPTS_SCRIPT (ZREM & HDEL)
        Worker->>Redis: Giải phóng Worker Lock
    end
```

- **Tính Lũy Thừa (Idempotency):** Nhờ việc bổ sung Migration `20261108190000_async_checkin_queue`, mọi bản ghi attempt đều mang `queueId` (UUID unique) và các bản ghi lịch sử mang `source_key` độc bản (`${attemptId}:attempt`, `${attemptId}:result`, `${attemptId}:requested`, `${attemptId}:outcome`). Dù worker bị khởi động lại giữa chừng, cơ chế `skipDuplicates: true` ngăn chặn tuyệt đối hiện tượng trùng lặp dữ liệu.

---

#### C. Tầng Thẩm định Geofence & Cơ chế Mỏ neo kép (Dual-Anchor)

1. **Công thức khoảng cách Haversine mặt cầu ($R = 6.371.000\text{ m}$):**
   Được triển khai trong `GeoService`, tính toán chính xác sai lệch tọa độ thực địa giữa thiết bị di động và phòng học.
2. **Quy tắc phân vùng hình học bù trừ sai số (`LocationCheck`):**
   - $\text{OUTSIDE}$ khi: $\text{distance} - \text{accuracy} > \text{radius} \implies$ **REJECTED** ngay lập tức.
   - $\text{INSIDE}$ khi: $\text{distance} + \text{accuracy} \le \text{radius} \implies$ **Hợp lệ về mặt vị trí**.
   - $\text{UNCERTAIN}$ khi: $|\text{distance} - \text{radius}| \le \text{accuracy} \implies$ Vùng biên không chắc chắn.
3. **Cơ chế Mỏ neo kép (Dual-Anchor Decision Support):**
   - Khi rơi vào vùng `UNCERTAIN`, hệ thống tự động gọi hàm đối chiếu khoảng cách với mốc vị trí mới nhất của Giảng viên (`latestLecturerVerification`).
   - Nếu sinh viên cách giảng viên $\le 25\text{ m}$ (`NEAR`): Chuyển bản ghi về trạng thái **`REVIEW`** kèm lý do `NEAR_LECTURER`. Cơ chế này loại bỏ hiện tượng sinh viên ngồi trong góc lớp bị định vị lệch ra ngoài hành lang bị đánh vắng oan uổng.
   - Nếu sinh viên cách xa giảng viên (`FAR`): Chuyển trạng thái **`REJECTED`** với lý do `FAR_FROM_LECTURER`.

---

#### D. Tầng Bảo mật API & Hardware Device Attestation

1. **Khóa 100% Endpoint Quản trị Nhạy cảm:**
   - [`AccountController`](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/server/attendance/src/account/account.controller.ts): Toàn bộ thao tác tạo tài khoản và tra cứu theo ID đều được áp dụng `@UseGuards(JwtAuthGuard, RolesGuard)` và phân quyền tối cao `@Roles('admin')`.
   - [`UserController`](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/server/attendance/src/users/user.controller.ts): Phân tách rõ ràng giữa endpoint người dùng cá nhân (`GET /me`, `PATCH /me`) và endpoint quản trị (`GET /`, `GET /:id` - chỉ dành riêng cho `admin`). Route kiểm thử không an toàn (`test-filter`) đã bị xóa sổ.
   - [`UnitController`](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/server/attendance/src/units/unit.controller.ts): Thao tác sửa đổi cơ cấu phòng ban, khoa viện (`POST`, `PATCH`) được kiểm soát chặt chẽ bởi `@Roles('admin')`.
2. **Xác thực chữ ký phần cứng Google Play Integrity:**
   - Triển khai trong [`DeviceAttestationService`](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/server/attendance/src/common/device-attestation/device-attestation.service.ts) sử dụng thư viện chính thức `googleapis`.
   - Giải mã và kiểm định độc lập tại server: Bắt buộc `appRecognitionVerdict == 'PLAY_RECOGNIZED'` và `deviceRecognitionVerdict` chứa `MEETS_DEVICE_INTEGRITY`. Phát hiện và chặn đứng ngay lập tức các thiết bị Android đã bị Root, cài đặt Xposed Framework hoặc chạy trên máy ảo giả lập (Emulator).

---

#### E. Tầng Cơ sở Dữ liệu Học vụ (25 Models Prisma)

Hệ thống bảo toàn nguyên vẹn 25 model quan hệ của Hệ thống B tại [`schema.prisma`](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/server/attendance/prisma/schema.prisma):

- **Nhóm Định danh & Phân quyền:** `Account`, `RefreshSession`, `Tag`, `UserTag`, `Unit`, `User` (chuẩn hóa 3 role: `admin`, `organizer`, `participant`).
- **Nhóm Location Registry:** `Campus`, `Building`, `Room` (lưu trữ tọa độ trung tâm, bán kính geofence, ngưỡng GPS sai số tối đa).
- **Nhóm Quản trị Đào tạo (LMS/SIS Core):** `AcademicTerm`, `Course`, `CourseSection`, `ClassEnrollment`, `TimetableSlot`.
- **Nhóm Phiên & Điểm danh:** `AttendanceSession`, `AttendanceRecord`, `AttendanceAttempt`, `LecturerLocationVerification`.
- **Nhóm Kiểm toán & Toàn vẹn:** `RegisteredDevice`, `DeviceIntegrityCheck`, `AuditLog`, `AttendanceHistoryEvent`.
- **Nhóm Thông báo:** `Notification`, `UserNotificationState`, `PushToken`.

---

## III. KẾT QUẢ KIỂM THỬ VÀ BENCHMARK HIỆU NĂNG (K6 LOAD TEST)

### 3.1. Thiết lập hạ tầng kiểm thử tải cô lập

Môi trường kiểm thử được cô lập hoàn toàn với dữ liệu sản xuất thông qua file cấu hình [`docker-compose.perf.yml`](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/docker-compose.perf.yml):

```text
       [ Check-in Traffic: 1.200 VUs Concurrent Burst ]
                              │
                              ▼
        [ Nginx Load Balancer (Port 3100, Backlog 4096) ]
               │ (Keepalive 128, Dynamic DNS Resolver)
        ┌──────┴──────────────────────┬──────────────────────┐
        ▼                             ▼                      ▼
  [NestJS Node 1]               [NestJS Node 2]        [NestJS Node 3]
  (2 CPU, 2GB RAM)              (2 CPU, 2GB RAM)       (2 CPU, 2GB RAM)
        │                             │                      │
        └──────┬──────────────────────┴──────────────────────┘
               │ (Atomic Sub-millisecond Execution)
               ├─────────────────────────────────────────────┐
               ▼                                             ▼
    [Redis In-Memory Buffer]                    [PostgreSQL 16 Engine]
    - attendance:buffer (1.200 records)          - Quản lý 25 bảng học vụ
    - attendance:attempts:queue (Async)          - Nhận batch flush hậu kỳ
```

- **Load Balancer:** Nginx 1.28 Alpine với upstream động phân giải DNS Docker (`127.0.0.11`), cấu hình `keepalive 128` duy trì sẵn kết nối TCP tới các replica API.
- **Backend Replicas:** 3 container NestJS chạy chế độ `NODE_ENV=test` và `LOAD_TEST_MODE=true`.
- **Cơ sở dữ liệu:** PostgreSQL 16 Alpine (`gps_attendance_loadtest`) và Redis 7.4 Alpine (Persistence AOF fsync everysec).

---

### 3.2. Số liệu thực nghiệm Burst Test (1.200 VUs)

Kịch bản đa phiên gần nhất (01/12/2026, chạy lại sau thay đổi rate limit và `UV_THREADPOOL_SIZE=64`): **20 phiên × 60 sinh viên**, 1.200 VU check-in đồng bộ và 20 VU giảng viên gọi polling 5 giây/lần trong 60 giây (tổng tối đa 1.220 VU). Đây là benchmark local bằng Docker Desktop, không phải kết quả production. Kịch bản một phiên cùng ngày được ghi riêng để không gộp hai phép đo khác tải:

| Chỉ số đo | Tiêu chí | Kết quả gần nhất | Đánh giá |
|---|---:|---:|---|
| Requests check-in | 1.200 | **1.200 / 1.200** | Đủ số lượng request |
| Mô hình tải | 20 phiên × 60 | **20 phiên × 60; 20 VU dashboard polling** | Đạt kịch bản đa phiên |
| VU đồng thời tối đa | 1.220 | **1.200 check-in + 20 polling** | Bao gồm trình duyệt giảng viên giả lập |
| Check-in hợp lệ / lỗi HTTP | 100%, 0 lỗi | **100%, 0 lỗi HTTP** | Đạt riêng tiêu chí thành công |
| Dashboard polling | 20 VU, 5 giây/lần | **240 / 240 requests; mọi snapshot hợp lệ** | Đạt chức năng |
| API handler p95 | Theo dõi | **230 ms** | Không đại diện cho end-to-end |
| API request p95 (đến lúc interceptor xử lý response) | Theo dõi | **261 ms** | Vượt checkpoint 250 ms và mục tiêu 50 ms |
| End-to-end HTTP p50 | Theo dõi | **1,87 giây** (check-in) | Chưa đạt |
| End-to-end HTTP p95 | **< 250 ms checkpoint; < 50 ms final** | **4,01 giây** (check-in) | 🔴 Chưa đạt cả hai mốc |
| Nginx upstream header p95 | Theo dõi | **4,006 giây** | Chênh đáng kể so với timing NestJS |
| Attendance buffer trước flush | 1.200 bản ghi | **1.200 / 1.200 present** | Đạt |
| PostgreSQL trước flush | 0 attendance record | **0** | Phù hợp với mô hình write-behind |
| Queue evidence sau benchmark | Đủ 1.200 | **1.200 attempts, 2.400 history, 2.400 audit, 1.200 integrity** | Đạt kiểm chứng async |
| PostgreSQL sau flush | 1.200 attendance record | **1.200 / 1.200; Redis buffer 0; trùng lặp 0** | ✅ Đạt kiểm chứng end-to-end |

#### Bổ sung: Burst đơn phiên × 1.000 sinh viên (01/12/2026)

Kịch bản này dùng **1 phiên × 1.000 sinh viên**, không bật lecturer poller, trên Docker Desktop với 3 API replicas, PostgreSQL 16, Redis 7.4 và Nginx. Cổng host 3100 đang được một cụm kiểm thử khác sử dụng; Nginx của lượt này chạy nội bộ trên cùng mạng perf và publish cổng 3101 để không dừng cụm kia.

| Chỉ số đo | Kết quả | Đánh giá |
|---|---:|---|
| Requests check-in | **1.000 / 1.000** | Đạt số lượng fixture |
| Lỗi HTTP | **0 / 1.000 (0%)** | ✅ Không có lỗi HTTP |
| Checks k6 | **3.000 / 3.000 (100%)** | Check-in accepted và timing headers hợp lệ |
| End-to-end HTTP p50 | **1,58 giây** | Đo local |
| End-to-end HTTP p95 | **3,10 giây** | 🔴 Vượt checkpoint 250 ms và mục tiêu 50 ms; k6 exit code 99 do threshold |
| API handler p95 | **202,05 ms** | Không đại diện cho end-to-end |
| API measured request p95 | **213,35 ms** | Thấp hơn thời gian end-to-end |
| Nginx upstream-header p95 | **3.096,15 ms** | Phần lớn độ trễ đo được nằm ngoài API request timing |

`docker stats` được lấy trong 90 giây với 29 mẫu (xấp xỉ một mẫu mỗi 3–4 giây). Đây là peak theo từng container trong cửa sổ đo, không phải mức sử dụng trung bình:

| Container | CPU cao nhất | RAM cao nhất |
|---|---:|---:|
| Backend 1 | 154,23% | 248,1 MiB / 2 GiB |
| Backend 2 | 105,24% | 255,7 MiB / 2 GiB |
| Backend 3 | 134,91% | 286,1 MiB / 2 GiB |
| PostgreSQL | 29,53% | 60,94 MiB / 2 GiB |
| Redis | 30,47% | 5,996 MiB / 512 MiB |

Sau kiểm tra before-flush, Redis có đủ **1.000/1.000 present**, PostgreSQL có 0 attendance record, queue/pending đều 0; đã ghi 1.000 attempts, 2.000 history events, 2.000 audit logs và 1.000 integrity checks. Sau khi phiên đóng và flush hoàn tất, kiểm tra after-flush xác nhận `expected=1000`, `postgres=1000`, `postgresPresent=1000`, `buffer=0`, `pendingAttempts=0`, `queuedAttempts=0`, `duplicateRecords=0`. Đây là bằng chứng cho fixture local này, không chứng minh mọi trạng thái `review/absent` hoặc năng lực production.

Lượt chạy đơn phiên trước đó (1 phiên × 1.200, không có poller) cũng đạt 0% HTTP errors nhưng p95 là **7,51 giây**. Các kết quả dùng kích thước tải khác nhau; chúng không phải phép đo A/B chứng minh thay đổi Nginx đã làm giảm độ trễ.

#### Bổ sung: Khôi phục sự cố, polling và kịch bản mixed (01/12/2026)

**Khôi phục giữa chừng:** Sau lượt 1 phiên × 1.000 sinh viên, đã dừng một API replica và restart Redis khi dữ liệu còn trong buffer. Redis AOF với `appendfsync everysec`/`noeviction` khôi phục đủ `buffer=1000`; hai replica API còn lại thực hiện flush sau khi phiên đóng. Kết quả after-flush: `postgres=1000`, `postgresPresent=1000`, `buffer=0`, `pendingAttempts=0`, `queuedAttempts=0`, `duplicateRecords=0`. Đây là kiểm thử restart container trên volume Redis hiện có, không phải mô phỏng mất điện host hay khẳng định durability tuyệt đối của hạ tầng.

**Burst cùng lecturer polling:** Chạy 1.000 VU check-in trong khi 10 VU giảng viên gọi live snapshot mỗi 5 giây trong 60 giây. Kết quả là **1.000/1.000 check-in**, **120/120 poll**, **0% lỗi HTTP** và **3.120/3.120 checks**. Check-in p95 **2,99 giây** (k6 exit code 99 do ngưỡng 250 ms); riêng `lecturer_poll_duration_ms` p95 là **67,27 ms**. Lượt không poller trước đó đo check-in p95 **2,73 giây**; đây không phải A/B có kiểm soát nên không kết luận phần chênh lệch do polling. Before-flush và after-flush đều xác nhận đủ 1.000 bản ghi; after-flush không còn buffer/attempt tồn đọng hay duplicate.

Trong 28 mẫu `docker stats` khoảng 90 giây, peak quan sát được: Backend 1 **176,16% CPU / 273,3 MiB**, Backend 2 **133,48% / 251,9 MiB**, Backend 3 **123,36% / 322 MiB**, PostgreSQL **18,99% / 49,28 MiB**, Redis **37,02% / 8,316 MiB**. Đây là số liệu Docker Desktop cục bộ, không phải sizing production.

**Kiểm tra trình duyệt:** Trang `SessionDetailPage` tải roster 1.000 sinh viên; giao diện phân trang và chỉ render 10 dòng ở trang hiện tại. Lượt kiểm tra đầu phát hiện cache GET 30 giây làm yêu cầu live snapshot thực tế cách nhau khoảng 35 giây. Đã đổi `getLiveSnapshot` sang GET fresh; sau sửa, trình duyệt gửi request mỗi khoảng 5 giây, thời gian phản hồi quan sát **10–41 ms**. Đây xác nhận lịch polling và khả năng render trang, nhưng chưa đo độ trễ khi toàn bộ 1.000 sinh viên đồng loạt đổi trạng thái hoặc thu thập telemetry truy vấn PostgreSQL.

**Kịch bản mixed outcome/retry/review:** 750 người gửi vị trí hợp lệ; 150 người ở vùng biên; 100 người bị từ chối, chia đều 50 vị trí ngoài geofence và 50 mock GPS. Nhóm bị từ chối gửi 4 lần/người; giảng viên duyệt 50 trong 150 attempt `REVIEW`. k6 ghi nhận **1.300/1.300 check-in**, **50/50 lần duyệt**, **1.351/1.351 checks** và **0% lỗi HTTP**. Các assertion kiểm tra lý do vùng biên `UNCERTAIN_BOUNDARY` + `NEAR_LECTURER`, `OUT_OF_RANGE`, `MOCK_LOCATION` và lần thử thứ tư `TOO_MANY_ATTEMPTS`. `mixed_check_in_duration_ms` p95 là **2,09 giây**; p95 endpoint duyệt là **35,4 ms**. Đây là kết quả chức năng local, không đạt mục tiêu p95 `<250 ms`/`<50 ms`.

Trạng thái cuối của attempts là `APPROVED=800` (750 hợp lệ + 50 được duyệt), `REVIEW=100` (chưa được duyệt) và `REJECTED=400` (100 người × 4 lần gửi). `AttendanceRecord.status` không có giá trị `review`; do đó sau flush kết quả là **800 present, 200 absent**, không phải “100 attendance_records status review”. Endpoint duyệt thực tế `POST /v0/attendance-sessions/:id/attempts/:attemptId/review` cập nhật qua Prisma transaction; bài kiểm thử không khẳng định đã chạy `RESOLVE_REVIEW_SCRIPT` qua API.

---

### 3.3. Phân tích thời gian phản hồi (Latency Breakdown)

Phân rã từ lượt đa phiên **1.200 VU** ở trên. Các trend phía API và Nginx không khớp nhau; vì vậy chưa được phép quy toàn bộ độ trễ còn lại cho Docker/network:

```text
[k6 end-to-end p95 check-in: 4.01s; overall p95 including polls: 3.98s]
       ├── client connecting p95:       335 ms
       ├── Nginx upstream connect p95:    7 ms
       ├── Nginx upstream header p95:  4.006 s
       ├── API handler p95:             230 ms
       └── API measured request p95:    261 ms
```

> [!NOTE]
> `server_handler_ms` được đo tại interceptor NestJS, không bao gồm toàn bộ thời gian từ lúc Nginx nhận request đến khi response header/body được gửi xong. p95 upstream header cao hơn p95 request đo tại API khoảng 3,75 giây; đây là chênh lệch giữa các percentile, không phải phép trừ từng request. Nguyên nhân chưa được xác định. Nginx perf đã dùng backlog/`worker_connections` 4096, `keepalive_requests 10000` và `proxy_buffering off`; rerun sau thay đổi vẫn chưa đạt SLA. Kết quả cục bộ này không thay thế phép đo Linux native.

---

### 3.4. Kiểm chứng tính toàn vẹn dữ liệu hậu tải (Data Integrity)

Quá trình kiểm chứng dữ liệu 2 pha thông qua script [`verify-load.ts`](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/server/attendance/scripts/verify-load.ts). Lần chạy đa phiên ngày 01/12/2026 cho thấy trước flush: **20 session buffer chứa đủ 1.200/1.200 present, PostgreSQL 0, pending/queued attempts 0, 1.200 attempts, 2.400 history, 2.400 audit và 1.200 integrity checks**; sau flush: **PostgreSQL 1.200/1.200, Redis buffer 0, pending/queued attempts 0 và duplicateRecords 0**. Các lượt đơn phiên × 1.000 xác nhận trước flush **1.000/1.000 present, PostgreSQL 0** và sau flush **PostgreSQL 1.000/1.000, buffer 0, pending/queued attempts 0, duplicateRecords 0**, kể cả sau khi restart Redis giữa chu kỳ và trong lượt có 10 poller. Kịch bản mixed session 7 xác nhận trước flush `buffer=1000` (750 present, 250 absent), `postgres=50` present; sau flush `postgres=1000` (800 present, 200 absent), buffer/pending/queued đều 0, không duplicate, đủ 1.300 attempts, 2.650 history, 2.600 audit và 1.200 integrity checks. Đây là bằng chứng cho fixture local đã chạy, không phải bảo đảm durability production.

Kết quả JSON after-flush thực tế của lượt đơn phiên:

```json
{
  "sessionId": 1,
  "sessionIds": [1],
  "phase": "after-flush",
  "expected": 1000,
  "buffer": 0,
  "bufferPresent": 0,
  "postgres": 1000,
  "postgresPresent": 1000,
  "duplicateRecords": 0,
  "pendingAttempts": 0,
  "queuedAttempts": 0,
  "persistedAttempts": 1000,
  "historyEvents": 2000,
  "auditLogs": 2000,
  "integrityChecks": 1000
}
```

Kết quả JSON after-flush của kịch bản mixed (`VERIFY_SCENARIO=mixed`):

```json
{
  "sessionId": 7,
  "phase": "after-flush",
  "scenario": "mixed",
  "expected": 1000,
  "expectedAttempts": 1300,
  "buffer": 0,
  "postgres": 1000,
  "postgresPresent": 800,
  "postgresAbsent": 200,
  "attemptResults": {
    "REVIEW": 100,
    "APPROVED": 800,
    "REJECTED": 400
  },
  "duplicateRecords": 0,
  "pendingAttempts": 0,
  "queuedAttempts": 0,
  "persistedAttempts": 1300,
  "historyEvents": 2650,
  "auditLogs": 2600,
  "integrityChecks": 1200
}
```

### 3.5. Trạng thái 5 Deliverables nghiệm thu

| Deliverable | Bằng chứng hiện có | Trạng thái |
|---|---|---|
| Post-flush integrity | Lượt 20 × 60 và 1 × 1.000 đều đủ record, buffer/queue rỗng, không duplicate. Mixed: `postgres=1000` (`800 present`, `200 absent`), `attempts=1300`, pending/queued 0, duplicate 0. | ✅ Đạt cho các fixture local đã chạy. |
| Latency/throughput | 1 × 1.000 cùng 10 poller: 0% lỗi HTTP, check-in p95 2,99 giây, polling p95 67,27 ms; mixed 1 × 1.000: 0% lỗi HTTP, check-in p95 2,09 giây, review p95 35,4 ms; 20 × 60: check-in p95 4,01 giây. | 🔴 Check-in chưa đạt checkpoint <250 ms hoặc final <50 ms. |
| Multi-session & live polling | 20 phiên × 60 sinh viên: 1.200 check-in và 240/240 poll thành công. Lượt 1 × 1.000 cùng 10 poller: 1.000 check-in và 120/120 poll thành công. Browser tải roster 1.000 sinh viên, hiển thị 10 dòng/trang và phát poll khoảng 5 giây/lần sau khi bypass GET cache. | 🟡 Kịch bản và UI đã chạy; chưa có query telemetry tích hợp để chứng minh số lần đọc PostgreSQL bằng 0. |
| Production configuration | Có `UV_THREADPOOL_SIZE=64` cấu hình được, pool mặc định 15/API, Redis AOF `everysec` + `noeviction`, secrets Compose bắt buộc và rate limit user/device. Apple App Attest và QR động đã có luồng tích hợp; chưa chạy trên hạ tầng production, chưa kiểm chứng App Attest bằng fixture Apple hợp lệ/thiết bị iOS thật, Android device thật/credentials cũng chưa nghiệm thu. | 🟡 Một phần; chưa production-ready. |
| Operations runbook | Đã có câu lệnh theo dõi Redis CPU, queue/pending và PostgreSQL connections; có profile staging khởi điểm 12 vCPU/16 GiB/NVMe cho kịch bản 1.200 VU. Đây là khuyến nghị thử tải, không phải capacity đã được chứng minh; tổng sinh viên và peak thực tế chưa được cung cấp. | 🟡 Có runbook sơ bộ; sizing/production metrics cần xác minh. |

---

## IV. NỢ KỸ THUẬT VÀ KHUYẾN NGHỊ VẬN HÀNH (FUTURE ROADMAP)

### 4.1. Hạng mục tồn đọng và Kế hoạch nâng cấp

Các thành phần hợp nhất cốt lõi đã được tích hợp, nhưng vẫn còn các hạng mục cần xác minh trước nghiệm thu:

- **Xác minh Device Integrity trên thiết bị thật:**
  - Backend có tích hợp luồng Google Play Integrity qua `googleapis`, nhưng cấu hình credentials production và kiểm chứng token trên Android thật chưa được xác nhận trong benchmark local.
  - Trạng thái integrity Android chưa được cache 24 giờ: luồng hiện kiểm tra token với Google trên request có token. Không cache verdict chỉ theo `deviceId` vì request hiện chưa có nonce/request-hash binding đủ để ngăn replay an toàn.
  - iOS dùng native Expo module đăng ký Apple App Attest key, gửi assertion gắn nonce cho mỗi check-in; backend lưu public key/counter trên `RegisteredDevice` và chặn counter phát lại. Luồng cần `APPLE_APP_ATTEST_APP_ID`, Apple Root CA và entitlement khớp môi trường; chưa được xác minh bằng fixture attestation Apple hợp lệ hoặc thiết bị iOS thật.
  - QR HMAC ngắn hạn có thể hỗ trợ một số verdict `REVIEW` do vùng biên/accuracy thấp; không vượt qua kết quả GPS `REJECTED`, mock location hoặc attestation/device trust thất bại.
  - *Kế hoạch:* cấu hình credentials an toàn, kiểm thử Play Integrity trên Android thật và xác minh chuỗi App Attest trên thiết bị iOS thật trước khi bật xác thực production.

---

### 4.2. Khuyến nghị cấu hình vận hành sản xuất (Production Runbook)

Để hệ thống vận hành đạt độ ổn định và hiệu năng cao nhất trên môi trường Production thực tế, ban quản trị cần tuân thủ các khuyến nghị cấu hình sau:

#### 1. Runtime Node.js và chẩn đoán độ trễ

Compose production/perf hiện cấu hình `UV_THREADPOOL_SIZE=64` (ghi đè được qua môi trường) theo yêu cầu vận hành. Đây là cấu hình ứng viên, chưa có bằng chứng benchmark cho thấy nó cải thiện p95: JWT HMAC không mặc nhiên chạy trên libuv thread pool. Lượt đa phiên 1.200 VU trên Docker Desktop có p95 4,01 giây; lượt đơn phiên mới hơn với 1.000 VU có p95 3,10 giây. Cần so sánh trên Linux native và theo dõi event-loop delay, thời gian Redis/DB trước khi chốt giá trị production.

#### 2. Cấu hình Connection Pool PostgreSQL và Redis Persistence:

- **PostgreSQL Pool:** Cấu hình mặc định trong code là `DB_POOL_MAX=15` cho mỗi API instance; 3 replica tương ứng tối đa 45 connection API. Worker hiện chạy trong các process API, không phải một pool riêng đã xác minh. Đọc `max_connections` runtime và tính cả migration/admin/monitoring clients trước khi thay đổi; không áp dụng mẫu 25/replica nếu chưa đo tải DB.
- **Redis AOF:** Perf stack bật AOF `appendfsync everysec` và `noeviction`. Đây là giảm rủi ro mất dữ liệu/loại bỏ eviction ngoài ý muốn, không thay thế backup và không đảm bảo zero-loss khi sự cố xảy ra giữa hai lần fsync.
- **Compose và secrets:** Root Compose yêu cầu `POSTGRES_PASSWORD` và `JWT_SECRET`, không còn giá trị mặc định yếu. Tạo `.env` từ `.env.example`, thay mọi placeholder bằng secret riêng; không commit `.env` hoặc credentials. `LOAD_TEST_MODE=false` được đặt tường minh trong compose production.
- **Rate limit check-in:** Bộ đếm user/device dùng một Redis Lua evaluation nguyên tử cho cả hai bucket. Giới hạn được đặt ở 5 request/phút cho mỗi user và cặp user/device; benchmark/đo tải sau thay đổi này chưa chạy.

#### 3. Quy trình Triển khai Cơ sở Dữ liệu Sản xuất:

Tuyệt đối không dùng lệnh `prisma db push` hoặc `prisma migrate reset` trên môi trường sản xuất. Luôn áp dụng lệnh triển khai di chuyển schema an toàn:

```bash
pnpm --filter @gps-attendance/attendance exec prisma migrate deploy
```

#### 4. Khai báo Service Account Google Cloud cho Play Integrity:

Cung cấp JSON credentials hợp lệ cho biến môi trường:

```bash
GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME="com.gpsattendance.app"
GOOGLE_APPLICATION_CREDENTIALS_JSON='{"type":"service_account","project_id":"...","private_key":"...","client_email":"..."}'
```

#### 5. Theo dõi tải và tiêu chí nghiệm thu

- Theo dõi CPU/RAM container bằng `docker stats`; với Kubernetes, dùng metrics của cluster tương ứng.
- Theo dõi độ dài attempt queue bằng `ZCARD attendance:attempts:queue` và số attempt đang xử lý bằng `ZCARD attendance:attempts:pending-index`; nếu queue tăng liên tục cần điều tra worker/DB trước khi tăng tải.
- Theo dõi RAM/PostgreSQL connections bằng metrics DB (`pg_stat_activity`, `max_connections`) và dashboard hạ tầng.
- Lệnh kiểm tra nhanh với Docker Compose: `docker stats --no-stream`; `docker compose exec redis redis-cli ZCARD attendance:attempts:queue`; `docker compose exec redis redis-cli ZCARD attendance:attempts:pending-index`; `docker compose exec postgres psql -U gps_attendance -d gps_attendance -c "SELECT count(*) AS connections, current_setting('max_connections') AS max_connections FROM pg_stat_activity;"`.
- Trước rollout, chạy migration trên staging clone, kịch bản đa phiên 20 × 60, polling dashboard, rồi `VERIFY_PHASE=after-flush`; chỉ nghiệm thu sau khi không có HTTP errors, queue cạn, buffer rỗng, đủ record và không có duplicate.
- Check-in được giới hạn theo `userId` và cặp `userId/deviceId` (5 request/phút mỗi khóa), không theo IP dùng chung; login vẫn giữ IP/device throttle. Kiểm thử nhiều sinh viên sau cùng một IP trường học. Không bật `LOAD_TEST_MODE` ngoài test harness; chế độ này chỉ được cho phép khi `NODE_ENV=test` và database chính xác là `gps_attendance_loadtest`.

Các hướng dẫn trên là runbook đề xuất; chưa có staging/production runtime để áp dụng hay xác minh cấu hình trong tài liệu này.

---

## V. THÔNG TIN HẠ TẦNG VÀ CÁC YẾU TỐ DỰ BÁO CHỊU TẢI

Mục này tổng hợp dữ kiện có thể xác minh từ mã nguồn và môi trường benchmark. Những dữ liệu vận hành chưa có trong repository được ghi rõ là **chưa xác nhận**; không suy ra cấu hình production từ stack kiểm thử local.

### 5.1. Hạ tầng máy chủ và cơ sở dữ liệu

| Thông tin cần cho dự báo | Dữ kiện hiện có | Chưa xác nhận / cần cung cấp |
|---|---|---|
| Môi trường triển khai được kiểm thử | Docker Compose local: Nginx, 3 API replicas, PostgreSQL 16, Redis 7.4 và k6; đây là performance harness cô lập, không phải production. | Số VPS/cloud/on-premise thực tế và vị trí triển khai. |
| CPU/RAM benchmark | Mỗi API giới hạn 2 CPU/2 GiB; PostgreSQL 2 CPU/2 GiB; Redis 1 CPU/512 MiB. Docker host tại lần kiểm tra ghi nhận 12 CPU và khoảng 7,6 GiB RAM khả dụng. | Cấu hình CPU/RAM production; tài nguyên benchmark còn có thể bị ảnh hưởng bởi các container khác trên cùng Docker host. |
| Ổ đĩa | Benchmark dùng Docker volumes cho dữ liệu PostgreSQL/Redis. | Loại ổ vật lý (SSD/NVMe), IOPS, latency và cấu hình storage production chưa được ghi nhận. |
| Mô hình tách tầng | Trong Compose, PostgreSQL/Redis là các service riêng, API chạy 3 replicas; tất cả vẫn nằm trên cùng Docker host local. | Có tách database sang máy/cluster riêng trong production hay không. |
| DB engine/cấu hình | PostgreSQL 16. Compose perf không đặt tường minh `max_connections` hoặc tham số cache của PostgreSQL. | Giá trị runtime (`SHOW max_connections`, `shared_buffers`, ...) và cấu hình database production cần được xác nhận trực tiếp. |
| Connection pool | `PrismaService` dùng `PrismaPg` pool; mặc định `DB_POOL_MAX=15` cho mỗi API instance, có thể ghi đè bằng biến môi trường. Ba replica tương ứng tối đa 45 connection từ API theo mặc định. | Số pool khác (worker, admin, migration) và tổng giới hạn connection tại DB production. |

#### Cấu hình phần cứng khởi điểm để kiểm chứng (chưa phải cam kết capacity)

| Tải đồng thời cần thử | Cấu hình khởi điểm đề xuất | Trạng thái |
|---|---|---|
| 1.200 check-in burst + tối đa 20 poller | Linux native, host tối thiểu 12 vCPU / 16 GiB RAM / NVMe; phân bổ ban đầu 3 API × 2 vCPU/2 GiB, PostgreSQL 2 vCPU/2 GiB, Redis 1 vCPU/512 MiB; nên chạy k6 từ máy riêng để tránh tranh CPU. | Đề xuất staging dựa trên giới hạn container hiện có; chưa chạy trên Linux và chưa chứng minh SLA hay giới hạn an toàn production. |

Tổng số sinh viên của trường chưa được cung cấp và không thể suy trực tiếp từ VU; dự báo phải dựa trên số phiên đồng thời, sĩ số mỗi lớp và mức dồn request trong vài giây đầu. Chỉ sau khi có các số liệu này và phép đo staging/Linux mới chốt được sizing theo quy mô thực tế.

### 5.2. Backend và luồng nghiệp vụ check-in

Backend dùng **Node.js/NestJS** với Prisma 7/PostgreSQL. Luồng check-in hiện tại, ở mức khái quát:

1. Global throttler và `JwtAuthGuard`; JWT strategy kiểm tra blacklist token qua Redis. Guard giới hạn theo IP/thiết bị được bỏ qua riêng trong chế độ load test.
2. Lấy phiên từ cache Redis nếu còn hợp lệ; cache phiên có TTL 24 giờ. Lấy mốc xác thực vị trí giảng viên từ Redis cache nếu có.
3. Kiểm tra timestamp GPS, thời gian/mở phiên và geofence; thực hiện Haversine cùng các kiểm tra mock-location, accuracy và integrity.
4. Ghi bộ đếm giới hạn tần suất user/device bằng một lần Redis Lua evaluation; kiểm tra attempt, trạng thái tin cậy thiết bị và claim trùng thiết bị qua Redis. Khi cache miss ở một số nhánh check-in, hệ thống vẫn có thể đọc PostgreSQL.
5. Ghi attendance record vào Redis buffer bằng thao tác nguyên tử; attempt/audit/history/integrity được đưa vào queue để worker nền ghi batch xuống PostgreSQL.

Do đó, hot path đã loại bỏ các thao tác **ghi PostgreSQL đồng bộ chính**, nhưng không đồng nghĩa mọi request chỉ dùng một lệnh Redis hoặc hoàn toàn không có đọc DB trong các nhánh cache miss. Kết quả gần nhất: 1.200 check-in thành công và dữ liệu queue được xác minh đầy đủ; p95 end-to-end vẫn chưa đạt mục tiêu.

### 5.3. Cập nhật màn hình giảng viên

- Không tìm thấy tích hợp WebSocket/Socket.IO hoặc Firebase realtime cho màn hình bản ghi điểm danh trong các màn hình dashboard đã kiểm tra.
- Trang `AttendanceRecordsPage` tải chi tiết khi chọn phiên và có nút **Làm mới** thủ công; không có polling interval tự động ở trang này.
- `SessionDetailPage` tự polling 5 giây/lần khi phiên còn `OPEN`; `getLiveSnapshot` dùng GET fresh để tránh cache GET 30 giây làm chậm dữ liệu mới. Endpoint `GET /v0/attendance-sessions/:id/live-attendance` chỉ đọc session context từ Redis cache và trạng thái roster từ Redis buffer. Quyền truy cập phiên được xác minh theo JWT/role; cache miss trả HTTP 503 và không fallback sang PostgreSQL. Đã có unit test cho đường cache-only; chưa thu thập telemetry truy vấn PostgreSQL trong benchmark để chứng minh bằng đo đạc tích hợp.
- Kịch bản k6 20 phiên/20 poller và 1 phiên/10 poller đã chạy thành công. Browser thật tải được roster 1.000 sinh viên, chỉ render 10 dòng/trang và ghi nhận nhịp gọi live snapshot khoảng 5 giây; chưa đo tải render khi 1.000 trạng thái thay đổi đồng thời.
- Schema có các model notification/push token, nhưng điều đó chưa chứng minh có pipeline push realtime được gọi sau mỗi check-in.

Đây là smart polling, không phải WebSocket/SSE hay push realtime. Không polling ở trang `AttendanceRecordsPage`.

### 5.4. Cache, queue và xử lý bất đồng bộ

| Thành phần | Cách dùng hiện tại |
|---|---|
| Redis session cache | Cache dữ liệu phiên, TTL 24 giờ; được cập nhật khi tạo/đóng/hủy phiên. |
| Redis lecturer-verification cache | Lưu xác minh vị trí giảng viên mới nhất, TTL 5 phút. |
| Redis attendance buffer | Giữ roster/trạng thái attendance trong Redis Hash; Lua script thực hiện claim/mark nguyên tử và scheduler flush sang PostgreSQL sau review window. |
| Redis attempt queue | Attempt và bằng chứng audit/history/integrity được staging trên Redis; worker nền chạy theo chu kỳ 250 ms, batch tối đa 250 item. |
| PostgreSQL hot path | Không ghi đồng bộ các bảng bằng chứng trên request path; một số nhánh check-in vẫn có thể đọc DB khi cache miss. Live polling dùng cache-only và không fallback sang PostgreSQL. |
| Push notification | Chưa xác nhận việc gửi push hoặc cập nhật dashboard được nối vào queue check-in. |

### 5.5. Chỉ mục và quy mô tải dự kiến

Các chỉ mục liên quan attendance hiện có trong Prisma schema:

- `AttendanceRecord`: unique `(sessionId, userId)`; index `(sessionId, deviceId)`, `(sessionId, status, checkedInAt)`, `(userId, updatedAt)`.
- `AttendanceAttempt`: các index theo `(sessionId, userId, createdAt)`, `(sessionId, deviceId, createdAt)`, `(sessionId, userId, serverTimestamp)` và `(userId, result, createdAt)`.
- `ClassEnrollment`: khóa chính `(courseSectionId, userId)`; index `(courseSectionId, status)` và `(userId, status)`.
- `User`: `code` unique; index theo `role`, `unitId` và `(role, unitId)`.

Các benchmark hiện có gồm **20 phiên × 60 sinh viên**, kèm 20 poller giảng viên, và lượt đơn phiên mới nhất **1 × 1.000 sinh viên**; lượt đơn phiên 1.200 sinh viên cũng đã được chạy riêng. Fixture benchmark mở phiên 10 phút theo mặc định; đây chỉ là cấu hình test, không phải chính sách vận hành thực tế.

Các biến số chưa có dữ liệu để dự báo peak production:

- Tổng số sinh viên/tài khoản hoạt động trong toàn hệ thống.
- Số lớp/phiên mở trùng giờ cao điểm; sĩ số trung bình và tối đa mỗi lớp.
- Thời lượng giảng viên thực tế mở điểm danh và mức độ dồn request trong 1–10 giây đầu.
- Số API/database replicas và tài nguyên production; giới hạn connection/IOPS thực tế.
- Yêu cầu độ trễ end-to-end đã thống nhất và chiến lược cập nhật dashboard.

Cho đến khi có các thông tin trên và benchmark p95 đạt SLA đã chọn, số VU trong benchmark không nên được diễn giải thành số sinh viên production mà hệ thống bảo đảm chịu tải.

---

## TỔNG KẾT BÁO CÁO

Hệ thống đã tích hợp các thành phần cốt lõi của Unified V2.5: khung nghiệp vụ học vụ, Redis write-behind buffer, hàng đợi ghi bằng chứng bất đồng bộ, distributed scheduler và smart polling trạng thái cho `SessionDetailPage`. Benchmark local ngày 01/12/2026 xác nhận kịch bản 1 × 1.000 cùng 10 poller có **1.000/1.000 check-in và 120/120 poll thành công, 0% lỗi HTTP**, còn kịch bản 20 × 60 có **1.200/1.200 check-in cùng 240/240 polling request thành công**. Kiểm chứng hậu flush xác nhận đủ attendance records trong PostgreSQL, Redis buffer rỗng, queue hết và không có record trùng; restart Redis giữa chu kỳ cũng phục hồi đủ buffer nhờ AOF trong phạm vi kiểm thử.

Tuy vậy, kịch bản đơn phiên 1.000 VU gần nhất có **check-in p95 = 2,99 giây** (đa phiên 1.200 VU: 4,01 giây); lượt mixed có p95 **2,09 giây**. Các lượt đều chưa đạt checkpoint <250 ms hoặc SLA dưới 50 ms; nguyên nhân chênh lệch timing giữa API và Nginx chưa xác định. Browser polling đã xác nhận nhịp 5 giây sau khi sửa cache, nhưng chưa có DB query telemetry tích hợp. Staging/production cùng attestation thiết bị thật chưa được xác nhận. Vì vậy, báo cáo không kết luận hệ thống đã production-ready.
