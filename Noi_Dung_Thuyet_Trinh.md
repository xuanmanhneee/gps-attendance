# Nội dung thuyết trình bảo vệ đồ án – 24 slide

**Thời lượng:** 15 phút | **Phong cách:** Tech Architecture – Dark Blue

**Mức độ hoàn thiện nội dung thuyết trình:** **100%** theo khung 24 slide đã xác định.

**Phân biệt rõ:** Con số này là mức hoàn thành nội dung trình bày; không đồng nghĩa toàn bộ BLE/Attestation/Redis Sentinel đã được nghiệm thu trên thiết bị và hạ tầng production.

**Cách sử dụng:** Mỗi slide gồm **Thông điệp cần nói**, **Nội dung chính** và **Sơ đồ minh họa**. Sơ đồ là phương tiện trực quan, không thay thế phần giải thích của người thuyết trình.

---

## Slide 1 — Trang bìa

### HỆ THỐNG ĐIỂM DANH THÔNG MINH ĐỊNH VỊ GPS VÀ CHỐNG GIAN LẬN ĐA TẦNG

- Trường Đại học Đà Lạt – Khoa Công nghệ Thông tin
- Tháng 12/2026
- GVHD: **ThS. Trần Nhật Quang**
- Nhóm:
  - Phạm Nguyễn Ngọc Phước – 2312718
  - Phan Lê Xuân Mạnh – 2312686
  - Mai Quý Phước – 2312716

---

## Slide 2 — Bài toán thực tiễn và mục tiêu

### Nội dung cần nói

- Điểm danh là thao tác diễn ra đồng loạt trong thời gian ngắn, nên bài toán vừa có yêu cầu nghiệp vụ vừa có yêu cầu xử lý tải.
- Phương pháp giấy, QR tĩnh hoặc GPS đơn lẻ chỉ giải quyết một phần: thiếu truy vết, dễ chia sẻ mã hoặc dễ bị giả lập vị trí.
- Ghi trực tiếp vào PostgreSQL cho từng request có thể tạo nhiều giao dịch ghi, lock và tranh chấp tài nguyên trong cùng một cửa sổ.
- Hệ thống hướng đến ba mục tiêu: xác thực đa tín hiệu, tiếp nhận đột biến có kiểm soát và lưu trữ đối soát được.

### 4 bất cập

- Điểm danh giấy **tốn 5–15 phút**, thiếu truy vết.
- QR tĩnh dễ chụp, gửi cho người khác.
- GPS đơn lẻ dễ bị Fake GPS, không phân biệt tầng.
- Ghi CSDL đồng bộ gây khóa và nghẽn đầu giờ.

### Mục tiêu

- Monorepo thống nhất: `@gps-attendance/shared`
- Xác minh **đa tầng**: GPS + Neo kép + BLE + phần cứng
- Xử lý bất đồng bộ: Redis + Worker + PostgreSQL

```mermaid
flowchart LR
    A["Điểm danh giấy"] --> A1["Mobile + Dashboard"]
    B["QR tĩnh"] --> B1["QR động 30 giây"]
    C["GPS đơn lẻ"] --> C1["Haversine + BLE"]
    D["Ghi DB đồng bộ"] --> D1["Redis + Worker batch"]
```

---

## Slide 3 — Định vị Haversine

### Nội dung cần nói

- Backend không dựa vào tọa độ thô của thiết bị; server tính lại khoảng cách Haversine từ tọa độ của điểm danh đến tâm geofence.
- `INSIDE` là trường hợp sai số GPS vẫn nằm hoàn toàn trong bán kính; `OUTSIDE` là trường hợp chắc chắn nằm ngoài và bị loại cứng.
- `UNCERTAIN` là giao thoa sai số, vì vậy hệ thống có thể kích hoạt Neo kép, yêu cầu QR hoặc chuyển sang `REVIEW` thay vì kết luận quá sớm.
- Timestamp GPS cũ hoặc lệch tương lai bị loại để tránh dữ liệu định vị không còn tươi.
- Công thức khoảng cách với $R \approx 6.371.000m$:

  $a_h=\sin^2(\frac{\Delta\phi}{2})+\cos\phi_1\cos\phi_2\sin^2(\frac{\Delta\lambda}{2})$

  $d=2R\cdot atan2(\sqrt{a_h},\sqrt{1-a_h})$
- `INSIDE`: $d+a \le r$
- `OUTSIDE`: $d-a>r$ → `OUT_OF_RANGE`
- `UNCERTAIN`: $d-a\le r<d+a$ → Neo kép / `REVIEW`
- GPS quá cũ hoặc lệch tương lai → `GPS_STALE`

```mermaid
flowchart LR
    T["Tâm phiên"] --> I["INSIDE"]
    T --> U["UNCERTAIN"]
    T --> O["OUTSIDE"]
```

---

## Slide 4 — Neo kép và BLE theo tầng

### Nội dung cần nói

