# Phase 2 - Bảo mật và Authentication

## Đã triển khai

- Access token dùng `JWT_SECRET`, thời hạn lấy từ `EXPIRES_IN`.
- Refresh token dùng `REFRESH_TOKEN_SECRET`, thời hạn lấy từ
  `REFRESH_TOKEN_EXPIRES_IN`.
- Login trả về cả access token và refresh token.
- Mỗi refresh token có một `RefreshSession` riêng, lưu hash/JTI và nhóm token (`familyId`).
- Refresh xoay vòng nguyên tử trong `UnitOfWork`, liên kết token cũ qua
  `replacedBySessionId`; phát hiện replay sẽ thu hồi cả nhóm và blacklist JTI.
- Logout thu hồi nhóm refresh session, đồng thời blacklist access/refresh token
  và JTI tương ứng trên Redis.
- Có endpoint refresh:
  - `POST /v0/user/auth/refresh`
  - `POST /v0/admin/auth/refresh`
- Các endpoint refresh chỉ chấp nhận role tương ứng với cổng user/admin.
- Admin web lưu refresh token trong `sessionStorage` khi không bật ghi nhớ; mobile
  giữ token trong bộ nhớ phiên hiện tại để gửi khi logout.
- Login giới hạn 5 request/phút.
- Check-in giới hạn 3 request/phút.
- Student chỉ được:
  - xem session đã được phân bổ qua `/v0/attendance-sessions/mine`
  - check-in session được phân bổ
  - xem lịch sử của chính mình
- Lecturer chỉ xem danh sách session do mình tạo; admin xem toàn bộ.
- Các route quản trị user/session được bảo vệ bằng `RolesGuard`.
- Mobile dùng Expo SecureStore cho access token, refresh token và session data.
- Password plaintext fallback đã bị loại bỏ.
- Seed password lấy từ biến môi trường `SEED_*_PASSWORD`.
- Login lỗi dùng thông báo chung `Invalid credentials`.

## Biến môi trường backend

```env
JWT_SECRET=...
EXPIRES_IN=15m
REFRESH_TOKEN_SECRET=...
REFRESH_TOKEN_EXPIRES_IN=14d
```

Không commit giá trị secret thật vào repository. File `.env.example` chỉ là
template cho development.

## Việc còn lại

1. Mở rộng test RBAC/data isolation cho toàn bộ route của participant, organizer
   và admin.
2. Thêm validation environment khi server khởi động.

Migration `20261203000000_refresh_session_rotation` cần được chạy ở môi trường
đích trước khi triển khai phiên bản backend mới.