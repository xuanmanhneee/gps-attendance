# Architecture — GPS Smart Attendance DLU

> Đây là nguồn tổng hợp kiến trúc và roadmap của dự án, gồm luồng mobile,
> backend, CDC/Kafka, bảo mật và mức sẵn sàng vận hành. Các trạng thái “đã
> kiểm chứng” trong tài liệu đều giới hạn theo môi trường và phạm vi đo được;
> cấu hình mẫu không đồng nghĩa đã triển khai Production. Đây là tài liệu kiến
> trúc, **không phải** quy ước code — các quy ước nằm ở `docs/conventions/`.

## 1. Tổng quan

Hệ thống điểm danh tự động bằng định vị GPS thời gian thực, có cơ chế chống
gian lận (giả mạo vị trí, trùng thiết bị) và thiết kế chịu tải khi nhiều sinh
viên điểm danh cùng lúc.

Là **pnpm workspace monorepo** — dùng chung 1 `pnpm-lock.yaml` ở root.

| Thành phần | Package                  | Công nghệ                              | Vai trò                                    |
| ---------- | ------------------------ | -------------------------------------- | ------------------------------------------ |
| Backend    | `server/attendance`      | NestJS + Prisma 7 (PostgreSQL) + Redis | API, prefix `/v0`                          |
| Admin      | `client/admin-dashboard` | React + Vite + TS                      | Giảng viên/quản trị tạo phiên, xem kết quả |
| Mobile     | `client/mobile-client`   | Expo SDK 54 (React Native 0.81)        | Sinh viên điểm danh                        |
| Shared     | `packages/shared`        | TypeScript thuần                       | Type/DTO + HTTP client dùng chung          |

Luồng nghiệp vụ: giảng viên tạo **phiên điểm danh** (thời gian, toạ độ tâm,
bán kính) → sinh viên mở app trong khung thời gian, app lấy GPS → server kiểm
tra (khoảng cách, dấu hiệu mock, trùng thiết bị) → ghi nhận kết quả và hiển
thị ở admin dashboard.

## 2. Kiến trúc `packages/shared`

Nguồn type + HTTP client dùng chung cho cả server, admin, mobile. Mobile và
admin đọc trực tiếp file `.ts` nguồn (bundler); server đọc bản build `dist/`.

- `src/types/` — `Location`, `Device`, `DeviceIntegrity`, `CheckInRequest`,
  `CheckInResponse`, `MyAttendanceSessionResponse`, `UserProfileResponse`,
  `LoginResponse`, `Role`, `SessionStatus`, `AttendanceStatus`...
- `src/api/` — `createHttpClient()` tạo `FetchHttpClient`:
  - `baseUrl` + `getToken()` (inject `Authorization: Bearer`).
  - Timeout 30s, parse response theo `ApiResponse<T>` (discriminated union).
  - Lỗi nghiệp vụ ném `ApiError { code, message, status }`; 401 gọi
    `onUnauthorized`.
- `src/api/response/codes/` — error code namespaced theo domain
  (`AuthErrorCode`, `AttendanceSessionErrorCode`, `CommonErrorCode`...).

Quy ước response/error code: xem `docs/conventions/api-response.md`.

## 3. Kiến trúc `client/mobile-client`

### 3.1 Cấu trúc `src/`

