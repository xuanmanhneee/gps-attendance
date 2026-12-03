# Báo cáo so sánh hai trạng thái hệ thống GPS Attendance

## 1. Mục đích và phạm vi

Báo cáo này đối chiếu:

1. **Trạng thái được mô tả trong** [`README - Sao chép.md`](./README%20-%20Sao%20ch%C3%A9p.md) — tài liệu tổng hợp nhiều thời điểm phát triển, trong đó một số mục đã cũ hoặc mâu thuẫn với nhau.
2. **Trạng thái mã nguồn hiện tại trong workspace** — kiểm tra trực tiếp schema Prisma, module NestJS, controller, dịch vụ Mobile/Admin và các phép đo benchmark đã được ghi lại trong [`README.md`](./README.md).

Đây là so sánh giữa **một bản mô tả trạng thái cũ và workspace hiện tại**, không phải so sánh hai repository/commit độc lập. Các mục dưới đây mô tả sự hiện diện trong mã nguồn và không đồng nghĩa mọi chức năng đã được nghiệm thu trên môi trường production.

## 2. Kết luận nhanh

Hệ thống hiện tại đã kế thừa nhiều điểm mạnh được nêu trong tài liệu: Redis hot path, Lua atomic, roster batch 500 với `HSETNX`, chỉ mục `attendance:open-buffers`, tra cứu theo user, scheduler có lease, `HTTP_BACKLOG=4096`, pool cấu hình được, API contracts dùng chung, refresh-token rotation và bộ kịch bản k6.

So với các phần cũ của tài liệu, workspace hiện đã có thêm hoặc hoàn thiện **Integration API và webhook outbox, học vụ/Location Registry, Android Google Play Integrity với nonce một lần, endpoint logout thu hồi token, lịch sử điểm danh Mobile, chỉnh trạng thái có audit và xuất Excel**. Một số mô tả trong bản sao — như API tích hợp chưa tồn tại, Integrity chỉ là stub, một số controller chưa có guard, Mobile chưa có history và Dashboard chưa có Excel — không còn phản ánh mã nguồn hiện tại.

Hai hạng mục nổi bật trong tài liệu nhưng **chưa có trong workspace hiện tại** là package độc lập `@gps-attendance/attendance-client` và runtime policy loader JSONC. Ngoài ra, `/users` và `/statistics` của Dashboard vẫn còn ở trạng thái placeholder.

## 3. Bảng đối chiếu tổng quan

