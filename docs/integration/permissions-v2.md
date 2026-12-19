# Vận hành quyền v2

## Nguồn nội bộ

Attendance Server xác thực phiên JWT và tính lại quyền theo Role của Account mỗi lần gọi. Dashboard gọi trực tiếp `GET /v2/admin/auth/access` và các API quản trị trên cùng server. `POST /v2/accounts` nhận `groupId` là `organizer` hoặc `participant`, tạo User, Account và gán Role trong cùng giao dịch. Mọi route nội bộ từ chối header xác thực S2S.

Trong Quản lý → Nhóm quyền, tạo nhóm đọc với dashboard.login, user.read/own, session.list/all và session.read/all. Có thể thay hai quyền all bằng assigned cho một phiên hoặc unit cho một đơn vị chính xác. Với assigned, chọn phiên ở mục phân công rồi đánh dấu người dùng. Phải có cả grant và phân công còn hiệu lực. Chọn đơn vị để lọc hoặc chọn nhiều thành viên rồi lưu. Thay đổi phân công có hiệu lực ngay. Một tài khoản có thể nhận nhiều nhóm.

Chỉ quản trị gốc đang hoạt động được quản lý nhóm, với quyền cục bộ role.manage hoặc role.assign. Nhóm seed cố định. Gỡ hết thành viên trước khi xóa nhóm tùy chỉnh. API không cấp quyền quản trị gốc, không thay đổi thành viên admin hay tài khoản của chính người thao tác. Các thay đổi và audit trước/sau nằm trong cùng transaction. Tránh cấp quá nhiều nhóm có phạm vi chồng lấp. Gỡ một nhóm vẫn giữ quyền nhận từ nhóm khác.

### API nhóm quyền

Các đường dẫn dưới đây chỉ có trên server nội bộ, bắt đầu bằng `/v2/admin/roles` và dùng JWT của dashboard. Đích của scope trong `rules` là mã ngoài. ID người và phiên ở API quản trị nhóm là số nội bộ.

| Phương thức và đường dẫn | Quyền | Dữ liệu |
|---|---|---|
| GET | role.read | Trả nhóm, thành viên, đơn vị, phiên và phân công còn hiệu lực |
| POST hoặc PUT /:id | role.manage | `{"name":"Đọc lịch","clients":["dashboard.login"],"rules":[{"permission":"user.read","scope":"own"},{"permission":"session.list","scope":"all"}]}` |
| PUT /:id/members | role.assign | `{"add":[12,13],"remove":[14]}` giữ nguyên các thành viên khác |
| PUT /assignments/:sessionId/:userId | role.assign | `{"assigned":true}` để giao phiên, đổi thành false để gỡ |
| DELETE /:id | role.manage | Chỉ xóa nhóm tùy chỉnh trống |

## Đăng ký đối tác qua S2S

Chỉ backend đối tác đã xác thực qua HTTPS được bỏ qua Account và Role nội bộ. Web và mobile gọi backend của chính mình. Backend xác thực phiên, xác định chủ thể và tính quyền cho từng yêu cầu, rồi gửi qua SDK server. Không chuyển tiếp quyền hoặc nguồn do client tự khai. Attendance tra User theo nguồn và mã người dùng. Thiếu ủy quyền không được chuyển sang quyền máy. Không trộn JWT nội bộ với khóa S2S.

Mỗi nguồn dùng một instance API và worker với cùng ATTENDANCE_SOURCE_ID, pool PostgreSQL và tiền tố Redis riêng. Có thể dùng chung cụm PostgreSQL và Redis. Khóa của nguồn khác không hợp lệ trên instance này. Không cho client chọn nguồn. Dùng HTTPS và đặt TRUST_PROXY đúng địa chỉ proxy tin cậy. Chặn truy cập trực tiếp cổng ứng dụng từ Internet. Không ghi x-api-key, Authorization, X-Attendance-Delegation hoặc request body vào access log.

Dùng tài khoản vận hành database sau migration để đăng ký nguồn. Ví dụ sau cấp quyền đồng bộ tối thiểu và cho phép tạo phiên cá nhân, đọc kết quả, xem lịch và tự điểm danh.

```sql
INSERT INTO attendance_sources(code,machine_permissions,delegation_limits)
VALUES ('school-a', ARRAY['integration.units.sync','integration.users.sync'],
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
import { createIntegrationClient, type Delegation } from '@gps-attendance/sdk/server';
const api = createIntegrationClient({ baseUrl, apiKey, fetch });
await api.syncUnits([{externalCode:'D01',name:'Lớp A'}]);
await api.syncUsers([{code:'O01',fullname:'An',unitCode:'D01'},{code:'P01',fullname:'Minh',unitCode:'D01'}]);
const actor: Delegation = {subject:'O01',grants:[
 {permission:'session.create',scope:'own'},
 {permission:'session.read',scope:'own'},
 {permission:'record.read',scope:'own'}
]};
await api.createSession(actor,{externalId:'S01',title:'Buổi 1',openAt,closeAt,latitude,longitude,radius:50,participantCodes:['P01']});
const session = await api.session(actor,'S01');
const result = await api.records(actor,'S01');
```

baseUrl là gốc HTTPS, không có /v2/integration. Thời gian ISO có múi giờ. Mã ngoài duy nhất trong nguồn. Sau timeout khi tạo, đọc lại cùng externalId trước khi thử lại với payload ban đầu. Khác nội dung trả 409. Chỉ dùng kết quả chính thức khi finalized=true sau cửa sổ duyệt và flush. Lỗi 401/403 không retry. SDK không tự gửi lại thao tác tạo phiên, challenge hoặc check-in. Đồng bộ theo từng batch trong transaction. Đồng bộ tag cần thêm integration.tags.sync. Muốn hủy phải cấp session.cancel/own. Đồng bộ người không nhận role.

Mobile gọi createPartnerMobileClient(host, platform) từ /mobile với HTTP đã đăng nhập của app chủ. Backend chủ bỏ tiền tố /v2/integration/mobile, gọi api.mobile(actor,method,path,body) và bọc lại ApiResponse. Chỉ cho phép GET /users/me, GET /attendance-sessions/me, POST /attendance/challenge và POST /attendance/check-in. Giữ nguyên ID phiên và userId do Attendance cấp khi ký, không đổi sang mã ngoài. Dùng deviceProofMessage cho chữ ký. Với Play Integrity, nguồn nội bộ dùng nonce, tích hợp dùng SHA-256 dạng hex của serializeCheckInIntegrityInput với timestamp mili giây nguyên. Thiết lập xác minh thật trước triển khai.

Mỗi grant phải khớp chính xác một mục delegation_limits. Với HRM, cấp analytics.read/unit kèm unitId ngoài. Với trợ giảng, cấp session.read/assigned kèm sessionId ngoài và tạo session_assignments bằng tài khoản vận hành sau khi đối chiếu source_id, mã người và phiên. Gỡ phân công hoặc đặt expires_at để thu hồi. Tối đa 100 grant mỗi request. Hạ quyền tại backend đối tác và cập nhật delegation_limits nếu cần hạ trần toàn nguồn. Xem [hợp đồng](permissions-v2.openapi.yaml).
