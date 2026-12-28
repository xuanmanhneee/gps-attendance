# Báo cáo Rà soát & Gia cố Bảo mật (`2026-12-28`)

> Dựa trên kiểm tra trực tiếp mã nguồn, cấu hình compose/Debezium và danh sách file tracked trong Git.

## 1. Các cơ chế đã làm tốt (xác nhận từ mã nguồn)
| Hạng mục | Bằng chứng trong repo |
|---|---|
| **Chống giả mạo thiết bị & replay** | `attendance-check-in.service.ts`: kiểm tra `DeviceAttestationService` (Play Integrity / App Attest), challenge nonce, **`consumeAssertionCounter()`** chống replay trên iOS, chặn `DEVICE_ROOTED` / `EMULATOR_DETECTED`. |
| **QR động ký HMAC** | `dynamic-qr.service.ts`: chuẩn `HS256`, `timingSafeEqual`, nonce xác định theo `(sessionId, iat)`, yêu cầu `ATTENDANCE_QR_SECRET >= 32 bytes`. |
| **JWT & Refresh Token** | `auth.service.ts`: Access Token `15m`, Refresh Token `14d` xoay vòng (**rotation**), **phát hiện reuse và thu hồi cả family** (`REFRESH_TOKEN_REUSE_DETECTED`), blacklist Redis `jti`. |
| **Cookie Admin & CSRF** | `admin-auth-cookie.ts`: `HttpOnly`, `SameSite=Lax`, `Secure` (prod), double-submit CSRF so sánh bằng `timingSafeEqual`. |
| **Kiểm soát BOLA/IDOR** | `attendance-record.controller.ts`: `RolesGuard` + `CourseScopeGuard` + kiểm tra chủ sở hữu `getBySessionAndUser` cho `participant`. |
| **Config & Secrets trong Git** | `production-security-config.ts`: bắt buộc HTTPS-only `CORS_ORIGIN`, `TRUSTED_PROXY_CIDRS`, cấm `LOAD_TEST_MODE` / `ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS` ở production. `git ls-files` **không** có file `.env` thật; `attendance-outbox.json` dùng placeholder `${PG_CDC_PASSWORD}`. |
| **Input Validation & Proxy** | `main.ts`: `ValidationPipe({ whitelist: true, enableImplicitConversion: false })`, `coerceTypes: false`, `trustProxy` chỉ tin CIDR cấu hình sẵn. |
| **Login Rate-limit phân tán** | `device-rate-limit.guard.ts`: dùng Redis chung toàn cụm theo `login:account_ip` (`10/60s`), `device` (`30/60s`), `ip` NAT-safe (`>= 600/60s`). |

## 2. Lỗ hổng / điểm yếu vừa phát hiện & ĐÃ SỬA ngay
1. **Thiếu HTTP Security Headers (Helmet-equivalent) trên Fastify** (`server/attendance/src/main.ts`):
   - Đã gắn hook `onSend` thêm `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-DNS-Prefetch-Control: off`, `Permissions-Policy: camera=(), microphone=(), geolocation=()` và `Strict-Transport-Security: max-age=31536000; includeSubDomains` (production).
2. **Swagger `/api-docs` mở công khai cả ở production** (`server/attendance/src/main.ts`):
   - Đã tắt mặc định khi `NODE_ENV === 'production'` (chỉ bật lại nếu đặt tường minh `ENABLE_SWAGGER=true`).
3. **Chưa khóa cứng thuật toán JWT `HS256` khi ký & xác thực** (`jwt.strategy.ts`, `auth.service.ts`):
   - Đã thêm `algorithms: ['HS256']` ở `JwtStrategy`, `AuthService.refresh()`, `AuthService.verifyForLogout()` và `algorithm: 'HS256'` ở `AuthService.issueTokens()` để triệt tiêu nguy cơ `alg: none` / algorithm confusion.
4. **Chưa chặn dùng trùng `JWT_SECRET === REFRESH_TOKEN_SECRET` ở production** (`production-security-config.ts`):
   - Đã thêm kiểm tra tách biệt 2 secret kèm unit test hồi quy (`production-security-config.spec.ts`).

## 3. Đã gia cố bổ sung trong đợt 2 (`2026-12-28`)
- **Rate-limit phân tán cho `password-reset`:** gỡ `@Throttle` in-memory khỏi `server/attendance/src/auth/controllers/password-reset.controller.ts` và gắn `DeviceRateLimitGuard` dùng Redis chung toàn cụm (`login:account_ip`, `deviceId`, NAT-safe `ip`).
- **Phát hiện di chuyển bất thường (teleport / impossible travel):** thêm `'IMPOSSIBLE_TRAVEL'` vào `packages/shared/src/types/attendance/attendance-check-in.types.ts` và kiểm tra trong `attendance-check-in.service.ts` dựa trên cache Redis `attendance:last-location:<userId>` (TTL `24h`, **0 query PostgreSQL**); khi khoảng cách `> 1.000m` và vận tốc `> 120 m/s` (`~432 km/h`) sẽ hạ trạng thái xuống `REVIEW` kèm reason `IMPOSSIBLE_TRAVEL`.
- **Template hạ tầng Production:**
  - `infra/docker/postgres/init-security.sql`: phân quyền least-privilege `gps_app_user` + `debezium` (chỉ `REPLICATION` + `SELECT public.outbox_events`), `REVOKE UPDATE, DELETE, TRUNCATE` trên `audit_logs`, `attendance_history_events`, `device_integrity_checks` (append-only).
  - `infra/docker/redis/redis.prod.conf`: `protected-mode yes`, `appendonly yes`, `maxmemory-policy noeviction`, `rename-command` vô hiệu hóa `FLUSHALL`, `FLUSHDB`, `CONFIG`, `DEBUG`, `KEYS`, `MODULE`, `SHUTDOWN`.
  - `infra/docker/compose/docker-compose.kafka.prod.yml`: bổ sung chỉ dẫn `SASL_SSL` / `SCRAM-SHA-512` + TLS và không expose cổng REST API `:8083` của Debezium ra host.
- **CI Security Gate:** thêm `.github/workflows/security-checks.yml` chạy `pnpm audit --prod --audit-level=moderate` và `gitleaks/gitleaks-action@v2` (PR, push `main`, và cron hàng tuần).

## 4. Hạng mục còn lại khi go-live Production thật
- **Giảm TTL QR động** *(tùy chọn)*: hiện `ROTATION_SECONDS = 30` trong `dynamic-qr.service.ts`; cân nhắc `10–15s` tùy độ trễ camera/mạng phòng học.
- **Kích hoạt thực tế TLS/SASL trên 3 host Linux:** cấp chứng chỉ TLS, JAAS config `SCRAM-SHA-512` cho Kafka/Debezium, truyền `$REDIS_PASSWORD` và `sslmode=require` cho PostgreSQL (các file template đã sẵn sàng).
- **Kiểm tra định kỳ trong CI:** theo dõi kết quả `.github/workflows/security-checks.yml` (gitleaks + `pnpm audit`) trên GitHub Actions khi push PR.