| Hạng mục | Trạng thái mô tả trong README bản sao | Mã nguồn hiện tại | Đánh giá |
|---|---|---|---|
| Kiến trúc | Monorepo pnpm; NestJS, PostgreSQL, Redis; Mobile Expo và Admin React | Vẫn là monorepo; NestJS 11, Prisma 7, PostgreSQL, Redis, Expo SDK 54, React/Vite | **Kế thừa nền tảng** |
| Cơ sở dữ liệu | ERD mô tả một tập model lõi, chủ yếu account/user/unit/session/record/audit; phần khác mô tả các bảng học vụ là chưa có | Schema có **27 Prisma models**, gồm refresh session, học vụ, location registry, attempt/history, device trust, integration client và webhook delivery | **Đã mở rộng đáng kể** |
| Auth và token | Có JWT/refresh rotation trong một số phần, nhưng các mục gap vẫn ghi logout và guard còn thiếu | Có refresh rotation nguyên tử, family/JTI reuse detection, logout server-side và guard trên các controller nhạy cảm | **Các gap cũ đã được xử lý** |
| Redis check-in | Hot path với buffer, Lua, chống trùng device, roster batch, scheduler | Các cơ chế chính vẫn hiện diện; thêm buffer index, truy vấn batch theo user, flush 2 pha và reconciler phục hồi | **Kế thừa và tăng khả năng phục hồi** |
| Chấm điểm/vị trí | Mô tả Integrity stub và nhánh REVIEW có thể không đạt được | Có kiểm tra Play Integrity server-side trên Android và Dual-Anchor hỗ trợ `REVIEW`; tuy nhiên hệ số trong `IntegrityCheck` vẫn là phép đánh giá riêng, không phải điểm trực tiếp lấy từ verdict đã giải mã | **Đã nâng cấp, cần hiểu đúng hai lớp kiểm tra** |
| LMS / Integration API | Mục 9.2 ghi `/v1/integration` chưa triển khai | Có các route sync units/users, tạo/đọc/hủy session và đọc records; API key guard, rate limit, idempotency và outbox webhook | **Đã triển khai trong workspace** |
| Admin Web | Leaflet, criteria, polling; tài liệu cũ ghi Excel và một số màn hình chưa hoàn thiện | Leaflet/session wizard, polling, review, sửa trạng thái có lý do, Excel; một số trang quản trị vẫn placeholder | **Tính năng vận hành đã bổ sung; còn giới hạn ở màn quản trị** |
| Mobile | Bản sao mô tả chưa có tab history và một số cấu hình logout/dev còn mở | Có history, logout gọi server và dọn token local, secure storage, retry profile, server-clock hook, khóa dev tools theo build/env | **Đã hoàn thiện thêm** |
| Policy động | Bản sao nhận định đúng rằng JSONC chỉ là mẫu, chưa nạp runtime | Hiện vẫn có file example nhưng chưa tìm thấy service nạp/validate policy khi khởi động | **Chưa triển khai** |
| Package điều phối check-in | Bản sao mô tả `@gps-attendance/attendance-client` đã tách khỏi Mobile | Workspace hiện không có `packages/attendance-client`; Mobile vẫn điều phối check-in qua services của app | **Chưa có theo mô tả đó** |
| Benchmark | Các số đo tháng 11/2026, gồm burst p95 936 ms trong cấu hình cụ thể | Các lượt ngày 01–02/12 ghi nhận burst 1.000 VU p95 4,50–4,89 giây; read p95 thay đổi theo pool/configuration | **Số đo khác thời điểm và điều kiện; không thể kết luận trực tiếp là hồi quy** |

## 4. Những điểm mạnh trong tài liệu đã có ở hệ thống hiện tại

### 4.1. Redis hot path, atomicity và roster lớn

Các ý tưởng hot path trong bản sao vẫn là phần cốt lõi hiện tại:

- Redis Hash giữ trạng thái roster/attendance của phiên đang mở; các Lua script thực hiện thao tác ghi, claim device, review/override và flush đồng bộ nguyên tử.
- `attendance:open-buffers` là chỉ mục các buffer còn mở; `FIND_BY_USER_SCRIPT` truy vấn record của user qua các buffer đã biết thay vì quét toàn Redis keyspace.
- Roster khởi tạo theo batch tối đa **500 record**, dùng `HSETNX` để retry không ghi đè record hiện hữu.
- Flush khóa ghi và chụp snapshot ở pha đầu; chỉ dọn buffer sau khi dữ liệu PostgreSQL được ghi thành công.
- `HTTP_BACKLOG` mặc định `4096`, `DB_POOL_MAX` cấu hình được (mặc định 15 mỗi API replica), Nginx upstream keepalive 128.

Nguồn đối chiếu: [`redis-attendance-record-buffer.ts`](./server/attendance/src/attendance-record/infra/redis/redis-attendance-record-buffer.ts), [`attendance-record.buffer.ts`](./server/attendance/src/attendance-record/attendance-record.buffer.ts), [`main.ts`](./server/attendance/src/main.ts), [`prisma.service.ts`](./server/attendance/src/common/database/prisma.service.ts), [`nginx.conf`](./nginx.conf).

