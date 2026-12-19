# Quyền trực tiếp trong Attendance v2

## Standalone

JWT xác định User. Server đọc lại quyền lưu trong user_permissions ở mỗi request. POST /v2/accounts nhận login là dashboard.login hoặc mobile.login và cấp thêm user.read/own. Trong Quản lý → Quyền người dùng, chọn người, quyền đăng nhập và từng thao tác theo phạm vi. Quyền assigned cần cả phân công còn hiệu lực. Thay đổi có audit trong cùng giao dịch. Không sửa chính mình hay tài khoản quản trị gốc.

| API nội bộ dùng JWT | Quyền | Dữ liệu |
|---|---|---|
| GET /v2/admin/permissions | permission.read | Người dùng, quyền, đơn vị, phiên và phân công |
| PUT /v2/admin/permissions/:userId | permission.manage | `{"permissions":["mobile.login"],"grants":[{"permission":"user.read","scope":"own"}]}` thay toàn bộ |
| PUT /v2/admin/permissions/assignments/:sessionId/:userId | permission.assign | `{"assigned":true}` hoặc false |

## Đăng ký học sinh qua S2S

Backend gọi qua HTTPS với x-api-key, không kèm JWT hay header ủy quyền cho thao tác máy. Đồng bộ đơn vị trước, sau đó PUT /v2/integration/users với `{"users":[{"code":"P01","fullname":"Minh","unitCode":"D01"}]}`. Đồng bộ lại hồ sơ giữ nguyên quyền.

- PUT /v2/integration/users/P01/permissions cần integration.permissions.write. Gửi `{"mode":"replace","grants":[{"permission":"session.mine","scope":"own"}]}`. Dùng grant để thêm, revoke để gỡ, replace với mảng rỗng để xóa hết. Tối đa 100 mục duy nhất.
- GET cùng URL cần integration.permissions.read. Đối chiếu data.code, data.userId và data.grants. Các quyền phải thuộc danh mục shared và giới hạn nguồn.
- Khi gọi nghiệp vụ, backend lấy mã từ phiên đăng nhập và gửi X-Attendance-Delegation với `{"subject":"P01"}`. Attendance tra (sourceId, code), kiểm tra trạng thái và quyền trong DB theo giới hạn hiện tại. Header có thêm grants chỉ được thu hẹp quyền.

Mỗi nguồn dùng một instance API và worker với cùng ATTENDANCE_SOURCE_ID, pool PostgreSQL và tiền tố Redis riêng. Có thể dùng chung cụm PostgreSQL và Redis. Khóa của nguồn khác không hợp lệ trên instance này. Không cho client chọn nguồn. Dùng HTTPS và đặt TRUST_PROXY đúng địa chỉ proxy tin cậy. Chặn truy cập trực tiếp cổng ứng dụng từ Internet. Không ghi x-api-key, Authorization, X-Attendance-Delegation hoặc request body vào access log.

Dùng tài khoản vận hành database sau migration để đăng ký nguồn. Ví dụ sau cấp quyền đồng bộ tối thiểu và cho phép tạo phiên cá nhân, đọc kết quả, xem lịch và tự điểm danh.

```sql
INSERT INTO attendance_sources(code,machine_permissions,delegation_limits)
VALUES ('school-a', ARRAY['integration.units.sync','integration.users.sync','integration.permissions.read','integration.permissions.write'],
 '[{"permission":"session.create","scope":"own"},
   {"permission":"session.read","scope":"own"},
   {"permission":"record.read","scope":"own"},
   {"permission":"session.mine","scope":"own"},
   {"permission":"attendance.checkin","scope":"own"},
   {"permission":"user.read","scope":"own"}]'::jsonb)
RETURNING id;
```

Dùng id vừa trả về làm ATTENDANCE_SOURCE_ID. Tại thư mục server, đặt DATABASE_URL của tài khoản vận hành và chạy lệnh sau với đường dẫn tệp mới trong thư mục riêng được giới hạn truy cập. Trên Windows, cấu hình ACL thư mục trước khi chạy.

```sh
node scripts/integration-key.mjs issue school-a /run/secrets/school-a-v1
```