```
src/
├── app/                        # Expo Router (file-based routing)
│   ├── _layout.tsx             # Root: AuthProvider + Stack (headerShown=false)
│   ├── index.tsx               # Splash: chờ auth -> redirect /home | /login
│   ├── login.tsx               # Màn đăng nhập
│   ├── dev.tsx                 # Trang ẩn: công cụ dev (bật ở Profile)
│   └── (tabs)/
│       ├── _layout.tsx         # Tab bar: home, profile
│       ├── home.tsx            # Danh sách phiên + nút điểm danh
│       └── profile.tsx         # Tài khoản, công tắc "Chế độ dev", đăng xuất
├── api/                        # HTTP layer (gọi qua shared createHttpClient)
│   ├── http.ts                 # httpClient (base URL từ EXPO_PUBLIC_API_URL)
│   ├── auth.api.ts             # login / logout / refreshToken
│   ├── user.api.ts             # getProfile
│   ├── attendance-sessions.api.ts  # getSessions
│   ├── attendance-check-in.api.ts  # checkIn
│   └── index.ts                # barrel
├── context/
│   └── auth-context.tsx        # AuthProvider + useAuth (user, token, login, logout)
├── services/                   # Logic thiết bị/vị trí (không phụ thuộc React)
│   ├── attendance.ts           # collectCheckInContext / buildCheckInPayload / checkIn
│   ├── dev-mode.ts             # cờ "Chế độ dev" + ép mock location
│   ├── device-id.ts            # deviceId ổn định (AndroidId / iOS vendorId / UUID)
│   ├── device-info.ts          # buildDeviceInfo -> Device
│   ├── integrity.ts            # getIntegrity -> stub (Play Integrity/App Attest sau)
│   ├── location.ts             # getCurrentLocation -> Location (expo-location)
│   ├── storage.ts              # SecureStore (web -> localStorage)
│   └── token.ts                # lưu/khôi phục/xoá JWT
├── hooks/
│   ├── use-check-in-context.ts # state location/device/integrity + refresh/reset
│   └── use-now.ts              # "now" tự cập nhật tại mốc openAt/closeAt + foreground
├── components/
│   ├── ui/                     # button, input
│   ├── campus-footer.tsx       # Footer trang trí ở màn login
│   └── debug-device-card.tsx   # Hiển thị GPS/device/integrity (dùng ở trang Dev)
└── global.css
theme/                          # Design token DUY NHẤT (root): colors, spacing, typography, radius
```

Ánh xạ alias: `@/*` → `./src/*`, `@/assets/*` → `./assets/*`.

### 3.2 Data flow

```
Screen (app/**)
  → Components (ui/, feature)
  → Context (useAuth) / Hooks (use-check-in-context)
  → services/* (location, device, integrity)
  → api/*  (httpClient)
  → @gps-attendance/shared (type + FetchHttpClient)
  → Backend (/v0/...)
```

- **Auth**: `AuthProvider` khôi phục token từ secure storage lúc khởi động,
  gọi `GET /v0/users/me` để lấy profile; `isSignedIn = !!user`.
- **Check-in**: `services/attendance.ts` gom song song location + device +
  integrity (`Promise.all`) → build `CheckInRequest` → `POST /v0/attendance/check-in`.

### 3.3 API contract mobile đang dùng

| #   | Method | Path                             | Guard                             | Response type (shared)          |
| --- | ------ | -------------------------------- | --------------------------------- | ------------------------------- |
| 1   | POST   | `/v0/user/auth/login`            | LocalAuthGuard; chỉ `participant` | `LoginResponse`                 |
| 2   | POST   | `/v0/user/auth/refresh`          | Public, kiểm tra refresh token    | `LoginResponse`                 |
| 3   | GET    | `/v0/users/me`                   | JWT                               | `UserProfileResponse`           |
| 4   | GET    | `/v0/attendance-sessions/me`     | JWT                               | `MyAttendanceSessionResponse[]` |
| 5   | POST   | `/v0/attendance/check-in`        | JWT                               | `CheckInResponse`               |
| 6   | POST   | `/v0/attendance/review-requests` | JWT, `participant`                | Không có data                   |

Admin Dashboard dùng refresh cookie `HttpOnly` + CSRF double-submit; access
token chỉ giữ trong RAM. API/Dashboard cần cùng site để cookie `SameSite=Lax`
hoạt động. Luồng Mobile `/v0/user/auth/*` giữ nguyên hợp đồng Bearer token.

`CheckInResponse` là discriminated union: `{ status: 'VALID' }` hoặc
`{ status: 'REVIEW' | 'REJECTED', reasons: [...] }`. Khi nhận `REVIEW`, mobile
có thể gọi endpoint gửi yêu cầu xác nhận; client không gửi reasons.

Danh sách đầy đủ endpoint, payload, quyền và error code nằm tại
[`docs/api.md`](api.md). `userId` trong JWT là `User.id`, không phải
`Account.id`.

## 4. Trạng thái hiện tại của luồng điểm danh

Đã có:

- Login → lưu token → lấy profile → vào tab Home.
- `GET /v0/attendance-sessions/me` → render danh sách phiên + trạng thái
  (`getStudentSessionStatus`: pending/absent/present/late/excused/closed/cancelled
  — nhánh `cancelled` xét TRƯỚC để không bị tính đè thành `absent`).
- Nút điểm danh chỉ enable khi `status === 'absent'`; nhãn nút đổi theo trạng thái
  (`getCheckInButtonLabel`) nên phiên `closed`/`cancelled`/`pending` không còn hiện
  "Điểm danh ngay"; gọi `checkIn(sessionId)` (`services/attendance`) →
  GPS/device/integrity thật.