- Giảng viên xác thực vị trí thực tế tại lớp tạo một neo động thứ hai cho các trường hợp GPS ở vùng biên.
- BLE được dùng để bổ sung bằng chứng về tầng/phòng: beacon xoay vòng mỗi 30 giây để tránh thu lại một beacon cũ.
- Sinh viên quét BLE và lấy GPS song song; backend vẫn xác thực lại dữ liệu, không tin hoàn toàn kết quả do mobile tự báo.
- QR động là lớp dự phòng ở giảng đường và không thay thế toàn bộ kiểm tra GPS, thiết bị và lịch sử.
- RSSI chịu ảnh hưởng vật liệu công trình và thiết bị nên là tín hiệu hỗ trợ, chưa phải bằng chứng tuyệt đối.
- **Neo kép giảng viên:** vị trí thực tế làm mốc xác minh vùng biên.
- **BLE 30 giây:** quảng bá `sessionShortId + floor + HMAC-SHA256`.
- **Sinh viên:** quét đồng thời GPS/BLE trong tối đa 2,5 giây.
- **QR động 30 giây:** phương án dự phòng.
- **Nghiệm thu còn thiếu:** build APK/native BLE, thử nhiều dòng Android/iOS thật, đo RSSI giữa các phòng/tầng và hiệu chỉnh threshold theo công trình.
- Chưa ghi nhận tỷ lệ nhận diện đúng tầng 98% hoặc chặn sai tầng 100%; đó là tiêu chí cần đo thực địa, không phải kết quả hiện tại.

```mermaid
flowchart TD
    GV["Giảng viên<br/>BLE Beacon"] --> T3["Tầng 3"]
    T3 --> SV1["Sinh viên cùng tầng"]
    T3 -. "Sai/RSSI yếu" .-> SV2["Khác tầng hoặc ngoài lớp"]
    SV2 --> REVIEW["REVIEW / QR"]
```

- RSSI chỉ là tín hiệu heuristic; chưa có bằng chứng thiết bị thật về độ chính xác tầng tuyệt đối.

---

## Slide 5 — Chứng thực phần cứng

### Nội dung cần nói

- Chuỗi nonce ngăn bằng chứng cũ hoặc bằng chứng lấy từ một phiên/kết nối khác được mang sang lần điểm danh mới.
- Chuỗi nonce gắn chặt với JWT người dùng, session và `deviceId`, đồng thời chỉ được tiêu thụ một lần trong Redis.
- Google Play Integrity và Apple App Attest được xử lý ở server; ứng dụng không được xem là nguồn tin cậy cuối.
- iOS sử dụng `signCount` tăng đơn điệu để phát hiện replay/assertion cũ.
- Cơ chế duplicate device giảm khả năng nhiều tài khoản cùng dùng một thiết bị trong cùng phiên.
- Mobile tạo `deviceId`, lưu trong SecureStore.
- Backend tạo nonce `32-byte Base64URL`.
- Redis lưu nonce theo `(userId, sessionId, deviceId)`, TTL **120 giây**.
- **Android:** Google Play Integrity với đủ `PLAY_RECOGNIZED`, `MEETS_DEVICE_INTEGRITY`, `LICENSED`.
- **iOS:** kiểm tra X.509 và `signCount` tăng đơn điệu.
- 1 `deviceId` chỉ điểm danh cho một tài khoản trong cùng phiên.
- **Nghiệm thu staging còn thiếu:** lấy token Google Play Integrity thật, attestation object/assertion Apple thật, kiểm tra nonce, replay counter, package/bundle ID và device verdict.
- Cấu hình môi trường và module source đã có; chưa có bằng chứng nghiệm thu end-to-end trên thiết bị thật.

```mermaid
sequenceDiagram
    participant M as Mobile
    participant A as Backend
    participant R as Redis
    participant P as Google/Apple
    M->>A: deviceId + sessionId
    A->>R: nonce + TTL 120s
    A-->>M: nonce
    M->>P: tạo attestation
    P-->>M: proof
    M->>A: gửi proof
    A->>R: xác minh + tiêu thụ nonce
    A->>P: xác minh server-side
```

---

## Slide 6 — Phiên đăng nhập và bảo mật tài khoản

### Nội dung cần nói

- Account đại diện cho thông tin đăng nhập, trong khi User đại diện cho hồ sơ học vụ/nghiệp vụ.
- JWT access token ngắn hạn xác nhận danh tính và role; các thao tác nghiệp vụ dùng `User.id` thay cho `Account.id`.
- Refresh token không lưu raw token mà lưu hash, JTI và family để hỗ trợ rotation.
- Khi refresh mã cũ được phát hiện trong cùng family, server thu hồi chuỗi mã liên quan để hạn chế token bị đánh cắp.
- Đăng nhập/đặt lại mật khẩu có nhiều phương án khác nhau nhưng cùng tuân thủ response và kiểm soát account.
- Tách `Account` (đăng nhập) khỏi `User` (nghiệp vụ).
- JWT `sub` là `User.id`.
- Refresh token lưu token hash, JTI và `family_id`.
- Phát hiện token reuse → thu hồi toàn bộ family.
- Hỗ trợ **bcrypt, Google OAuth và OTP email**.
- OTP quên mật khẩu: **6 số, TTL 300 giây, khóa sau 5 lần sai**.

```mermaid
stateDiagram-v2
    [*] --> Token1
    Token1 --> Token2: Rotation
    Token2 --> Token3: Rotation
    Token2 --> Revoked: Phát hiện reuse
    Token3 --> Revoked
    Revoked --> [*]
```

---

## Slide 7 — Hạ tầng chịu tải và xử lý bất đồng bộ

### Nội dung cần nói