**Điểm tăng cường so với mô tả cũ:** roster và `participantCriteria` có lưu bền vững ở PostgreSQL; khi key scheduler/buffer Redis bị mất, reconciler có thể gọi lại luồng flush dựa trên phiên chưa finalized và records roster đã lưu. Redis vẫn là hot path, còn PostgreSQL là căn cứ phục hồi và lưu kết quả lâu dài.

### 4.2. Kiến trúc phân quyền và vòng đời token

Tài liệu bản sao nhận diện đúng việc tách `User` với `Account` và JWT subject đại diện `User.id`. Hệ thống hiện giữ quy ước đó và đã bổ sung:

- Hai cổng auth riêng cho participant và organizer/admin.
- `RefreshSession` lưu token hash, `jti`, `familyId`, `replacedBySessionId`; `refresh()` gọi repository rotation trong `UnitOfWork` transaction.
- Phát hiện reuse token cũ, thu hồi chuỗi refresh liên quan và blacklist token/JTI.
- `POST /logout` ở cả hai auth controller để thu hồi session phía server; Mobile vẫn dọn token local trong `finally` kể cả khi request logout thất bại.
- Các endpoint đọc dữ liệu nhạy cảm và quản trị đã được gắn guard/role cụ thể. `UnitController` yêu cầu JWT + role; User list/detail yêu cầu admin; Account create/detail yêu cầu admin.

Nguồn đối chiếu: [`schema.prisma`](./server/attendance/prisma/schema.prisma), [`auth.service.ts`](./server/attendance/src/auth/auth.service.ts), [`user.controller.ts`](./server/attendance/src/users/user.controller.ts), [`unit.controller.ts`](./server/attendance/src/units/unit.controller.ts), [`account.controller.ts`](./server/attendance/src/account/account.controller.ts), [`auth-context.tsx`](./client/mobile-client/src/context/auth-context.tsx).

**Lưu ý:** Không nên mô tả mọi route là “đều cần JWT”. Login, refresh, health và Integration API có cơ chế truy cập riêng; một số route chỉ cần JWT, một số cần cả role và kiểm tra quyền sở hữu domain.

### 4.3. Chống gian lận: từ mô hình cũ đến kiểm tra nhiều lớp

Các kiểm tra nền tảng trong bản sao vẫn có: timestamp freshness, mock location, geofence Haversine có tính accuracy, giới hạn attempts và chống dùng cùng device trong một session.

Hệ thống hiện tại bổ sung và làm rõ:

- Android xin challenge nonce gắn với user/session/device; server consume nonce một lần và xác minh Google Play Integrity token với Google API, package, request hash/nonce, thời gian, app recognition, device integrity và licensing verdict.
- Dual-Anchor so sánh vị trí vùng biên với vị trí giảng viên đã xác minh; tín hiệu `NEAR` có thể chuyển quyết định sang `REVIEW`, không tự động xác nhận hợp lệ.
- `AttendanceAttempt` lưu trạng thái/reasons riêng; `REVIEW` không phải status của `AttendanceRecord`. Attempt chưa được duyệt không tự biến thành record có mặt.
- Kết quả check-in cần đạt cả validation và điều kiện attestation/trust mới thành `VALID`; trường hợp cần xác minh thêm có thể đưa vào `REVIEW`.

Nguồn đối chiếu: [`attendance-check-in.service.ts`](./server/attendance/src/attendance-check-in/attendance-check-in.service.ts), [`device-attestation.service.ts`](./server/attendance/src/common/device-attestation/device-attestation.service.ts), [`device-attestation-challenge.service.ts`](./server/attendance/src/attendance-check-in/device-attestation-challenge.service.ts), [`attendance-validation.service.ts`](./server/attendance/src/attendance-validation/attendance-validation.service.ts).