- Kết quả: `VALID` → set `present` + alert thành công; `REVIEW`/`REJECTED` →
  alert `getCheckInFailureMessage(reasons)`; `LocationPermissionError` → alert
  xin quyền vị trí.
- Trạng thái phiên tự cập nhật đúng lúc qua `openAt`/`closeAt` và khi app trở lại
  foreground: `useNow(boundaries)` → gọi lại `GET /me` ở chế độ nền (không alert)
  để trạng thái + nút khớp server. **Không** tự tính giờ ở client — server là
  nguồn chân lý, tránh lệch giờ máy và lặp lại logic đã gây bug `cancelled`.

Chưa xong:

- `integrity.ts` vẫn là stub (trả `null`) — xem mục 5.

## 5. Gap / nợ kỹ thuật (cần xử lý để khép kín luồng)

| #   | Mức | Mô tả                                                              | Vị trí                      |
| --- | --- | ------------------------------------------------------------------ | --------------------------- |
| 1   | 🟡  | `integrity.ts` trả `null` (chưa có Play Integrity/App Attest thật) | `src/services/integrity.ts` |
| 2   | 🟡  | Chưa auto refresh token khi 401                                    | `src/api/http.ts`           |
| 3   | 🟢  | Chưa có tab Lịch sử điểm danh                                      | `src/app/(tabs)/`           |

Đã xử lý ở B1–B3: payload điểm danh thật; xoá `attendance-modal.tsx` /
`gps-status-card.tsx` / `attendance-session-card.tsx` (dead + stale); xoá starter
code (`explore.tsx`, `themed-*`, `app-tabs*`, `web-badge`, `animated-icon*`,
`hint-row`, `collapsible`, `icon-symbol`, `external-link`, `AppButton`,
`AppTextInput`, `ui/card`) và các barrel stale; gộp về **một** hệ theme `theme/`
(đã xoá `constants/theme.ts`, `hooks/use-theme.ts`, `hooks/use-color-scheme*`);
cập nhật `STRUCTURE.md`.

## 6. Kế hoạch (B1–B3 đã hoàn thành ✅)

Mục tiêu: khép kín **1 luồng duy nhất** = login → xem phiên → bấm điểm danh
bằng dữ liệu thật → nhận kết quả → cập nhật trạng thái. Không mở rộng xa.

### B1 — Wire dữ liệu thật vào điểm danh ✅

- `home.tsx` gọi `checkIn(sessionId)` từ `services/attendance` (GPS + device +
  integrity gom trong service), không còn payload stub.
- Bắt `LocationPermissionError` (alert xin quyền vị trí) và lỗi API chung.
- `VALID` → set `present` + alert thành công; `REVIEW`/`REJECTED` → alert
  `getCheckInFailureMessage(reasons)`.

### B2 — Chuẩn hoá type & kết quả ✅

- Xoá `attendance-modal.tsx`, `gps-status-card.tsx`, `attendance-session-card.tsx`
  (dead/stale — home render inline và dùng `showAlert`).
- Xoá barrel stale `components/index.ts`, `ui/index.ts`, `context/index.ts`.

### B3 — Dọn dẹp tối thiểu + cập nhật tài liệu ✅

- Xoá starter code không dùng (`explore.tsx`, `themed-*`, `app-tabs*`,
  `web-badge`, `animated-icon*`, `hint-row`, `collapsible`, `icon-symbol`,
  `external-link`, `AppButton`, `AppTextInput`, `ui/card`).
- Gộp **1** hệ theme: giữ `theme/` (bổ sung `radius.ts`, `fontSizes`/`fontWeights`),
  xoá `constants/theme.ts` + `hooks/use-theme.ts` + `hooks/use-color-scheme*`;
  migrate `login.tsx`, `(tabs)/profile.tsx`, `components/ui/{button,input}.tsx`
  sang `theme/`.
- Viết lại `STRUCTURE.md` cho khớp thực tế.

### Ngoài scope (giai đoạn 2)

- Play Integrity (Android) / App Attest (iOS) thật trong `integrity.ts`.
- Tab Lịch sử điểm danh.
- GPS "follow" liên tục / cập nhật khoảng cách realtime.
- Auto refresh token khi 401.

## 7. Cách chạy & kiểm thử