- Nginx phân phối request đến 3 API replicas. API xác thực JWT và policy check-in, sau đó ghi attempt/trạng thái live vào Redis; PostgreSQL không phải nhận cả chuỗi ghi đồng bộ trước khi API trả phản hồi.
- Redis là lớp tiếp nhận nóng, không thay PostgreSQL: attempt queue giữ từng lượt gửi; attendance buffer giữ trạng thái tổng hợp theo session/user. Một Worker xử lý queue trên 2 shard rồi ghi dữ liệu bền vững vào PostgreSQL.
- Cấu hình đã chọn là pool API/Worker `2/3`, batch attempt `250`, roster/buffer initialization `500`, final attendance flush `100`; đây là ba batch cho ba công đoạn riêng.
- Backpressure đọc backlog đã cache 500 ms; khi queue lớn hơn `2.000`, check-in bị từ chối bằng HTTP 503 và `Retry-After: 5` để Worker có thời gian drain.
- Khi finalize, hệ thống đóng băng buffer, bulk upsert attendance và chỉ dọn buffer sau DB commit. Reconciler quét session cần phục hồi khoảng mỗi 60 giây.
- Perf stack đang dùng Redis Standalone. Sentinel mới ở mức hỗ trợ/mô phỏng lab, chưa nghiệm thu failover production. Kết quả soak và giới hạn flush được trình bày ở Slide 22.

### Luồng nóng

- Client → Nginx → 3 API replicas.
- API xác thực, áp dụng policy và cập nhật Redis queue/buffer.
- API trả kết quả; Prometheus thu metrics từng API replica.

### Luồng lạnh

- 1 Worker / 2 shards lấy tối đa 250 attempt mỗi batch.
- Ghi attempt, history, audit và integrity xuống PostgreSQL.
- Khi session chốt: final attendance flush theo batch 100; buffer chỉ được xóa sau commit.

### Cấu hình và bảo vệ tải

- Topology: `Nginx → 3 API → Redis → 1 Worker → PostgreSQL`
- `WORKER_SHARDS=2`; pool API/Worker `2/3`
- Batch: attempt `250` / roster `500` / final flush `100`
- Backpressure `2000`; vượt ngưỡng trả `503`, `Retry-After: 5`
- Redis perf: Standalone, AOF `everysec`, `noeviction`

```mermaid
flowchart LR
    C["Mobile / Web / k6"] --> LB["Nginx"]
    LB --> API["3 API replicas"]
    API -->|Validate + enqueue| R["Redis<br/>attempt queue + attendance buffer"]
    API -. metrics .-> P["Prometheus → Grafana"]
    R -->|2 shards / batch 250| W["1 Worker"]
    API -. "DB reads" .-> DB["PostgreSQL"]
    W -->|Attempts / history / audit / integrity| DB
    W -->|Final flush batch 100| DB
    W -. metrics .-> P
    DB -->|Sau commit mới dọn buffer| R
    R -. "backlog > 2.000" .-> BP["HTTP 503<br/>Retry-After: 5"]
```

---

## Slide 8 — Công nghệ sử dụng

### Nội dung cần nói

- Monorepo giúp backend, mobile, dashboard và shared contract cùng sử dụng TypeScript/DTO, đồng thời `@gps-attendance/shared` giảm sai khác contract.
- NestJS/Fastify tổ chức controller, guard, service và repository; Prisma là adapter truy cập PostgreSQL.
- Redis/ioredis cung cấp Lua, buffer, queue, lease và cache; không dùng Redis làm nguồn attendance chính sau khi flush.
- Expo SDK 54 và React/Vite là hai ứng dụng client; Docker Compose chỉ thị môi trường local/perf.
- Prometheus, Grafana và k6 tạo vòng quan sát-đo tải-tối ưu; GitHub Actions tạo cổng build/test.
- **Monorepo:** pnpm Workspaces, TypeScript
- **Backend:** NestJS 11, Fastify, Prisma 7
- **Dữ liệu:** PostgreSQL 16, Redis 7, ioredis
- **Mobile:** React Native / Expo SDK 54
- **Web:** React 19 / Vite
- **Vận hành:** Prometheus, Grafana, k6, Docker, GitHub Actions

```mermaid
flowchart TB
    C["Mobile / Web / Integration"] --> API["NestJS + Fastify"]
    API --> D["Redis + PostgreSQL"]
    API --> W["Worker"]
    W --> D
    API --> O["Prometheus / Grafana"]
    W --> O
```

---

## Slide 9 — Yêu cầu chức năng và phi chức năng

### Nội dung cần nói

- Yêu cầu chức năng được chia theo tác nhân: participant dùng mobile, organizer/admin dùng dashboard, Integration Client dùng API và vận hành dùng health/metrics.
- Mỗi nhóm có mã FR để truy vết implementation và test: mobile `FR-M`, web `FR-W`, tích hợp `FR-I`, vận hành `FR-O`.
- Yêu cầu phi chức năng không chỉ có độ trễ: còn có throughput pilot, toàn vẹn dữ liệu, sẵn sàng Redis, bảo mật attestation và khả năng theo dõi.
- `P95 < 250 ms` là ngưỡng kết quả HTTP đo trong các kịch bản nhất định; không thay cho thời gian flush bền vững.
- Pilot laptop khuyến nghị `80–100 req/s` vì k6 cùng chạy với stack trên một máy; mức 150 req/s chỉ là tham chiếu benchmark khác, chưa phải load tối ưu laptop.