**Khác biệt quan trọng với câu “Integrity chỉ là stub”:** server hiện xác minh Android Play Integrity ở luồng check-in và có verifier Apple App Attest cho iOS với lưu public key/counter và kiểm tra assertion. Tuy vậy, `IntegrityCheck.evaluate()` là lớp chấm hệ số riêng và có logic phân tích hình dạng token; không nên khẳng định hệ số score hiện phản ánh đầy đủ verdict đã được provider xác minh. App Attest chưa được kiểm chứng bằng fixture Apple hợp lệ hoặc thiết bị iOS thật; không dùng `deviceId` làm bằng chứng integrity.

### 4.4. Học vụ và Location Registry

Trong khi bản sao có chỗ mô tả hệ thống điểm danh độc lập và cho rằng schema chưa có học vụ/location đầy đủ, schema hiện tại đã có `Campus`, `Building`, `Room`, `AcademicTerm`, `Course`, `CourseSection`, `TimetableSlot`, `ClassEnrollment`, cùng quan hệ với attendance session. Building được dùng làm nguồn tọa độ/radius khi đã được hiệu chuẩn và xác minh.

Ngoài ra, `AttendanceSession.participantCriteria` được lưu JSON trong PostgreSQL để không phụ thuộc hoàn toàn vào Redis cache khi cần khôi phục criteria.

Nguồn đối chiếu: [`schema.prisma`](./server/attendance/prisma/schema.prisma), [`attendance-sessions.service.ts`](./server/attendance/src/attendance-sessions/attendance-sessions.service.ts), [`location-registry/`](./server/attendance/src/location-registry).

### 4.5. Tích hợp ngoài hệ thống và webhook

Mục 9.2 của README bản sao ghi Integration API chưa có. Điều đó đã lỗi thời với workspace hiện tại:

- `PUT /v1/integration/units` và `PUT /v1/integration/users`.
- `POST /v1/integration/sessions`, cùng GET session/records và POST cancel.
- API key hash, so sánh timing-safe, rate limit Redis; xử lý idempotency theo integration client + external ID.
- `IntegrationClient` và `WebhookDelivery` đã có trong Prisma schema.
- Outbox tạo trong luồng finalize; worker ký payload bằng HMAC-SHA256, đặt timeout và retry tối đa 8 lần.

Nguồn đối chiếu: [`integration.controller.ts`](./server/attendance/src/integration/integration.controller.ts), [`webhook-outbox.worker.ts`](./server/attendance/src/integration/webhook-outbox.worker.ts), [`schema.prisma`](./server/attendance/prisma/schema.prisma), [OpenAPI integration](./docs/integration/integration-openapi.yaml).

### 4.6. Sản phẩm Mobile và Admin

**Mobile:** bản sao ghi chưa có lịch sử riêng và logout chỉ xóa local. Hiện app có tab `history`, gọi API history, giữ access/refresh tokens trong luồng auth, gọi logout server rồi luôn dọn local token; có retry/backoff cho tải profile ở client và cơ chế đồng bộ thời gian phiên. Device ID được lưu qua lớp storage dùng `expo-secure-store` trên native. Route dev/reset bị khóa bởi `__DEV__` và `EXPO_PUBLIC_ENABLE_DEV_TOOLS=true`.

**Admin:** bản sao mô tả bản đồ Leaflet, bộ lọc tổ chức và smart polling — những năng lực này vẫn có. Workspace còn bổ sung dialog sửa trạng thái điểm danh với reason, endpoint được phân quyền và ghi AuditLog, cùng export Excel hai sheet.

Nguồn đối chiếu: [`history.tsx`](./client/mobile-client/src/app/%28tabs%29/history.tsx), [`auth-context.tsx`](./client/mobile-client/src/context/auth-context.tsx), [`device-id.ts`](./client/mobile-client/src/services/device-id.ts), [`SessionLocationMap.tsx`](./client/admin-dashboard/src/components/sessions/SessionLocationMap.tsx), [`SessionDetailPage.tsx`](./client/admin-dashboard/src/pages/SessionDetailPage.tsx), [`export-session-records-to-excel.ts`](./client/admin-dashboard/src/utils/export-session-records-to-excel.ts).