```bash
pnpm install
pnpm build:shared
pnpm dev:server     # http://localhost:3000 (cần docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis)
pnpm dev:mobile     # quét QR bằng Expo Go (dùng thiết bị thật cho GPS)
```

- Cấu hình `EXPO_PUBLIC_API_URL` trong `client/mobile-client/.env`
  (mẫu: `.env.example`).
- GPS/anti-spoofing cần thiết bị thật để kiểm thử chính xác.
- Lint mobile: `pnpm --filter @gps-attendance/mobile-client lint`.

## 8. Durable Check-in, Idempotency & Polling Outbox

Phần này mô tả cơ chế durable check-in/polling outbox hiện có. Khi
`CDC_OUTBOX_ENABLED=true`, luồng evidence được chuyển sang CDC + Kafka như mô
tả tại mục 9; không được hiểu `attendance_checkin_outbox` và `outbox_events`
là cùng một bảng hoặc cùng một consumer.

### Luồng ghi bền vững

`POST /v0/attendance/check-in` hỗ trợ header tùy chọn `Idempotency-Key`
(1–128 ký tự ASCII hợp lệ):

1. Tính SHA-256 trên payload chuẩn hóa (`stableJsonStringify`). Cùng
   `(sessionId, userId, idempotencyKey)` và cùng hash sẽ phát lại kết quả đã
   lưu; khác hash trả `409 ATTENDANCE_CHECK_IN_IDEMPOTENCY_KEY_REUSED`; đang xử
   lý quá thời gian chờ (`5s`) trả `409 ATTENDANCE_CHECK_IN_IDEMPOTENCY_IN_PROGRESS`.
2. `createAttempt` ghi trước bản ghi `attendance_attempts` (`result = null`) vào
   PostgreSQL rồi mới đánh dấu bộ đếm/hàng đợi Redis.
3. `completeAttempt` thực hiện trong **một PostgreSQL transaction**: cập nhật
   `attendance_records` (với check-in hợp lệ, ràng buộc partial unique
   `(session_id, device_id)` khi `status = 'present'`), cập nhật kết quả
   `attendance_attempts`, và chèn event vào `attendance_checkin_outbox`. Chỉ sau
   khi transaction commit mới trả HTTP `200`.
4. Sau commit, lỗi cập nhật Redis buffer/queue chỉ ghi cảnh báo (`warn`), không
   làm mất dữ liệu đã lưu trong PostgreSQL; worker nền sẽ phục hồi từ outbox.

### Trạng thái outbox & cơ chế phục hồi

| Trạng thái | Ý nghĩa | Hành vi worker |
|---|---|---|
| `pending` | Chờ xử lý hoặc chờ thử lại | Đến hạn `next_attempt_at` sẽ được claim |
| `processing` | Đang được worker lease (`60s`) | Hết hạn lease có thể được worker khác nhận lại |
| `processed` | Đã ghi đủ evidence (`history`, `audit`, `integrity`) & đồng bộ buffer | Đánh dấu `processed_at`, xóa `last_error` |
| `failed` (DLQ) | Hết `8` lần thử | Lưu `last_error` (tối đa `1000` ký tự), chờ người vận hành kiểm tra |

- Retry dùng exponential backoff: `min(1s * 2^(attempts - 1), 60s)`.
- `recoverIncompleteAttempts` chạy định kỳ thu hồi `attendance_attempts` có
  `result = null` quá `5 phút` (`ABANDONED_ATTEMPT_MS = 300_000`), chuyển thành
  `REJECTED` (`ATTEMPT_INCOMPLETE`) và tạo outbox event tương ứng.
- Mọi thao tác ghi nền (`persistBatch`) đều idempotent bằng `queue_id` /
  `source_key` với `skipDuplicates: true`.

### Metrics giám sát (`/metrics` / `/v0/health/metrics`)

- `attendance_checkin_outbox_backlog`: số event `pending` + `processing`.
- `attendance_checkin_outbox_active`: số event đang ở `processing`.
- `attendance_checkin_outbox_oldest_age_seconds`: tuổi event chưa xong cũ nhất.
- `attendance_checkin_outbox_dead_letter`: số event đang ở `failed` (DLQ).
- `attendance_checkin_outbox_retries_total`: tổng lượt retry.
- `attendance_checkin_outbox_dead_letter_total`: tổng lượt đẩy sang DLQ.

### Quy trình migration & kiểm tra trước khi chạy