### Chức năng

- Mobile: `FR-M01…M12`
- Web Admin: `FR-W01…W13`
- Tích hợp: `FR-I01…I07`
- Vận hành: health, metrics, backup/restore

### Phi chức năng

- HTTP `P95 < 250 ms`
- Pilot laptop: `80–100 req/s`
- Trần benchmark tham chiếu: `150 req/s`
- Lưu ý: chưa coi là SLA production

---

## Slide 10 — RBAC và Use Case tổng quát

### Nội dung cần nói

- Phân quyền nội bộ gồm 3 role: `participant`, `organizer`, `admin`; Integration Client là boundary ngoài bằng API key.
- Participant chủ yếu thực hiện chứng thực thiết bị, nhận phiên, điểm danh và OTP email.
- Organizer tạo/quản lý phiên, theo dõi attempt, phát BLE, duyệt REVIEW và chốt phiên.
- Admin quản lý học vụ, Location Registry, thiết bị, account và roster; quyền ghi luôn được Backend kiểm tra dù UI có ẩn menu.
- 8 use case cốt lõi ghép thành vòng đời: chuẩn bị -> mở phiên -> check-in -> thẩm định -> chốt -> lưu trữ/báo cáo.

### Tác nhân

- `participant`
- `organizer`
- `admin`
- `Integration Client`

### Use Case cốt lõi

- UC-01 Chứng thực thiết bị
- UC-02 Tạo phiên
- UC-03 Điểm danh GPS/BLE
- UC-04 Thẩm định REVIEW
- UC-05 Chốt phiên
- UC-06 OTP Email
- UC-07 BLE theo tầng
- UC-08 Roster Import

```mermaid
flowchart LR
    P["participant"] --> U1["UC-01 / UC-03"]
    O["organizer"] --> U2["UC-02 / UC-04 / UC-05"]
    A["admin"] --> U3["UC-08 / UC-04"]
    I["Integration"] --> U4["Đồng bộ / Webhook"]
```

---

## Slide 11 — Kiến trúc 4 khối

### Nội dung cần nói

- Bốn khối thể hiện ranh giới công nghệ: client, API, worker/scheduler và dữ liệu/observability.
- Mobile, Dashboard và Integration Client không truy cập trực tiếp Redis hoặc PostgreSQL.
- API chịu trách nhiệm xác thực, phân quyền, policy và nhận request; Worker chịu ghi lô, flush và webhook.
- PostgreSQL là nguồn dữ liệu bền vững; Redis giữ trạng thái nóng, queue, cache và lease.
- Prometheus/Grafana quan sát request, queue, worker và tài nguyên để phân biệt lỗi HTTP với lỗi drain/flush.
- **Khối 1:** Mobile, Web, hệ thống ngoài
- **Khối 2:** API, Guard, Validation Engine
- **Khối 3:** Worker, Scheduler, Webhook
- **Khối 4:** Redis, PostgreSQL, Observability

```mermaid
flowchart TB
    C["1. Client"] --> API["2. Backend API"]
    API --> R["Redis hot-path"]
    R --> W["3. Worker / Scheduler"]
    W --> PG["4. PostgreSQL"]
    API --> MON["Prometheus / Grafana"]
    W --> MON
```

---

## Slide 12 — Luồng nóng Redis Lua

### Nội dung cần nói

- Pre-warm giảm truy vấn PostgreSQL vào đúng thời điểm đầu giờ.
- Lua gom các thao tác vào một bước nguyên tử, hạn chế race condition giữa các API replica.
- Redis cập nhật buffer và attempt queue trước; API trả verdict đồng bộ cho mobile.
- Backpressure không làm queue tiếp tục tăng vô hạn mà chủ động từ chối request với `Retry-After: 5`.
- Mục tiêu của cơ chế là bảo vệ chuỗi xử lý, không đồng nghĩa worker luôn drain kịp mọi mức tải.
- Pre-warm trước giờ mở **5 phút**
- Roster batch **500**
- Lua gom kiểm tra chốt phiên, device claim, buffer và queue
- Cập nhật đệm trong **1 giao dịch nguyên tử**
- Backlog cache **500 ms**
- Vượt `2000` → `HTTP 503` + `Retry-After: 5`

```mermaid
sequenceDiagram
    participant M as Mobile
    participant G as BackpressureGuard
    participant R as Redis Lua
    participant W as Worker
    M->>G: check-in
    G->>R: đọc backlog
    alt backlog > 2000
        G-->>M: HTTP 503
    else hợp lệ
        G->>R: Lua nguyên tử
        R-->>M: VALID / REVIEW / REJECTED
        R->>W: enqueue attempt
    end
```

---

## Slide 13 — Pool, Sharding và Sentinel

### Nội dung cần nói