## 5. Các khác biệt và việc còn thiếu so với bản sao

### 5.1. Có trong tài liệu nhưng chưa thấy hiện thực trong workspace

1. **`@gps-attendance/attendance-client`:** Không có thư mục/package này trong workspace hiện tại; check-in orchestration vẫn nằm trong `client/mobile-client`.
2. **Policy Loader JSONC:** Có `server/attendance/config/attendance-policy.example.jsonc`, nhưng chưa thấy `AttendancePolicyService`, parser/validator runtime hoặc cơ chế fail-fast qua `ATTENDANCE_POLICY_PATH`. Các trọng số và nhiều giới hạn vẫn là giá trị code/config cố định.
3. **Trang Admin `/users` và `/statistics`:** Một số màn hình còn placeholder; cần phân biệt phần backend có user/academic APIs với các UI quản trị chưa hoàn thiện.
4. **iOS App Attest:** Schema có thể ghi provider enum, nhưng luồng xác minh thực tế hiện tập trung vào Android Play Integrity; không xem enum hoặc tài liệu là triển khai attestation trên iOS.

### 5.2. Các nội dung trong bản sao đã cũ hoặc mâu thuẫn

- Bản sao vừa ghi `/v1/integration` chưa triển khai, vừa trình bày hợp đồng OpenAPI chi tiết; mã nguồn hiện tại có module/controller thật.
- Bản sao ghi một số controller public/thiếu guard; hiện `UnitController`, User list/detail và Account create/detail đã có guard phù hợp. Route profile `me` yêu cầu JWT; login/refresh vẫn public theo thiết kế.
- Bản sao ghi Integrity stub, nhưng backend đã có Google Play Integrity verifier và nonce. Dù vậy, nên mô tả verifier và scoring helper như hai lớp khác nhau.
- Bản sao mô tả Mobile route `(tabs)/home.tsx`; workspace hiện dùng `(tabs)/index.tsx`, cùng các tab `schedule`, `history`, `profile`.
- Các số lượng module, migrations, test files và benchmark được nêu trong bản sao là số liệu tại thời điểm tài liệu chụp; không nên coi chúng là inventory hiện tại nếu chưa đếm lại từ mã nguồn.

## 6. So sánh benchmark và cách diễn giải

README bản sao ghi burst 1.000 VU đạt p95 khoảng **936 ms** trong phép đo tháng 11/2026 với cấu hình cụ thể (2 API sau Nginx, Docker Desktop WSL2 cấp tổng cộng khoảng 4 CPU/5,8 GiB cho stack và k6). README hiện tại ghi các lượt A/B ngày 02/12/2026:

| Đường chạy được ghi nhận gần đây | Cấu hình | p50 | p95 |
|---|---:|---:|---:|
| Burst 1.000 check-in | `DB_POOL_MAX=15` | 2,31 giây | 4,89 giây |
| Burst 1.000 check-in | `DB_POOL_MAX=30` | 1,84 giây | 4,50 giây |
| Read API, 100 VU/15 giây | pool 15 | 59,98 ms | 594,87 ms |
| Read API, 100 VU/15 giây | pool 30 | 43,45 ms | 156,36 ms |

Các phép đo khác ngày, khác số replica, workload, container resources và điều kiện Docker. Vì vậy, 936 ms và 4,50–4,89 giây **không đủ để kết luận hiệu năng đã hồi quy** nếu chưa chạy lại A/B trên cùng máy, cùng fixture, cùng cấu hình và cùng phiên bản code.

Điểm nhất quán ở các lượt hiện có: có thể đạt 0% lỗi HTTP và verify số record trước/sau flush, nhưng latency burst mới nhất vẫn vượt checkpoint 250 ms và mục tiêu 50 ms. Số liệu local Docker Desktop không phải SLA hoặc bằng chứng production capacity. Tham khảo [benchmark trong README hiện tại](./README.md) và [performance guide](./server/attendance/perf/README.md).

