# Checklist nghiệm thu Device Attestation trên staging

Checklist này xác nhận cấu hình provider và luồng attestation thật trên thiết bị. Lệnh kiểm tra môi trường chỉ xác thực sự hiện diện/định dạng; nó không gọi Google hoặc Apple và không thay thế kiểm thử thiết bị.

## 1. Chuẩn bị staging an toàn

- Dùng package/bundle ID staging đã đăng ký với provider tương ứng.
- Đặt `NODE_ENV=production` hoặc cấu hình staging tương đương; bảo đảm `LOAD_TEST_MODE=false` và `ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS=false`.
- Đưa credentials vào secret manager của nền tảng triển khai. Không commit credentials, ghi token/assertion vào log, hoặc đưa private key vào biến `EXPO_PUBLIC_*`.
- Triển khai phiên bản mobile native đã build phù hợp. Expo Go không chứa module native Play Integrity/App Attest và không dùng để nghiệm thu attestation phần cứng.

## 2. Android — Google Play Integrity

### Cấu hình

- Trong Google Play Console, liên kết ứng dụng staging với đúng Google Cloud project và bật Play Integrity API.
- Tạo service account tối thiểu quyền cần thiết để gọi API decode token; cấp quyền cho project/ứng dụng theo quy trình Google Play.
- Cấu hình backend:
  - `GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME`: package ID của bản staging.
  - `GOOGLE_APPLICATION_CREDENTIALS_JSON`: JSON service-account inline (tương thích cũ).
  - Hoặc `GOOGLE_APPLICATION_CREDENTIALS`: đường dẫn file JSON. Khi chạy Docker Compose, đặt thư mục credential dưới `./secrets/`, mount read-only tại `/app/secrets/`, ví dụ `/app/secrets/google-service-account.json`.
  - Không commit service-account JSON hoặc private key; thư mục `secrets/` đã được Git ignore.
- Cấu hình `EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER` trong môi trường build mobile bằng **project number** của cùng Google Cloud project. Đây là giá trị public, không phải secret; không nhầm với project ID.
- Xác nhận package ID, chữ ký ứng dụng, Cloud project và Play Console app đều trỏ tới cùng ứng dụng staging.

### Kiểm tra cấu hình backend

Chạy từ thư mục gốc repo trong môi trường staging đã nạp secrets:

```powershell
pnpm --filter @gps-attendance/attendance verify:attestation-env
```

Kết quả thành công chỉ có nghĩa là các biến và định dạng PEM/JSON hợp lệ. Lệnh không in nội dung credentials và không xác nhận API permission, quota, kết nối provider hay token thật.

### Kiểm thử thiết bị thật

1. Cài ứng dụng staging được phân phối qua Google Play Internal testing (không dùng Expo Go; tránh sideload nếu cần verdict `PLAY_RECOGNIZED`).
2. Dùng thiết bị Android vật lý có Google Play services cập nhật và tài khoản được thêm vào track thử nghiệm.
3. Mở phiên điểm danh, yêu cầu challenge rồi check-in GPS/QR để client tạo Play Integrity token gắn với challenge.
4. Xác nhận backend trả kết quả hợp lệ với verdict `PLAY_INTEGRITY_VERIFIED`; kiểm tra attempt/integrity audit record chỉ chứa verdict và metadata cần thiết.
5. Gửi lại token/challenge cũ hoặc dùng challenge khác; xác nhận request bị từ chối do freshness/nonce mismatch.
6. Ghi lại model thiết bị, Android version, version/build ứng dụng, thời điểm kiểm thử, request ID, verdict và kết quả. Không lưu raw token hoặc service-account key.

## 3. iOS — Apple App Attest

### Cấu hình

- Bật capability **App Attest** cho App ID trong Apple Developer portal và xác nhận entitlement nằm trong provisioning profile/bản build.
- Cấu hình backend:
  - `APPLE_APP_ATTEST_APP_ID` theo dạng `TEAM_ID.bundle_id`, khớp App ID/entitlement của bản staging.
  - `APPLE_APP_ATTEST_ROOT_CA_PEM` bằng Apple App Attest Root CA PEM lấy từ nguồn Apple chính thức; có thể truyền newline dạng `\n`.
  - `APPLE_APP_ATTEST_ENVIRONMENT` khớp môi trường ký và AAGUID của bản app (`development` hoặc `production`).
- Dùng thiết bị iOS vật lý tương thích App Attest/Secure Enclave và build native có entitlement; Expo Go không hỗ trợ luồng này.

### Kiểm tra cấu hình backend

Chạy cùng lệnh `verify:attestation-env` ở phần Android. Kết quả kiểm tra Apple xác nhận App ID có định dạng phù hợp và root PEM là chứng chỉ CA tự ký còn hạn; không xác nhận chứng chỉ đó là đúng Apple App Attest Root CA nếu chưa đối chiếu fingerprint với nguồn tin cậy của Apple.

### Kiểm thử thiết bị thật

1. Cài build staging đã ký lên thiết bị iOS vật lý.
2. Lần đầu, đăng ký App Attest key; xác nhận server chấp nhận attestation object, nonce, app ID và certificate chain tới root đã cấu hình.
3. Thực hiện check-in kế tiếp; xác nhận assertion được ký bởi key đã đăng ký và counter tăng đơn điệu.
4. Thử assertion bị phát lại hoặc challenge sai; xác nhận bị từ chối.
5. Lặp lại trên đúng cấu hình `development`/`production` dự kiến phát hành; lưu phiên bản iOS/app, request ID, verdict và kết quả, không lưu raw attestation object/assertion.

## 4. Điều kiện nghiệm thu

- [ ] Lệnh `verify:attestation-env` thành công trên staging mà không in secret.
- [ ] Android thiết bị thật tạo token mới và backend xác minh thành công qua Google Play Integrity.
- [ ] iOS thiết bị thật đăng ký key và xác minh assertion qua App Attest.
- [ ] Replay, nonce sai, token cũ hoặc proof thiếu bị từ chối.
- [ ] Không dùng test/load-test token, Expo Go demo bypass hoặc mock provider trong kết quả nghiệm thu.
- [ ] Bằng chứng nghiệm thu gồm thời điểm, build, thiết bị, request ID và verdict; không có token, assertion hay private key.