Migration: `server/attendance/prisma/migrations/20261228000000_durable_checkin_outbox/migration.sql`.

1. Sao lưu database trước khi chạy ở staging/production.
2. Kiểm tra dữ liệu trùng thiết bị `present` trong cùng phiên (read-only):
   ```sql
   SELECT session_id, device_id, COUNT(*)
   FROM attendance_records
   WHERE status = 'present' AND device_id IS NOT NULL
   GROUP BY session_id, device_id
   HAVING COUNT(*) > 1;
   ```
   Migration có guard `DO $$ ... RAISE EXCEPTION` tự dừng nếu phát hiện trùng.
3. Áp dụng migration trên môi trường kiểm thử/staging trước bằng
   `prisma migrate deploy` (chỉ chạy production khi có xác nhận riêng).
4. Lưu ý thiết kế: `attendance_checkin_outbox.attempt_queue_id` hiện có unique
   index nhưng chưa có khóa ngoại trỏ sang `attendance_attempts(queue_id)`.

## 9. CDC + Kafka và Defense in Depth

### 9.1 Luồng CDC E2E

Trong chế độ `CDC_OUTBOX_ENABLED=true`, luồng xử lý mục tiêu là:

```text
Mobile / Admin
  → Nginx / Edge
  → Attendance API
  → PostgreSQL transaction (attempt + outbox_events)
  → WAL / logical replication slot
  → Debezium PostgreSQL Connector (EventRouter)
  → Kafka topic attendance.events
  → backend-worker Kafka consumer
  → PostgreSQL transaction (processed_events + audit + integrity + history)
```

- API ghi event vào `public.outbox_events` trong transaction nghiệp vụ; Debezium
  đọc logical WAL qua connector `gps-attendance-outbox-connector`, `pgoutput`,
  publication `dbz_attendance_outbox` và slot
  `debezium_attendance_outbox`.
- Kafka consumer ghi `processed_events` cùng các bảng evidence trong một
  transaction PostgreSQL. Event đã xử lý được khử trùng theo
  `(event_id, consumer_group)`; Kafka offset chỉ được commit sau khi transaction
  ghi DB thành công. Vì vậy luồng là at-least-once với xử lý idempotent, không
  dựa trên giả định mỗi message chỉ đến đúng một lần.
- `attendance_checkin_outbox` thuộc polling/fallback flow; `outbox_events`
  thuộc CDC flow. Bật/tắt chế độ phải được cấu hình đồng bộ với consumer và
  triển khai, không chạy hai đường dispatch cùng một event.
- Chi tiết khởi động, kiểm tra connector, WAL và HA nằm trong
  [CDC_DEPLOYMENT.md](CDC_DEPLOYMENT.md); số liệu và phạm vi benchmark nằm trong
  [COMPARATIVE_BENCHMARK_REPORT.md](COMPARATIVE_BENCHMARK_REPORT.md).

### 9.2 Mức kiểm chứng CDC hiện tại

- Đã có kết quả CDC E2E v2 trên môi trường kiểm thử WSL2/Docker: bài soak 30
  phút, tải mục tiêu 100 req/s, ghi nhận 179.829 check-in được chấp nhận,
  không có HTTP failure/503/timeout trong lượt đo; có 172 dropped iterations
  (0,096%) trong một nhịp nghẽn. Đối soát ghi nhận không có duplicate theo các
  khóa đã kiểm tra và consumer lag về 0.
- Đây là kết quả của môi trường benchmark cụ thể, không phải cam kết năng lực
  Production. Kết quả không chứng minh HA giữa các host Linux, restore dữ liệu,
  RPO/RTO hay tải nhiều năm.
- Compose 3 Kafka broker (`RF=3`, `min.insync.replicas=2`), Debezium Connect
  distributed 2 worker, alert và health-check scripts đã có trong repository;
  chưa có bằng chứng đã triển khai hoặc diễn tập trên 3 host Linux/NVMe độc lập.

### 9.3 Bảo mật và phân lớp mạng

Thiết kế Defense in Depth có bốn lớp:

