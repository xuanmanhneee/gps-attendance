# @gps-attendance/sdk

Cài bản thử bằng `npm install ./gps-attendance-sdk-0.1.0-alpha.1.tgz`.

- `@gps-attendance/sdk/core` cung cấp `createAttendanceClient(http, platform)`, HTTP, contract, trạng thái và nội dung ký. App cấp adapter GPS, thiết bị và Integrity.
- `@gps-attendance/sdk/server` cung cấp createIntegrationClient({baseUrl,apiKey,fetch}) với syncUnits, syncUsers, syncTags, createSession, session, records, cancel, analytics và mobile. Chỉ dùng HTTPS. Backend xác thực phiên và truyền Delegation mới cho từng request.
- `@gps-attendance/sdk/mobile` bổ sung createPartnerMobileClient(host, platform) và `getAttendanceKey()` cho Expo Android. Dùng Expo 54.0.37 và React Native 0.81.5. Bỏ đăng ký bản AttendanceKey cục bộ nếu có, sau đó build lại app Android. Expo Go không có module này.

Giữ khóa tích hợp ở backend. Chỉ dùng API token của người dùng trên mobile.

## Phân quyền v2

Backend tính quyền từ phiên của người dùng cho từng request. Ví dụ sau kiểm tra cấu trúc trước khi gửi.

```ts
import { isDelegation, type Delegation } from '@gps-attendance/sdk/server';

const delegation: Delegation = {
  subject: 'U01',
  grants: [{ permission: 'session.read', scope: 'assigned', sessionId: 'S01' }],
};
if (!isDelegation(delegation)) throw new Error('Ủy quyền không hợp lệ');
```

`PermissionScopes` liệt kê các cặp hợp lệ. Scope `unit` cần unitId, `assigned` cần sessionId, `own` và `all` không nhận ID đích. `MachinePermissions` dành riêng cho đồng bộ. Không chuyển role, nguồn hoặc quyền do app khai báo.

Hợp đồng đích dùng HTTPS với khóa riêng từng kết nối và header `X-Attendance-Delegation` cho thao tác thay mặt người dùng. Bản này chỉ xuất kiểu và hàm kiểm tra cấu trúc. SDK-04 sẽ nối HTTP v2. Server vẫn phải kiểm tra danh tính, giới hạn kết nối và quan hệ với tài nguyên. Không retry 401/403 bằng quyền máy chủ.
