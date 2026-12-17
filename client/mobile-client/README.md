# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Điểm danh có chữ ký

Dùng native build với module Expo cục bộ `modules/attendance-key`. Chạy
`pnpm.cmd --filter @gps-attendance/mobile-client exec expo run:android` cho Android hoặc
`pnpm --filter @gps-attendance/mobile-client exec expo run:ios --device` trên macOS cho iPhone.
Expo Go và web không có module ký. iOS cần thiết bị có Secure Enclave.
Khi sửa mã native, hãy build lại ứng dụng.

Áp dụng migration `20261215010000_device_key_tofu` và cập nhật app cùng server.
Máy cũ chưa có khóa sẽ cần duyệt lại. Thiết bị bị chặn giữ nguyên trạng thái.
Xem [giao thức đăng ký và ký điểm danh](../../docs/api.md#đăng-ký-khóa-thiết-bị).

### Thử Device Trust cùng Play Integrity trên Android

Chọn cấu hình trước khi build. Expo nhúng các biến `EXPO_PUBLIC_*` vào ứng dụng.

| Mục | APK mock | APK dùng Google Play Integrity |
| --- | --- | --- |
| `server/.env` | `INTEGRITY_MODE=mock` (chỉ dev) | `INTEGRITY_MODE=play` |
| `client/mobile-client/.env` | `EXPO_PUBLIC_MOCK_INTEGRITY=true` | `EXPO_PUBLIC_MOCK_INTEGRITY=false` và `EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER` |
| Chữ ký Android Keystore | Thật | Thật |
| Xác minh Google | Mô phỏng | [Cấu hình Google và khóa server](../../docs/api.md#challenge-và-xác-minh-integrity) |

Với APK dùng Google Play Integrity, chọn `PLAY_INTEGRITY_POLICY=sideload` trên
server dev/test để cài trực tiếp và đặt `PLAY_INTEGRITY_CERT_SHA256` theo chứng chỉ
ký APK. Dùng `strict` cho bản cài qua Google Play. Đổi chính sách chỉ cần
khởi động lại server.

Trong `client/mobile-client/.env`, đặt `ANDROID_PACKAGE=com.nhom09.gpsattendance`
khớp với `GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME` trên server. Nếu đổi mã ứng dụng,
hãy tạo lại project Android bằng Expo prebuild rồi build lại APK.
Đặt `EXPO_PUBLIC_API_URL` bằng URL HTTPS của tunnel trước khi build.
Từ thư mục gốc, khi Docker Desktop đã chạy và `DATABASE_URL` trỏ đến DB test:

```powershell
# Nếu đã có hai container standalone, dùng docker start để giữ cấu hình cổng.
docker compose -p gps-attendance-standalone -f docker-compose.yml up -d postgres redis
pnpm.cmd -C server exec prisma migrate status
# Kiểm tra các migration đang chờ trước khi áp dụng.
pnpm.cmd -C server exec prisma migrate deploy
pnpm.cmd -C server exec prisma generate
pnpm.cmd dev:attendance
```

Mở terminal khác, đặt `VITE_API_BASE_URL=https://gps-api.imxuanmanh.io.vn` trong `client/admin-dashboard/.env` rồi chạy
`pnpm.cmd dev:admin`. Đăng nhập participant trên máy mới, cấp GPS chính xác
và điểm danh trong bán kính. Kiểm tra lý do `DEVICE_UNVERIFIED` trên dashboard,
chọn **Duyệt có mặt** và **Tin tưởng thiết bị**. Mở phiên thứ hai, điểm danh
lại bằng cùng tài khoản và máy. Nếu các kiểm tra khác đạt, lượt này tự ghi nhận.
Nếu còn `INTEGRITY_UNAVAILABLE` thì chưa xác minh được token. Gỡ app có thể
làm mất khóa và phải duyệt lại thiết bị.

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