- DB pool được giới hạn riêng cho API và Worker để không để cả hai loại process cùng vượt budget kết nối PostgreSQL.
- Mỗi session được phân sang shard bằng modulo `sessionId`; Worker lock theo shard ngăn hai process xử lý trùng partition.
- Một Worker hai shard là cấu hình golden đã chọn; thêm worker chưa nhất thiết cải thiện và có thể làm DB CPU tăng.
- Redis Sentinel cung cấp discovery/failover master, nhưng không thay đổi tính xếp hàng và cũng không cung cấp phân tải như Redis Cluster.
- Perf runtime hiện dùng Redis Standalone; mã hỗ trợ Sentinel và cấu hình Compose là mô phỏng lab, chưa diễn tập failover production.
- Không dùng Redis Cluster vì các Lua đa khóa hiện tại có nguy cơ `CROSSSLOT`; chuyển đổi cần thiết kế key/script và quy trình flush riêng.
- Pool: `DB_POOL_API_MAX=2`, `DB_POOL_WORKER_MAX=3`
- `Shard ID = sessionId mod WORKER_SHARDS`
- Worker lease TTL `15 giây`
- Redis Standalone/Sentinel
- Sentinel mẫu: `1 Master – 2 Replica – 3 Sentinel`
- Chưa chuyển sang Redis Cluster do Lua đa khóa có rủi ro `CROSSSLOT`
- **Nghiệm thu HA còn thiếu:** diễn tập master failover, network partition, reconnect, recovery queue/buffer và xác định RPO/RTO.
- Cấu hình Sentinel là mô hình lab; chưa hoàn thiện chứng minh secret/TLS/firewall và khả năng sẵn sàng trong production.

```mermaid
flowchart LR
    API["3 API"] --> M["Redis Master"]
    M --> S0["Shard 0"]
    M --> S1["Shard 1"]
    S0 --> W["Worker"]
    S1 --> W
    M --> R1["Replica 1"]
    M --> R2["Replica 2"]
    SEN["3 Sentinel"] -. failover .-> M
```

---

## Slide 14 — Bộ máy chấm điểm rủi ro

### Nội dung cần nói

- Trường hợp hard reject được loại trước, không để điểm tổng cứu một request vi phạm mock location hoặc out-of-range.
- `withinAllowedRadius` chiếm 40 điểm, `nonMockLocation` 25 điểm và `deviceIntegrity` 35 điểm trong policy hiện tại.
- Điểm chỉ là một phần của quyết định: ranh giới UNCERTAIN, attestation thiếu, Neo kép và BLE/QR có thể đổi trạng thái theo rule riêng.
- Mock location luôn hard reject; điểm số không biến mock thành hợp lệ.
- Cần phân biệt luật policy đã kết nối runtime với các field trong file mẫu còn chưa tác động runtime.
- Công thức chính: $S=40s_{loc}+25(1-s_{mock})+35s_{dev}$ trên thang `0–100`.
- Điều kiện chốt: $S\ge80$ thành `VALID`, `60\le S<80` thành `REVIEW`, $S<60$ thành `REJECTED`.
- Policy nạp JSONC, **fail-fast** khi cấu hình sai.
- Trọng số runtime: **withinAllowedRadius 40**, **nonMockLocation 25**, **deviceIntegrity 35**.
- Thang điểm `0–100`:

  - $\ge80$: `VALID`
  - `60–79`: `REVIEW`
  - `<60`: `REJECTED`
- Hard reject: `MOCK_LOCATION`, `OUT_OF_RANGE`, `DUPLICATE_DEVICE`

```mermaid
flowchart TD
    I["GPS + Mock + Device"] --> H{"Hard reject?"}
    H -->|Có| R["REJECTED"]
    H -->|Không| S["Tính score"]
    S -->|>=80| V["VALID"]
    S -->|60-79| RW["REVIEW"]
    S -->|<60| RJ["REJECTED"]
```

---

## Slide 15 — Kiến trúc dữ liệu tổng thể

### Nội dung cần nói

- CSDL được chuẩn hóa quanh định danh, học vụ, địa điểm, phiên, attempt/record, thiết bị và audit.
- PostgreSQL giữ source of truth; Redis không thay thế ràng buộc unique, foreign key và transaction.
- JSONB được dùng cho evidence trong metadata attempt như BLE/RSSI và attestation, thay vì tạo bảng riêng cho từng loại bằng chứng.
- 8 miền giúp presentation diễn giải logic: từ Campus/Building/Room đến section/session và lịch sử check-in.
- Khi flush, buffer Redis được đối chiếu với bảng attendance và các bảng attempt/history/audit/integrity.
- PostgreSQL là nguồn dữ liệu bền vững.
- Redis là buffer, queue, cache và lease.
- 8 miền dữ liệu:

  - Định danh/tổ chức
  - Địa điểm
  - Học vụ
  - Phiên điểm danh
  - Thiết bị
  - Thông báo
  - Tích hợp
  - Kiểm toán
- Chi tiết bảng theo miền: Định danh/tổ chức `6` bảng; Địa điểm `3`; Học vụ `5`; Phiên điểm danh `6`; Thiết bị `2`; Thông báo `3`; Tích hợp `2`; Kiểm toán `1`.
- Tổng cộng 27 Prisma models cộng bảng QR `session_qr_challenges` tạo bằng migration = **28 bảng/ngắn trong sơ đồ ERD**.

```mermaid
flowchart LR
    ID["Định danh"] --> AC["Học vụ"]
    LOC["Địa điểm"] --> SS["Phiên điểm danh"]
    AC --> SS
    SS --> DV["Thiết bị"]
    SS --> NT["Thông báo"]
    SS --> IT["Tích hợp"]
    SS --> AU["Kiểm toán"]
```

---

## Slide 16 — ERD cốt lõi điểm danh

### Nội dung cần nói

