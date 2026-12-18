# SDK-00 · Mốc so sánh Standalone và LMS

Ngày 18/12/2026 · [Kế hoạch SDK](sdk-diem-danh.md)

## Phạm vi đã kiểm tra

Hai bản trích xuất bằng `git archive`, không dùng source đang chỉnh sửa để đo bản gốc. Nhánh làm việc là `feature/attendance-sdk`. Các chỉnh sửa chưa commit ở auth service, local strategy, hai test auth, benchmark saturation và báo cáo perf nằm ngoài phép đo. Worktree LMS vẫn sạch.

| Bản | Git SHA | SHA-256 của pnpm-lock.yaml trong bản trích xuất |
|---|---|---|
| Standalone | `620d42588d85471132cfbaaa4f58becc136461b5` | `1fe2bd08793757cda7d94cf3f1497fbda245a6565412637a1220146ef3f0d793` |
| Integration | `dfaaeb79912f7be876608ddef3a6b56a4cbaaea2` | `43d713c2bc9fe52f5e670c95a1d383cc2d15658bf4f2eef88f7acd521686dac3` |
| demo/lms | cùng SHA Integration | `c08126a9646260be549f95546f52fc44e8ad8e3cf9f1261d19f38c313d0468c2` |

Windows, Node 24.18.0, pnpm 11.12.0, Deno 2.9.8. Dùng PostgreSQL 16 Alpine và Redis 7.4 Alpine tạm trên loopback. Mỗi nhánh có DB riêng và DB analytics riêng. Chạy tuần tự với Redis thử, dùng DB 11 cho buffer và 12 cho scheduler. Không gắn volume demo. Hai container tạm đã dừng sau kiểm tra.

| Kiểm tra | Standalone | Integration |
|---|---:|---:|
| Prisma generate, migrate deploy, build server/shared/dashboard | Đạt | Đạt |
| TypeScript server test, mobile và client SDK | Đạt | Đạt |
| Jest server theo cấu hình CI | 375 đạt, 9 bỏ qua | 400 đạt, 9 bỏ qua |
| Chạy riêng 9 ca PostgreSQL analytics trên DB trống đã migrate | 9/9 | 9/9 |
| Jest e2e | 3/3 | 3/3 |
| Dashboard Standalone | 128/128 | 130/130 |
| Lưu phiên mobile Standalone | 1/1 | 1/1 |
| Client SDK gốc → bổ sung test | 14/14 → 17/17 | 14/14 → 17/17 |
| Workspace riêng demo/lms | Không có | Deno check, 19/19 test, build web và tsc mobile đạt |

Hai cột cùng chạy ứng dụng Standalone có trong từng SHA. Dòng cuối mới kiểm tra ứng dụng trường. Ba test bổ sung chạy trên hai bản trích xuất sau khi đo bản gốc và trên nhánh làm việc. Chưa đưa thay đổi vào nhánh tích hợp. Vite cảnh báo kích thước chunk dashboard. Các ca mô phỏng Redis lỗi và thiếu bản ghi có log cảnh báo hoặc 503 đúng với phép thử.

## Đối chiếu khi thay từng thành phần

Các đường dẫn bắt đầu bằng `demo/lms` thuộc nhánh Integration. Cùng một mục phải kiểm tra ở cả hai SHA nếu caller hiện diện ở cả hai.

| Caller và điểm cần giữ | Hành vi quan sát được hoặc mẫu kiểm thử | Nơi đối chiếu |
|---|---|---|
| Hai mobile, `src/app/(tabs)/home.tsx` → `src/api/attendance.api.ts` | GET `/v0/attendance-sessions/me` với hoặc không có query. Standalone có lọc, phân trang, chuẩn bị trước và camera. LMS gọi mặc định và truyền yêu cầu duyệt | [Test client](../packages/attendance-client/test/attendance-client.test.ts), [fast check-in](../packages/attendance-client/test/fast-check-in.test.ts), `server/test/standalone.e2e-spec.ts` |
| Standalone home, camera, auth và token | warmDevice, openSession, prepareSession, cancelPreparation, thay khóa hoặc đổi tài khoản giữa chừng. Hết hạn GPS/challenge, hủy, timeout, không tự gửi lần hai | fast-check-in.test.ts, `client/mobile-client/test/token.test.mjs` |
| Hai hook `src/hooks/use-check-in-context.ts`, chức năng dev và adapter GPS | collectCheckInContext, cờ mock, không gợi ý QR để xử lý GPS giả. buildCheckInPayload trả payload chưa gửi | fixture của fast-check-in.test.ts. Xác minh riêng quyền và cảm biến Android |
| `device-proof.ts`, `integrity.ts`, LMS `src/modules/integrity`, hai module attendance-key | Tách chữ ký đăng ký và check-in, giữ nonce, phiên, public key, thứ tự trường và timestamp. Alias `gps-attendance-sign-v1`, ID `app_device_id` | test chuỗi ký cố định, `server/test/device-trust`, `server/test/integrity`. Cài đè còn phải thử |
| Hai mobile → POST challenge rồi check-in | Challenge `{"sessionId":7}`. Chuyển location, device, integrity, qrToken và requestReview đúng lúc. Giữ VALID, ACTION_REQUIRED, REVIEW, REJECTED, thứ tự reasons, nextStep và metrics | fixture giả trong hai test client. Đối chiếu quyết định thật bằng `server/test/check-in`, `check-in-validation` và e2e |
| Dashboard → sessions, records, reviews, risk, device-trust, analytics | Quyền organizer, QR, duyệt, đóng, hiệu chỉnh, đối soát lịch sử, báo cáo live và finalized | test dashboard, `server/test/standalone.e2e-spec.ts`, `server/test/analytics`, `server/test/records` |
| LMS `mobile-attendance.integration.ts` → `integration-mobile.controller.ts` | Chỉ chuyển 4 route me, sessions/me, challenge và check-in qua danh tính LMS. Giữ API key ở backend | `demo/lms/src/http/lms-router.test.ts`, `server/test/integration/integration-mobile.controller.spec.ts` |
| LMS `attendance-client.ts`, gateway, outbox, báo cáo lớp và giao diện | Đồng bộ mã ngoài, timeout, retry, phục hồi, phân quyền, 101 phiên, phân trang, miễn phép, thiếu bản ghi và điểm tay | test router dùng fixture, `server/test/integration` và kịch bản D1–D3 cần chạy lại khi đổi SDK |