| Lớp | Kiểm soát | Trạng thái tài liệu |
|---|---|---|
| 1. Edge/WAF | Nginx, TLS, chặn path scan/bot và rate limit | Có cấu hình; cần triển khai và kiểm chứng tại edge thật |
| 2. Host firewall | UFW default deny, giới hạn SSH, khóa Docker bypass qua `DOCKER-USER` | Có script dry-run/apply; chưa xác nhận đã áp dụng trên host Production |
| 3. Network segmentation | Tách `edge_net`, `data_net`, `cdc_net`, `monitoring_net`; API không vào `cdc_net` | Có compose; cần nghiệm thu trên topology triển khai thật |
| 4. Application/monitoring | Security headers, Swagger tắt mặc định ở Production, Redis rate-limit, fail2ban và alerts | Có một phần cấu hình/code; cần xác nhận đầy đủ integrations và alerts khi go-live |

Các template Redis/PostgreSQL/Kafka và checklist bảo mật nằm tại
[FIREWALL_ARCHITECTURE.md](FIREWALL_ARCHITECTURE.md) và
[SECURITY_AUDIT_REPORT.md](SECURITY_AUDIT_REPORT.md). Kafka compose hiện yêu cầu
bổ sung SASL_SSL/SCRAM-SHA-512 và chứng chỉ khi chạy qua nhiều host; không coi
listener PLAINTEXT nội bộ trong compose là bảo mật Production.

## 10. Trạng thái sẵn sàng vận hành

| Hạng mục | Đã có / đã kiểm chứng | Còn thiếu trước Production |
|---|---|---|
| CDC và hiệu năng | CDC E2E v2 đã đo trong môi trường kiểm thử; có health-check, alert, benchmark và fault-recovery evidence | Diễn tập 3 broker/2 Connect worker trên host độc lập; nghiệm thu WAL, failover và lag trên topology thật |
| Bảo mật | Có code hardening, Redis/PostgreSQL/Kafka templates và CI security workflow | Xác nhận CI chạy trên nhánh triển khai; cấp secret/chứng chỉ; test quyền và network từ từng host |
| Tường lửa | Có cấu hình Nginx, firewall host, network segmentation và checklist | Chưa xác nhận apply trên host thật; cần quét cổng và kiểm tra các luồng hợp lệ sau khi apply |
| Correlation/logging | API phát `X-Request-ID`, ghi request ID trong HTTP logs; backend có Winston JSON console logger | Chưa truyền correlation xuyên transaction/outbox/Kafka; chưa có trace spans; chưa chứng minh rotation/retention logs cho mọi host |
| Backup/restore | Có custom-format `pg_dump`, archive validation, restore script có xác nhận đích; GitHub workflow chạy restore verification định kỳ hàng tuần | Chưa có bằng chứng backup Production tự động mã hóa và đẩy ra storage ngoài cụm; chưa chốt RPO/RTO hoặc DR drill trên dữ liệu thật |
| Mobile resilience | Check-in gửi `Idempotency-Key`; ứng dụng có helper retry cho một số luồng đọc | Chưa có retry policy riêng cho check-in, offline queue và trạng thái UI gửi/đã ghi nhận/review thống nhất |
| Retention | Có index phục vụ truy vấn/giám sát một số bảng outbox | Chưa có retention policy, cleanup/archive job hoặc partitioning được triển khai |
| Deploy/perf gate | Có scripts k6 và tài liệu benchmark | Chưa có CI staging smoke/perf gate sau deploy; rollback/migration dưới tải chưa được diễn tập |

`scripts/backup-postgres.sh` hiện tạo và kiểm tra archive local, sau đó xóa
archive cũ hơn 14 ngày trong thư mục backup được cấu hình. Workflow
`.github/workflows/db-backup-verify.yml` là kiểm chứng quy trình backup/restore
trên database tạm của CI; hai cơ chế này **không** thay thế lịch backup
Production, bản sao off-host hoặc diễn tập DR.

## 11. Roadmap Production-grade

Các bước dưới đây là kế hoạch, không phải xác nhận đã triển khai. Chưa chốt
RPO/RTO, thời hạn lưu dữ liệu học vụ/audit, hoặc policy offline; các quyết định
đó cần chủ sở hữu vận hành/nghiệp vụ phê duyệt trước khi triển khai.

### Giai đoạn 0 — Hoàn tất baseline và điều kiện vào việc

1. Dùng tài liệu này làm mục lục kiến trúc; các báo cáo benchmark, bảo mật,
   firewall và CDC tiếp tục giữ bằng chứng chi tiết theo chủ đề.
2. Trước mỗi hạng mục, ghi lại baseline (commit/build, migration state, config,
   metrics) và phân biệt dev/staging/Production.