- Room cung cấp floor/tọa độ ngữ cảnh cho session; session là aggregate nghiệp vụ cho record, attempt và event.
- AttendanceRecord lưu kết quả bền vững theo `(sessionId, userId)`; AttendanceAttempt lưu từng lần thử và lý do.
- RegisteredDevice liên kết thiết bị với người dùng; DeviceIntegrityCheck lưu kết quả attestation theo ngữ cảnh.
- AttendanceHistoryEvent truy vết thay đổi và quyết định review/override.
- Unique key session-user và queue/source key là lớp bảo vệ lặp/record trùng ở DB, không phụ thuộc Redis.
- `rooms → attendance_sessions`
- `attendance_sessions → attendance_records / attendance_attempts`
- `users → registered_devices → device_integrity_checks`
- `attendance_history_events` truy vết thay đổi
- `@@unique([sessionId, userId])`
- Queue ID/source key hỗ trợ idempotency
- Khóa chính và khóa ngoại cốt lõi:

  - `rooms.buildingId -> buildings.id`
  - `attendance_sessions.roomId -> rooms.id`, `userId/creatorId -> users.id`
  - `attendance_records(sessionId,userId)` là composite UNIQUE
  - `attendance_attempts.queueId` UNIQUE; `sessionId/userId/reviewedById` là FK
  - `registered_devices(userId,deviceId)` UNIQUE; `device_integrity_checks` liên kết user/device/session

```mermaid
erDiagram
    ROOM ||--o{ ATTENDANCE_SESSION : uses
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_RECORD : has
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_ATTEMPT : receives
    USER ||--o{ ATTENDANCE_RECORD : attends
    USER ||--o{ REGISTERED_DEVICE : owns
    REGISTERED_DEVICE ||--o{ DEVICE_INTEGRITY_CHECK : verifies
```

---

## Slide 17 — Redis và chốt phiên 2 pha

### Nội dung cần nói

- Pha 1 đánh dấu session đang flush để check-in mới không ghi vào buffer snapshot cũ.
- Worker tạo transaction PostgreSQL ghi attendance record theo batch 100 và webhook outbox nếu phiên tích hợp.
- Pha 2 chỉ hoàn thành và dọn Redis sau commit DB thành công.
- Nếu commit thất bại, Redis snapshot phải được giữ để reconciler retry thay vì xóa dữ liệu trước.
- Reconciler quét session quá review window và lease Redis để session không bị bỏ sót khi tiến trình worker bị restart.
- Không gian key Redis gồm:

  - session context
  - attendance buffer Hash
  - device claim
  - `attempts:queue` Sorted Set
  - worker-lock
  - attestation nonce
  - rate-limit
  - OTP/cooldown
- Device claim mặc định giữ đến effectiveCloseAt cộng retention; cấu hình policy hiện là `60 phút` và nonce TTL `120 giây`.
- Pha 1: `BEGIN_SESSION_FLUSH_SCRIPT` khóa snapshot
- Ghi batch attendance `100`
- Tạo webhook outbox trong transaction
- Pha 2: xóa Redis **chỉ sau PostgreSQL commit**
- Reconciler quét mỗi `60 giây`
- Manual override không bị Worker ghi đè

```mermaid
sequenceDiagram
    participant S as Scheduler
    participant R as Redis
    participant P as PostgreSQL
    S->>R: begin flush
    R-->>S: snapshot buffer
    S->>P: transaction upsert
    P-->>S: commit
    S->>R: complete flush
    R-->>S: clear committed buffer
```

---

## Slide 18 — Mobile và Shared package

### Nội dung cần nói

- Mobile chịu trách nhiệm thu thập dữ liệu và điều phối luồng người dùng, không tự quyết định kết quả attendance cuối.
- Shared package đặt DTO và response contract ở cùng nguồn để Web/Mobile/Backend sử dụng một kiểu dữ liệu.
- GPS accuracy, mock, timestamp, BLE evidence và integrity được gửi kèm request để Backend xác minh lại.
- ETag/304 giúp Dashboard/Mobile giảm payload khi dữ liệu không đổi; 503 có retry có kiểm soát thay vì retry vô hạn.
- Chức năng BLE native chỉ tồn tại trong development/release build có module; Expo Go không tự chứa module.
- Bản đồ hiện dùng OpenStreetMap qua Leaflet; đây là lớp hiển thị vị trí, không thay cho Haversine/Backend verification.
- `@gps-attendance/shared` đồng bộ DTO và error codes.
- Fetch client hỗ trợ Bearer, ETag/304, refresh 401.
- Mobile lưu `deviceId` bằng SecureStore.
- Thu GPS accuracy cao, quét BLE/QR.
- Expo Go không chứa module BLE native tùy chỉnh.
- Expo Go chỉ còn GPS/QR theo cấu hình hiện tại.

---

## Slide 19 — Cổng quản trị Web

### Nội dung cần nói

- Admin quản lý hierarchy địa điểm để session không dùng tọa độ/radius do organizer nhập tùy ý.
- Building phải có room/floor đúng kiểu để BLE có ngữ cảnh tầng; logic Backend vẫn kiểm tra và không tin UI.
- Roster import chuẩn hóa MSSV, email và tạo account/profile trong transaction; lỗi được tách theo file/request.
- Dashboard theo dõi live, duyệt REVIEW, sửa attendance có lý do và xem Audit Timeline.
- Smart polling/ETag giảm tải đọc; hiện chưa thay bằng WebSocket/SSE production hoàn chỉnh.
- Location Registry: Campus → Building → Room.
- Room gắn `floor`; cảnh báo khi chưa verified.
- Roster import `.xlsx/.xls/.csv`.
- Giới hạn 5 MB; 300 sinh viên/lớp.
- Tự tạo `User + Account`.
- Live attendance dùng ETag/304.
- Duyệt REVIEW, Audit Timeline, xuất `.xlsx`.