**Điểm nối build.** Rà `package.json` gốc và từng workspace, `pnpm-workspace.yaml`, tsconfig paths/references, Jest mapper, Metro, Expo autolinking, Dockerfile server/perf và workflow. LMS mobile hiện resolve source bằng tsconfig và Metro ngoài workspace riêng. Kiểm tra bản cài tách biệt ở SDK-01 mới chứng minh được khả năng phân phối.

## Hợp đồng đối chiếu

OpenAPI được lấy tại `SwaggerModule.setup` từ server đã build, trước khi lắng nghe HTTP. 61 đường dẫn và 31 schema chung khớp hoàn toàn ở hai bản. Integration thêm 12 đường dẫn dưới `/v1/integration`. So sánh tài liệu theo từng nhánh, bỏ qua thứ tự key của object khi điều tra chênh lệch. Hash đổi là tín hiệu cần xem diff.

| Bản | Đường dẫn / operation / schema | SHA-256 của JSON UTF-8, thụt 2 dấu cách, không newline cuối |
|---|---|---|
| Standalone | 61 / 72 / 31 | `28bc7dd0488f90c4c57fc5fac41f40e189ea6be22d3bb435b03102abc168857c` |
| Integration | 73 / 84 / 39 | `5cd5ed8cd120a1351614ee65bf44546655b5d7b4a9440bad971df31b83fa1786` |

Với fixture `Máy thử` trong test client, thông điệp ký làm tròn timestamp thành `1700000000001`. Riêng dữ liệu hash v2 của LMS giữ nguyên `1700000000000.6`. SHA-256 hex của UTF-8 từ `serializeCheckInIntegrityInput` với cùng sessionId, nonce, device và location là `12614fd31fc525e457d9d5bd8cc401e0ecfff6c5216d7d659f38b5fb75d83df9`. Standalone gửi nonce cho Play Integrity. OpenAPI không thể phát hiện sự khác biệt này.

## Cách chạy lại

1. Trích xuất từng SHA vào thư mục trống. Cài bằng `pnpm install --offline --frozen-lockfile --ignore-scripts` nếu có cache, chạy `pnpm -C server exec prisma generate`. Cài riêng workspace `demo/lms` ở nhánh tích hợp.
2. Dùng DB thử sạch, đặt biến theo [CI](../.github/workflows/attendance.yml), thay URL, cổng và bí mật bằng cấu hình thử. Chạy migrate, build, typecheck và test theo đúng thứ tự workflow. Đặt khóa tích hợp thử riêng cho LMS. Giữ `INTEGRITY_MODE=off` cho mốc CI.
3. Trong tiến trình riêng, trỏ cả `DATABASE_URL` và `ANALYTICS_TEST_DATABASE_URL` đến cùng DB analytics thử đã migrate. Chạy `pnpm -C server test --runInBand --runTestsByPath test/analytics/postgres.spec.ts`. Kiểm tra không còn ca bỏ qua chưa giải thích.
4. Tại `demo/lms` chạy `deno task check`, `deno task test`, `pnpm -C lms-web build`, `pnpm -C mobile-client exec tsc --noEmit`. Chạy `pnpm -C packages/attendance-client typecheck` và `pnpm -C packages/attendance-client test` từ gốc với cùng bộ test bổ sung.
5. Để lưu OpenAPI từ thư mục server sau build, dùng tiến trình Node riêng với cấu hình thử như bước 2. Lệnh chỉ chặn bước xuất Swagger trong tiến trình đó.

```powershell
node -e "require('@nestjs/swagger').SwaggerModule.setup=(path,app,doc)=>{require('fs').writeFileSync('../openapi.json',JSON.stringify(doc,null,2));process.exit(0)};require('./dist/main.js')"
Get-FileHash ../openapi.json
```

## Phần còn thiếu trước khi xác nhận tương đương trên Android

- [ ] Chạy lại GPS thật, mock hệ điều hành, camera, QR, duyệt, đổi tài khoản và Play Integrity với đúng package name. Lưu bằng chứng đã ẩn thông tin nhạy cảm. Phân biệt mô phỏng phản hồi SDK và verdict thực từ Google.
- [ ] Đo cùng máy và mạng trước/sau khi đổi adapter. [Mốc tham khảo 16/12](fast-check-in-may-sach.md) ở Home với prefetch bật có p50 168,0 ms, p95 8.263,9 ms, 95 VALID và 5 ACTION_REQUIRED trên 100 lượt. Đây là số đo lịch sử.
- [ ] Lặp lại D1–D3 trên dữ liệu riêng, so sánh số lượt ghi, kết quả sau restart và điểm sau chốt cho từng người. Kiểm tra nâng cấp tại chỗ và quay lui khi có bản APK dùng SDK mới.