Lệnh chỉ in UUID của khóa và ID nguồn. Chuyển bí mật vào kho bí mật của backend đối tác rồi loại bỏ tệp tạm. Attendance lưu SHA-256. Khi xoay khóa, cấp tệp mới, chuyển backend sang khóa mới rồi chạy `node scripts/integration-key.mjs revoke school-a UUID_CU`. Đặt active=false ở attendance_sources để ngắt toàn bộ nguồn. Mỗi request kiểm tra khóa và giới hạn hiện hành. Log phân biệt connectionId, sourceId và subject.

## Dùng cùng SDK

Xem [kết quả nghiệm thu](../../plans/perm-06.md). Chạy `pnpm test:sdk` ở gốc repo. Đặt SDK_TEST_DENO=1 để thử luôn Deno. Cài cùng tệp .tgz bằng npm install trong backend Node hoặc dự án dùng node_modules cho Deno. Xem [LMS](../../packages/attendance-client/sdk/examples/lms.ts) và [HRM](../../packages/attendance-client/sdk/examples/hrm.mjs). Backend xác thực người dùng, kiểm tra lớp hoặc ca làm và tính lại quyền trên từng yêu cầu. Không sao chép header từ app. Không lưu khóa trong ứng dụng.

```ts
import { createIntegrationClient } from '@gps-attendance/sdk/server';
const api = createIntegrationClient({ baseUrl, apiKey, fetch });
await api.syncUnits([{externalCode:'D01',name:'Lớp A'}]);
await api.syncUsers([{code:'O01',fullname:'An',unitCode:'D01'},{code:'P01',fullname:'Minh',unitCode:'D01'}]);
await api.updatePermissions('P01', [
 {permission:'user.read',scope:'own'},
 {permission:'session.mine',scope:'own'},
 {permission:'attendance.checkin',scope:'own'}
]);
const student = await api.getPermissions('P01');
const actor = {subject:'O01'};
await api.updatePermissions('O01', [
 {permission:'session.create',scope:'own'},
 {permission:'session.read',scope:'own'},
 {permission:'record.read',scope:'own'}
]);
await api.createSession(actor,{externalId:'S01',title:'Buổi 1',openAt,closeAt,latitude,longitude,radius:50,participantCodes:['P01']});
const session = await api.session(actor,'S01');
const result = await api.records(actor,'S01');
```

baseUrl là gốc HTTPS, không có /v2/integration. Thời gian ISO có múi giờ. Mã ngoài duy nhất trong nguồn. Sau timeout khi tạo, đọc lại cùng externalId trước khi thử lại với payload ban đầu. Khác nội dung trả 409. Chỉ dùng kết quả chính thức khi finalized=true sau cửa sổ duyệt và flush. Lỗi 401/403 không retry. SDK không tự gửi lại thao tác tạo phiên, challenge hoặc check-in. Đồng bộ theo từng batch trong transaction. Đồng bộ tag cần thêm integration.tags.sync. Muốn hủy phải cấp session.cancel/own. Đồng bộ người không nhận role.

Mobile gọi createPartnerMobileClient(host, platform) từ /mobile với HTTP đã đăng nhập của app chủ. Backend chủ bỏ tiền tố /v2/integration/mobile, gọi api.mobile(actor,method,path,body) và bọc lại ApiResponse. Chỉ cho phép GET /users/me, GET /attendance-sessions/me, POST /attendance/challenge và POST /attendance/check-in. Giữ nguyên ID phiên và userId do Attendance cấp khi ký, không đổi sang mã ngoài. Dùng deviceProofMessage cho chữ ký. Với Play Integrity, nguồn nội bộ dùng nonce, tích hợp dùng SHA-256 dạng hex của serializeCheckInIntegrityInput với timestamp mili giây nguyên. Thiết lập xác minh thật trước triển khai.

Mỗi grant phải khớp chính xác một mục delegation_limits. Với HRM, cấp analytics.read/unit kèm unitId ngoài. Với trợ giảng, cấp session.read/assigned kèm sessionId ngoài và tạo session_assignments bằng tài khoản vận hành sau khi đối chiếu source_id, mã người và phiên. Gỡ phân công hoặc đặt expires_at để thu hồi. Tối đa 100 grant mỗi request. Hạ quyền tại backend đối tác và cập nhật delegation_limits nếu cần hạ trần toàn nguồn. Xem [hợp đồng](permissions-v2.openapi.yaml).