3. Không áp firewall, migration dữ liệu, cleanup, backup production hay load test
   dài chỉ từ roadmap này; thao tác đó cần runbook, môi trường xác định và phê
   duyệt riêng.

**Cổng hoàn tất:** kiến trúc hiện trạng, tài liệu tham chiếu và giới hạn kiểm
chứng được người vận hành chấp thuận.

### Giai đoạn 1 — Correlation ID, tracing và logging

1. Chuẩn hóa một correlation identifier cho HTTP: xác thực/giới hạn độ dài
   `X-Request-ID` đầu vào hoặc sinh UUID mới; trả lại header và gắn vào mọi log.
2. Truyền identifier qua context nghiệp vụ và metadata của `outbox_events`;
   Debezium EventRouter cần phát identifier dưới dạng Kafka header hoặc payload
   field; consumer/worker phải đưa nó vào log. Không dùng PII hoặc token làm
   correlation value.
3. Bổ sung OpenTelemetry trace context qua HTTP và Kafka headers. Thêm spans cho
   API, truy vấn/transaction DB, publish CDC, consume Kafka và ghi evidence.
   Sampling 5–10% là giá trị khởi điểm đề xuất cho Production, cần hiệu chỉnh
   theo tải/chi phí; giữ sampling cao hơn có kiểm soát ở staging và cho lỗi.
4. Structured JSON logging đã có ở backend; chuẩn hóa schema log, tránh JSON bị
   serialize thành chuỗi lồng nhau, thêm `requestId`/`traceId`, service, event,
   duration và outcome. Xác lập rotation/retention tập trung ở host/runtime;
   không ghi token, bí mật, tọa độ hoặc dữ liệu cá nhân không cần thiết.

**Cổng hoàn tất:** một request kiểm thử truy vấn được xuyên suốt API → outbox →
Kafka → worker bằng cùng correlation ID; trace có đủ spans, không lộ dữ liệu
nhạy cảm; log rotation và cảnh báo dung lượng được kiểm tra trên host staging.

### Giai đoạn 2 — Mobile retry, offline và trạng thái UI

1. Thiết kế retry riêng cho check-in trên lỗi mạng tạm thời/timeout/HTTP 5xx,
   exponential backoff có jitter, giới hạn số lần và tổng thời gian. Không retry
   lỗi validation, authorization hoặc kết quả nghiệp vụ `REVIEW`/`REJECTED`.
2. Sinh idempotency key một lần cho một lần check-in logic và giữ nguyên key cùng
   payload qua mọi retry; không tạo key mới cho lần gửi lại cùng thao tác.
3. Trạng thái giao diện cần phân biệt “Đang gửi”, “Đã ghi nhận”, “Cần kiểm tra
   lại/Review” và “Không gửi được”; nội dung phải phân biệt API đã nhận request
   với kết quả đã commit bền vững.
4. Chỉ làm offline queue sau khi xác định proof nào được phép lưu, thời gian
   hiệu lực của QR/BLE/attestation, xử lý timestamp cũ, mã hóa local storage,
   logout/device change và quy tắc xóa queue. Không tự phát lại proof hết hạn
   hoặc hạ yêu cầu xác thực để “cho qua offline”.

**Cổng hoàn tất:** test mạng chập chờn xác nhận retry không tạo duplicate; key
và payload được giữ ổn định; UI phản ánh đúng các kết quả server; trường hợp
offline proof hết hạn bị từ chối và thông báo rõ ràng.

### Giai đoạn 3 — Data retention, archival và partitioning

1. Lập data inventory cho `outbox_events`, `processed_events`, `audit_logs`,
   `attendance_history_events`, `device_integrity_checks` và các bảng liên quan:
   owner, mục đích, quan hệ khóa ngoại, yêu cầu pháp lý/học vụ, backup và khả
   năng replay.
2. Chốt retention theo loại dữ liệu với chủ sở hữu nghiệp vụ và bảo mật. Không
   áp một mốc 30–90 ngày đồng loạt: `processed_events` phải sống đủ lâu để chống
   replay khi consumer reset/replay; audit/history có thể phải giữ theo yêu cầu
   học vụ; outbox chỉ được dọn sau khi CDC đã tiêu thụ và có quy tắc khôi phục.
3. Xây cleanup/archive theo batch có giới hạn, idempotent, quan sát được và có
   dry-run. Kiểm tra tác động đến replication slot, consumer replay, FK và báo
   cáo; có backup/restore thử nghiệm trước lần chạy đầu.
