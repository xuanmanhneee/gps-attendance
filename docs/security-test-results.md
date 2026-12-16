# Báo cáo kiểm thử bảo mật GPS Attendance

**Ngày:** 2026-12-16  
**Phạm vi:** Kiểm thử tự động cục bộ và rà soát mã nguồn; không kiểm thử xâm nhập hệ thống bên thứ ba.

## Tóm tắt

Đã chạy 4 nhóm unit test backend: **11 test suites, 79 tests đều đạt**. Kết quả này xác nhận một số quy tắc ở mức logic, nhưng không thay thế kiểm thử HTTP end-to-end, Google Cloud thật, Google Play hoặc thiết bị Android.

| Giai đoạn | Phạm vi chạy | Kết quả |
|---|---|---|
| 1. OAuth/JWT | `auth.service.spec.ts`, `jwt.strategy.spec.ts` | 2 suites, 19 tests đạt |
| 2. Device attestation/nonce | `device-attestation.service.spec.ts`, `attestation-environment.validator.spec.ts`, `device-attestation-challenge.service.spec.ts` | 3 suites, 14 tests đạt |
| 3. GPS/geofence | `attendance-validation.service.spec.ts`, `location.check.spec.ts`, `location-timestamp.check.spec.ts` | 3 suites, 20 tests đạt |
| 4. RBAC/check-in/replay | `roles.guard.spec.ts`, `attendance-check-in.service.device-trust.spec.ts`, `attendance-check-in.dto.spec.ts` | 3 suites, 26 tests đạt |

## Kết quả từng case

| Mã | Kết quả thực tế | Trạng thái |
|---|---|---|
| TC-01 — Google login hợp lệ | Unit tests xác nhận ID token/email verified được kiểm tra, tài khoản phải khớp duy nhất với hồ sơ hiện có và role được phép. Chưa đăng nhập OAuth trên điện thoại. | Đạt unit; cần test thiết bị |
| TC-02 — JWT bị sửa chữ ký | Chưa gửi request HTTP với token giả/sửa chữ ký. `jwt.strategy.spec.ts` kiểm tra blacklist/revocation, không chứng minh mã HTTP 401 cho chữ ký sai. | Chưa chạy E2E |
| TC-03 — Play Integrity từ Play Internal Testing | Test mô phỏng phản hồi Google hợp lệ và nonce sai. Chưa kiểm tra trên Google Play/thiết bị thật. Backend có `GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME`, nhưng thiếu `GOOGLE_APPLICATION_CREDENTIALS_JSON` trong `.env`; chưa thể xác minh token thật. | Chưa chạy live |
| TC-04 — APK sideload/emulator/root | Chưa có thiết bị hoặc verdict thực tế. Test tự động xác nhận backend không tin JSON do client tự khai là verdict Integrity khi provider chưa cấu hình. | Chưa chạy thiết bị |
| TC-05 — Mock GPS | Unit test xác nhận payload `isMockLocation: true` bị từ chối. Chưa bật ứng dụng Fake GPS trên điện thoại. | Đạt unit; cần test thiết bị |
| TC-06 — Ngoài geofence | Unit tests xác nhận phân loại ngoài bán kính và kiểm tra ranh giới/sai số GPS. Chưa gửi check-in HTTP trên thiết bị ở vị trí ngoài vùng. | Đạt unit; cần test thiết bị |
| TC-07 — RBAC và replay | Guard từ chối role không phù hợp; controller check-in dùng `userId` từ JWT. Challenge gắn với user/session/device và được consume nguyên tử một lần trong test. Chưa xác minh HTTP 403 hoặc replay qua server đang chạy. | Đạt unit; cần test E2E |

## Lưu ý bảo mật

1. **Giới hạn miền email:** Luồng Google kiểm tra audience, `email_verified`, hồ sơ email duy nhất, trạng thái account và role. Mã hiện tại không áp đặt allowlist miền `@dlu.edu.vn`; Gmail ngoài miền vẫn có thể đăng nhập nếu khớp một account đang hoạt động và role được phép. Danh sách Test users của Google OAuth chỉ giới hạn người dùng theo chế độ consent screen, không thay thế kiểm tra miền ở backend.
2. **Ngoại lệ thiết bị tin cậy:** Test hiện có xác nhận thiết bị được admin đánh dấu `TRUSTED` có thể được duyệt với lý do `DEVICE_ATTESTATION_WAIVED_BY_ADMIN`, kể cả khi challenge không consume được. Vì vậy yêu cầu “mọi nonce replay đều bị chặn” cần ghi rõ ngoại lệ này hoặc thay đổi chính sách.
3. **Giới hạn mock-location:** Backend từ chối cờ `isMockLocation` được gửi trong payload. Cờ này do client cung cấp; kiểm thử unit không chứng minh thiết bị đã root/ứng dụng bị sửa không thể giả mạo giá trị. Play Integrity cũng không tự chứng minh tọa độ GPS là vị trí vật lý thật.
4. **API Google Cloud:** Trạng thái bật `playintegrity.googleapis.com` trên project `748333128982` chưa được xác minh trong lần kiểm thử này.

## Các bước cần hoàn tất ngoài môi trường unit test

- Cấu hình service-account JSON an toàn cho backend và xác nhận quyền giải mã Play Integrity; không đưa private key vào mã nguồn hoặc báo cáo.
- Xác minh API Play Integrity đang bật trong đúng Google Cloud project.
- Chạy TC-01/02/07 qua ứng dụng và API staging với tài khoản thử nghiệm; không dùng dữ liệu production.
- Chạy TC-03/04/05/06 trên thiết bị Android thử nghiệm và bản cài phù hợp; ghi lại verdict/HTTP status đã loại bỏ token, email và dữ liệu định danh.

## Tệp kiểm thử liên quan

- [Google OAuth và refresh token](../server/attendance/src/auth/auth.service.spec.ts)
- [JWT strategy](../server/attendance/src/auth/strategies/jwt.strategy.spec.ts)
- [Roles guard](../server/attendance/src/auth/guards/roles.guard.spec.ts)
- [Play Integrity verifier](../server/attendance/src/common/device-attestation/device-attestation.service.spec.ts)
- [Attestation challenge](../server/attendance/src/attendance-check-in/device-attestation-challenge.service.spec.ts)
- [Geofence và mock location](../server/attendance/src/attendance-validation/attendance-validation.service.spec.ts)
