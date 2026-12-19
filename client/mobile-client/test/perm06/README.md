# SDK-06 trên Android qua USB

Ứng dụng thử thay toàn bộ giao diện bằng một ca điểm danh tự chạy. Chỉ dùng với DB và Redis tạm. APK dùng cùng package với ứng dụng chính, có tài khoản demo và bật HTTP cho bản thử. Không phân phối APK này.

1. Chạy API v2 trên 127.0.0.1:59106 với seed participant01 và organizer01, nguồn 1, INTEGRITY_MODE=play và PLAY_INTEGRITY_POLICY=sideload. Cấu hình chứng chỉ được phép trên server và EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER cho mobile. Giữ khóa dịch vụ trên server.
2. Từ gốc repo, build SDK rồi cài gói vừa đóng bằng `npm install --prefix client/mobile-client/test/perm06 --no-save --no-package-lock --ignore-scripts --legacy-peer-deps ./packages/attendance-client/dist/gps-attendance-sdk-0.1.0-alpha.1.tgz`.
3. Trong PowerShell tại client/mobile-client/android, chạy trong một phiên shell riêng. Trên Windows nên dùng đường dẫn checkout ngắn để tránh giới hạn đường dẫn của Ninja.

```powershell
$env:ENTRY_FILE='test/perm06/smoke.js'
$env:NODE_ENV='production'
$env:EXPO_PUBLIC_MOCK_INTEGRITY='false'
./gradlew.bat -I ../test/perm06/usb.gradle :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
adb reverse tcp:59106 tcp:59106
```

4. Sao lưu APK đang cài và kiểm tra cùng chữ ký bằng apksigner trước khi cập nhật bằng `adb install -r app/build/outputs/apk/release/app-release.apk`. Mở ứng dụng, cấp quyền vị trí chính xác. Kiểm tra VALID, audit chứng chỉ và challenge, sau khi chốt phải có đúng một bản ghi present và buffer trống.
5. Khôi phục APK đã sao lưu bằng `adb install -r`, đối chiếu SHA-256, chạy `adb reverse --remove tcp:59106` và dọn dữ liệu tạm chứa GPS. Dọn dependency cài riêng ở bước 2 và build lại ứng dụng chính trong shell mới, không dùng usb.gradle.