## 7. Tóm tắt điểm mạnh đã kế thừa

- **Tính nguyên tử ở đường nóng:** Lua scripts và `HSETNX` bảo vệ thao tác cạnh tranh và retry.
- **Khả năng mở rộng đọc:** `attendance:open-buffers` và lookup theo user tránh quét toàn bộ Redis keyspace.
- **Chốt sổ an toàn:** flush hai pha, scheduler có lease, batch DB; reconciler bổ sung xử lý session bị lỡ job.
- **Bảo mật danh tính tốt hơn tài liệu cũ:** refresh rotation/reuse detection/logout; guard và role-based authorization trên các route nhạy cảm.
- **Chống gian lận nhiều lớp:** timestamp, geofence+accuracy, mock flag, device-use/trust, Android Play Integrity challenge/nonce và Dual-Anchor `REVIEW`.
- **Tích hợp rõ ranh giới:** API key, idempotency, external IDs và webhook outbox có HMAC/retry.
- **Khả năng vận hành cho giảng viên:** smart polling, review, sửa status có lý do/audit, Excel export.
- **Mobile thực dụng hơn:** lịch sử điểm danh, secure storage, retry khi lỗi mạng và dev tools bị giới hạn theo build/env.

## 8. Đề xuất ưu tiên tiếp theo

1. Không quảng bá p95 936 ms là năng lực hiện tại cho đến khi tái lập benchmark có kiểm soát; chuẩn hóa benchmark Linux/native và theo dõi CPU/proxy/API/DB riêng.
2. Nếu cần thay đổi policy không cần build lại, triển khai JSONC loader có schema strict, fail-fast và test cấu hình sai; hiện file example chưa được nạp runtime.
3. Nếu muốn dùng chung logic check-in cho nhiều client/test, tách `attendance-client` thành package riêng và kiểm tra API adapter boundary; hiện package chưa tồn tại.
4. Hoàn thiện UI `/users` và `/statistics` nếu thuộc phạm vi sản phẩm; không suy luận hoàn thiện UI từ việc có backend/schema.
5. Đánh giá riêng score coefficient sau Play Integrity verification để đảm bảo mọi tín hiệu dùng trong score có nguồn tin cậy; giữ nguyên nonce verification và không coi device ID là attestation.

## 9. Tài liệu và mã nguồn tham chiếu

- [`README - Sao chép.md`](./README%20-%20Sao%20ch%C3%A9p.md) — tài liệu được yêu cầu đối chiếu.
- [`README.md`](./README.md) — báo cáo hệ thống đã cập nhật theo workspace hiện tại.
- [`schema.prisma`](./server/attendance/prisma/schema.prisma) — models, quan hệ và ràng buộc dữ liệu.
- [`app.module.ts`](./server/attendance/src/app.module.ts) — các module backend đang được đăng ký.
- [`attendance-check-in.service.ts`](./server/attendance/src/attendance-check-in/attendance-check-in.service.ts) — pipeline check-in.
- [`attendance-validation.service.ts`](./server/attendance/src/attendance-validation/attendance-validation.service.ts) — geofence, Dual-Anchor và confidence decision.
- [`device-attestation.service.ts`](./server/attendance/src/common/device-attestation/device-attestation.service.ts) — xác minh Android Play Integrity.
- [`session-flush-reconciler.service.ts`](./server/attendance/src/attendance-sessions/session-flush-reconciler.service.ts) — phục hồi session chưa chốt.
- [`integration.controller.ts`](./server/attendance/src/integration/integration.controller.ts) — endpoint Integration API.
- [`SessionDetailPage.tsx`](./client/admin-dashboard/src/pages/SessionDetailPage.tsx) — UI theo dõi, sửa status và export.
- [`auth-context.tsx`](./client/mobile-client/src/context/auth-context.tsx) — auth/logout Mobile.