4. Chỉ partition `audit_logs`/`attendance_history_events` sau khi đo query plans,
   xác định khóa/thời gian partition, unique-index constraints và cách lưu
   partition cũ. Benchmark endpoint history đại diện trước/sau trên dữ liệu
   staging đủ lớn; không partition chỉ dựa trên một số đo đơn lẻ.

**Cổng hoàn tất:** policy được phê duyệt; verifier chứng minh dữ liệu còn lại
đủ invariant; cleanup chạy staging có đối soát; benchmark history và phương án
restore/rollback đạt yêu cầu.

### Giai đoạn 4 — Backup, restore và Disaster Recovery

1. Giữ script backup/restore và CI restore verification làm nền; mở rộng thành
   lịch backup Production có mã hóa, quyền tối thiểu, checksum, giám sát, bản
   sao ngoài failure domain và retention được phê duyệt.
2. Đánh giá base backup + WAL archiving/PITR nếu yêu cầu RPO nhỏ hơn khoảng cách
   giữa các full backup. Chọn công cụ (pgBackRest hoặc phương án tương đương)
   theo topology và vận hành thực tế; không mặc định `pg_dump` đơn lẻ đáp ứng
   PITR.
3. Chốt RPO/RTO bằng chủ sở hữu dịch vụ; đo thời gian khôi phục DB, WAL, secrets,
   API, worker và CDC/Kafka dependencies trong môi trường tách biệt.
4. Diễn tập restore định kỳ từ bản backup Production gần nhất vào môi trường
   cô lập; kiểm tra tính toàn vẹn, migration compatibility, event replay,
   duplicate và thời gian đạt service-ready. Ghi rõ kết quả RPO/RTO thực đo.

**Cổng hoàn tất:** có bản sao ngoài cụm có thể khôi phục; alert backup trễ/lỗi;
DR drill khôi phục được và đạt RPO/RTO đã duyệt; không ghi secrets vào artifact
hoặc log.

### Giai đoạn 5 — Safe deployment và CI staging perf gate

1. Dùng expand-and-contract cho thay đổi schema: thêm cấu trúc tương thích
   trước, deploy reader/writer tương thích, backfill theo batch, rồi mới loại
   bỏ cấu trúc cũ sau khi xác nhận không còn consumer cũ. Đánh giá lock/index
   behavior trên PostgreSQL trước migration bảng lớn.
2. Tách deploy API và worker khi cần; xác nhận consumer group, offset, schema
   compatibility và khả năng rollback code mà không rollback dữ liệu không
   tương thích.
3. Viết runbook rollback có owner, health checks và thời gian mục tiêu. Mục tiêu
   “dưới 2 phút” là đề xuất cần diễn tập, không phải SLO hiện đã chứng minh.
4. Tạo staging smoke/perf gate ngắn sau thay đổi write path/Auth. Mốc đề xuất
   ban đầu là 100 req/s × 60 giây; hiệu chỉnh theo fixture/capacity staging và
   dùng ngưỡng latency/error đã thống nhất. Gate phải kiểm tra verifier, không
   chỉ HTTP response; không chạy trên Production.
5. Chỉ sau khi staging gate ổn định mới ghép triển khai với nghiệm thu 3 host
   Linux/NVMe, TLS/SASL, backup/DR và diễn tập Kafka/Connect failover. Mỗi host
   phải qua checklist firewall, secret, metrics, disk/WAL, restore và rollback.

**Cổng hoàn tất:** migration/deploy tương thích khi rolling; rollback được diễn
tập trong thời gian mục tiêu; smoke/perf gate tự động báo pass/fail kèm verifier;
HA và DR được nghiệm thu trên topology gần Production.

### Thứ tự ưu tiên tổng hợp

1. **Observability end-to-end** — ưu tiên đầu tiên vì giảm thời gian định vị lỗi
   cho mọi giai đoạn sau.
2. **Mobile check-in resilience** — cải thiện trải nghiệm ngay, nhưng offline
   queue chỉ sau khi chốt freshness/security policy.
3. **Retention/partitioning** — chốt policy dữ liệu trước; triển khai cleanup an
   toàn trước partitioning.
4. **Backup/DR + safe deployment/perf gate** — xây dựng và diễn tập cùng lúc
   chuẩn bị cụm 3 host; không coi compose template là HA đã nghiệm thu.