---

## Slide 20 — Giám sát và DevOps

### Nội dung cần nói

- Metrics được ghi từ API, Worker và health endpoint; Prometheus scrape từng replica để không chỉ quan sát một instance.
- Grafana tách panel queue, HTTP handler, event loop, outcome và batch flush để xác định nút thắt.
- CI chạy unit, E2E, Dashboard/Mobile build và Docker image, nhưng không chứng minh network, attestation hay failover thực tế.
- Backup PostgreSQL dùng custom archive; restore kiểm tra database đích, archive và confirmation để tránh restore nhầm.
- Workflow backup verification restore vào database tạm, không thay cho restore staging/production có phê duyệt.
- Prometheus + Grafana theo dõi backlog, flush và HTTP latency.
- `/health/metrics` expose metrics.
- GitHub Actions test, typecheck, build Docker.
- Backup custom archive bằng `pg_dump`.
- `db-backup-verify.yml` restore vào database tạm.
- Luồng giám sát gồm API/Worker -> Prometheus -> Grafana/Alert.
- CI/CD gồm `.github/workflows/ci.yml`; alert rules nằm ở `alert-rules.yml`; backup/restore dùng `scripts/backup-postgres.sh` và `scripts/restore-postgres.sh`.
- **Vận hành production còn thiếu:** cấu hình HTTPS ingress/thực tế, firewall, secret manager, rotation log, alert on-call và quy trình duyệt release.
- Luồng quên mật khẩu cần smoke test SMTP staging bằng email thật; chưa chứng minh delivery, cooldown, OTP hết hạn và revoke refresh session trên môi trường thực.

```mermaid
flowchart LR
    GIT["Git"] --> CI["GitHub Actions"]
    CI --> BUILD["Test / Build"]
    API["API / Worker"] --> P["Prometheus"]
    P --> G["Grafana"]
    G --> AL["Alert"]
    DB["PostgreSQL"] --> BK["Backup / Verify"]
```

---

## Slide 21 — Kiểm thử tự động và nghiệp vụ

### Nội dung cần nói

- Unit test kiểm tra các luật domain; E2E kiểm tra API cùng database test; Dashboard test kiểm tra giao diện và thao tác.
- Mobile được xác nhận bằng TypeScript typecheck; chưa thay cho việc chạy native trên thiết bị thật.
- Backend E2E và các con số khác là snapshot đã ghi nhận, không được tuyên bố rằng revision mới nhất tự động đạt nếu chưa chạy lại CI.
- Nghiệm thu BLE, attestation, SMTP và Sentinel vẫn cần tài liệu thiết bị/staging và kết quả thực hiện.
- Backend: **267 test passed**, 3 skipped.
- Backend E2E: **20/20** ở lần xác nhận trước.
- Dashboard: **128/128**.
- Mobile typecheck: thành công.
- Docker build: thành công.
- Chưa nghiệm thu: BLE thiết bị thật, attestation thật, SMTP staging, Sentinel failover.
- Nghiệm thu thêm cần ghi nhận: 1.200 VU burst, 16 kịch bản nghiệp vụ thủ công `TC-01` đến `TC-16`, password reset OTP và test native BLE trên build release.
- Các kết quả unit/E2E là bằng chứng của revision đã chạy; cần chạy lại CI trên revision release trước khi ký nghiệm thu.

```mermaid
xychart-beta
    title "Pass / Total"
    x-axis ["Backend", "E2E", "Dashboard"]
    y-axis "Test" 0 --> 300
    bar [267, 20, 128]
```

---

## Slide 22 — K6 và soak 30 phút

### Nội dung cần nói

- Các mốc 150–250 req/s là benchmark lịch sử local, có cấu hình và thời lượng khác nhau.
- Laptop soak 100 req/s là lần đo continuous 30 phút: phần request đạt P95/P99 rất thấp.
- Gate chính thức vẫn FAIL vì worker chưa hoàn tất flush trong timeout 180 giây.
- Recheck sau khi worker drain thấy dữ liệu đầy đủ và không trùng, nhưng không làm thay kết luận gate ban đầu.
- Vì vậy, báo cáo không được khẳng định PASS toàn hệ thống hay đạt SLA production.
- Cần chạy lại toàn chuỗi với timeout phù hợp, lưu commit SHA/image digest và kiểm tra 0 lỗi, 0 duplicate, backlog=0, tooManyClients=0.
- Benchmark Linux-native cần load generator độc lập và máy đích riêng để loại bỏ tranh chấp Docker Desktop/WSL2.

### Tải cố định lịch sử

- `150 req/s`: P95 **11,28 ms**, lỗi 0%
- `175 req/s`: P95 **24,85 ms**, lỗi 0%
- `200 req/s × 60 giây`: `12.001` request, P95 **177,46 ms**, lỗi 0%
- `250 req/s`: P95 `1,67 giây`, lỗi **15,75%**

### Laptop soak

