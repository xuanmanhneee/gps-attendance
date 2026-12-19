# SDK-01 · Gói lõi dùng chung

Ngày 18/12/2026 · [Kế hoạch](sdk-diem-danh.md) · [Mốc so sánh](sdk-00.md)

## Dùng bản thử

Chạy tại gốc repo với Node 24, npm và pnpm 11.12.0. Lệnh kiểm thử tạo lại dist, đóng gói rồi cài vào thư mục tạm bên ngoài workspace.

```sh
pnpm test:sdk
```

Tệp cài là `packages/attendance-client/dist/gps-attendance-sdk-0.1.0-alpha.1.tgz`. Sao chép sang dự án ngoài và chạy `npm install ./gps-attendance-sdk-0.1.0-alpha.1.tgz`. Chưa phát hành registry.

| Lệnh | Tác dụng |
|---|---|
| `pnpm build:sdk` | Biên dịch JS, kiểu và chuẩn bị module Android |
| `pnpm dev:sdk` | Build lại khi sửa mã client, shared, SDK hoặc mã Android trong android/src |
| `pnpm pack:sdk` | Build sạch rồi sinh tệp nén |
| `pnpm -C packages/attendance-client clean` | Dọn dist, kể cả bản nén |

## Phạm vi API

| Entry point | Có thể dùng ngay | Còn lại |
|---|---|---|
| `@gps-attendance/sdk` hoặc `/core` | API cũ của createAttendanceClient, HTTP, contract, trạng thái và deviceProofMessage | Bên gọi truyền adapter nền tảng như trước |
| `@gps-attendance/sdk/mobile` | Core và getAttendanceKey() cho Android. Module native được đóng gói từ Standalone | GPS, định danh, ký và provider Play Integrity của app chuyển ở SDK-03 |
| `@gps-attendance/sdk/server` | createHttpClient, ApiError, mã lỗi và kiểu phản hồi | Gateway tích hợp và xác thực bằng API key thuộc SDK-04 |

Standalone và LMS vẫn dùng client cũ và module native cục bộ. Khi chuyển từng app, gỡ đăng ký module cục bộ cùng lúc cài SDK để tránh hai bản AttendanceKey. Không trộn hai nguồn HTTP trong một ứng dụng vì mỗi bản có lớp ApiError và đồng hồ serverNow riêng. Server NestJS hiện không import SDK nên không cần thêm Expo hay mã Android vào Docker.

## Bằng chứng kiểm thử

- Tệp bàn giao có SHA-256 `bc09ffc73996c6e96922daaf920e232426d821165899b565977bef1006f9fe0c`, đã qua kiểm thử cài độc lập 17/17. Tệp đã thử trên Node, Deno, Vite, Metro, Android và bộ fixture LMS có SHA-256 `16037ef294f160fff6cceb55739a99fc5ad9cf15caf2eda5185abced2b04120e`. Đã đối chiếu toàn bộ file sau giải nén. Chỉ khoảng trắng trong package.json thay đổi khi định dạng lại, nội dung JSON và mọi file còn lại khớp.
- [Kiểm thử gói](../packages/attendance-client/sdk/check-package.mjs) trong CI cài bằng npm offline, kiểm tra file, import server không có Expo, typecheck NodeNext và chạy lại cùng bộ fixture qua import công khai. API cũ và bản nén đều qua 17/17 test trên hai mốc nguồn. Mỗi bản nguồn thử được áp dụng thay đổi SDK-01 riêng, giữ lockfile và script đặc thù từng nhánh.
- Node 24.18.0 và Deno 2.9.8 chạy được core/server trong thư mục không có Expo. Vite 8.2.2 build được ứng dụng web thử. Metro xuất bundle Hermes. App thử dùng bộ khung Android của Standalone với application ID và khóa debug riêng, entry JS tối thiểu, không có module AttendanceKey cục bộ. Expo 54.0.37, React Native 0.81.5, JDK 17, Gradle 8.14.3 và Android SDK 36 build được APK debug arm64. Danh sách module Gradle sinh có đúng một AttendanceKeyModule.
- Deno LMS qua 19/19 test, build web và typecheck mobile đạt. Kiểm thử này không thay thế việc trình diễn với tài khoản trường thật.

## Hồi quy so với SDK-00

| Hạng mục | Standalone 620d425 + SDK-01 | Integration dfaaeb7 + SDK-01 |
|---|---:|---:|
| Cài từ lockfile, build và typecheck | Đạt | Đạt |
| Server, gồm 9 ca analytics chạy riêng | 384/384 | 409/409 |
| E2E với PostgreSQL và Redis thử | 3/3 | 3/3 |
| Dashboard Standalone | 128/128 | 130/130 |
| Token mobile Standalone | 1/1 | 1/1 |
| Client cũ và client từ gói chuẩn | 17/17 mỗi lượt | 17/17 mỗi lượt |
| OpenAPI so với SHA tương ứng của SDK-00 | Khớp từng byte | Khớp từng byte |
| Metro Android của app hiện tại | Standalone đạt, một AttendanceKey | LMS đạt, một AttendanceKey |

Chạy lại checklist SDK-00 trên hai bản trích xuất với thay đổi SDK-01. Để kiểm tra cùng tệp ở nhánh tích hợp, sau khi chạy `pnpm test:sdk` thay tệp nén trong dist của bản thử bằng tệp chuẩn rồi chạy `pnpm -C packages/attendance-client test:packed`. Lệnh này không build lại.

**Giới hạn.** Build trực tiếp từ nhánh LMS có thêm serializer Integrity v2 và mã lỗi tích hợp trong các file shared nội bộ nên hash khác. Dùng một tệp chuẩn từ Standalone cho đợt thử này. Trước khi chuyển adapter, SDK-02 phải bảo toàn hai cách xác minh. Chưa cài APK lên máy thật, đo GPS hoặc xác minh Play Integrity qua Google trong SDK-01.