- `100 req/s × 1800 giây`
- P95/P99: `10,592/25,753 ms`
- 0 503/502/transport/dropped/duplicate
- Peak tài nguyên: API CPU tổng `277,86%`; Redis `363,2/384 MiB`
- Gate chính thức: **FAIL** do timeout flush
- Recheck muộn: 180.100 records, 0 duplicate
- Recheck không thay gate FAIL
- Đây là số đo Docker Desktop; Linux-native với load generator riêng chưa được nghiệm thu

```mermaid
xychart-beta
    title "HTTP P95 theo tải"
    x-axis ["150", "175", "200", "250"]
    y-axis "ms" 0 --> 1800
    bar [11.28, 24.85, 177.46, 1670]
```

---

## Slide 23 — Burst, mạng mô phỏng và phục hồi

### Nội dung cần nói

- Burst 1.200 VU mô phỏng nhiều sinh viên bấm điểm danh gần như đồng thời trên cùng fixture.
- 1.200 request và 240 poll request được chấp nhận trong lượt cục bộ; kết quả này không đại diện cho 1.200 sinh viên production thật.
- P95 handler 230 ms khác P95 end-to-end 4,01 giây vì k6 nhìn toàn thời gian qua proxy/network/client.
- Mô phỏng RTT 100 ms tạo độ trễ bổ sung, trong khi latency core cần được đọc theo server_request_ms và handler metrics.
- Redis restart chứng minh phục hồi buffer trong fixture; chưa chứng minh mất điện host, Sentinel failover hoặc zero-loss.
- Mixed outcome fixture ghi nhận `1.300 check-in + 50 duyệt REVIEW`, 0 lỗi HTTP; mong đợi `800 present / 200 absent / 0 duplicate`.
- Burst `1.200 VU – 20 session – 20 poller`
- Check-in: `1.200/1.200`
- Polling: `240/240`
- HTTP lỗi: `0%`
- Handler P95: `230 ms`
- End-to-end P95: `4,01 giây`
- Mạng RTT ~100 ms: P95 `117,66 ms`
- Redis restart fixture: `1.000/1.000` attendance buffer phục hồi
- Không phải bảo chứng HA production

```mermaid
xychart-beta
    title "175 req/s – 60 giây"
    x-axis ["Không shaping", "RTT ~100 ms"]
    y-axis "P95 ms" 0 --> 180
    bar [24.85, 117.66]
```

---

## Slide 24 — Tổng kết và hướng phát triển

### Nội dung cần nói

- Nhóm đã hoàn thiện phần lớn mã nguồn: mobile, dashboard, backend, worker, Redis, PostgreSQL và monitoring.
- Trọng tâm đồ án là mô hình tiếp nhận burst có kiểm soát: không ghi toàn bộ DB đồng bộ, nhưng giữ khả năng đối soát và retry.
- Hiện trạng pilot: cấu hình vàng đã tối ưu cho laptop, nhưng chưa mở cổng production.
- Điều kiện tiếp theo là benchmark Linux-native, thiết bị thật, SMTP staging và Redis failover.
- Công việc không kết thúc ở việc tăng tốc API: cần chứng minh cả queue drain, flush và phục hồi dữ liệu.

### Đã hoàn thiện

- Monorepo Mobile, Dashboard, Backend, Worker
- GPS/BLE/QR/Attestation policy
- Redis hot-path, batch flush, monitoring

### Pilot

- Cấu hình: `3 API / 1 Worker`
- Pool `2/3`, shards `2`, backpressure `2000`
- Khuyến nghị laptop: `80–100 req/s`

### Hạn chế

- Chưa có benchmark Linux-native độc lập
- Chưa nghiệm thu thiết bị thật
- Chưa nghiệm thu Sentinel failover
- Soak 30 phút: gate chính thức **FAIL**
- Chưa có SMTP staging bằng email/account thật
- Chưa nghiệm thu BLE phân tầng trên Android/iOS thật
- Chưa có bằng chứng production-ready về TLS/secret/firewall/RPO/RTO

### Hướng phát triển

- Multi-Beacon / Wi-Fi BSSID
- WebSocket/SSE
- Cảnh báo sớm chuyên cần
- Hoàn thiện staging và benchmark hệ thống riêng
- Hoàn thiện native build BLE, attestation staging và chạy lại soak gate đến PASS
- Diễn tập Redis Sentinel, backup/restore và runbook vận hành production

---

## Xác nhận mức hoàn thiện nội dung

| Phạm vi                                          | Kết quả               |
| ------------------------------------------------- | ----------------------- |
| Số slide                                         | **24/24 – 100%** |
| Mở đầu và đặt vấn đề                     | **100%**          |
| Cơ sở lý thuyết bảo mật                     | **100%**          |
| Kiến trúc chịu tải                            | **100%**          |
| Phân tích use case và RBAC                     | **100%**          |
| Cơ sở dữ liệu và Redis                       | **100%**          |
| Mobile và Dashboard                              | **100%**          |
| Giám sát, CI/CD và kiểm thử                  | **100%**          |
| Kết quả k6, giới hạn và hướng phát triển | **100%**          |

Kết luận thuyết trình:

> Bộ nội dung đã bao phủ **100% khung trình bày 24 slide** đã thống nhất. Nội dung phân biệt rõ phần đã triển khai, phần đã kiểm thử và phần còn cần nghiệm thu production.
