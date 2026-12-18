# PERM-01 · Hợp đồng phân quyền v2

[Tiến độ](phan-quyen-sdk.md) · [Ma trận hiện tại](perm-00-http.md) · [Catalog](../packages/shared/src/api/permissions/index.ts) · [OpenAPI](../docs/integration/permissions-v2.openapi.yaml) · [Fixture SDK](../packages/attendance-client/test/permissions.test.ts)

**Chốt ngày 18/12/2026 cho lần chuyển đổi đồng bộ.** Hợp đồng v2 đã có trong shared và SDK. Route, token, database và guard đang chạy vẫn ở mốc PERM-00 cho tới PERM-02–05. Tài liệu OpenAPI mô tả phần xác thực và phân quyền của API đích, chưa thay thế mô tả dữ liệu nghiệp vụ.

## Ma trận seed của Standalone Adapter

Mỗi hàng là danh sách cấp chính xác, không cộng dồn theo thứ bậc. Các mã ở cột adapter chỉ dùng tại Standalone. Chỉ seed trong PERM-02, không ghi role vào Core. Logout theo refresh token, không cần quyền riêng.

| Nhóm | Quyền nội bộ adapter |
|---|---|
| admin | `dashboard.login`, `account.create`, `account.read`, `role.read`, `role.manage`, `role.assign` |
| organizer | `dashboard.login` |
| participant | `mobile.login` |

| Nhóm | Scope | Permission gửi tới Core |
|---|---|---|
| admin | own | `session.mine`, `user.update`, `user.read` |
| admin | all | `analytics.read`, `audit.read`, `device.read`, `device.request.read`, `device.request.decide`, `device.trust`, `device.replace`, `device.reset`, `risk.alerts`, `risk.read`, `risk.confirm`, `risk.dismiss`, `risk.clear`, `risk.lock`, `risk.unlock`, `operations.read`, `session.list`, `session.listByCreator`, `session.read`, `unit.read`, `unit.preview`, `unit.delete`, `unit.create`, `unit.update`, `user.list`, `user.assignUnit`, `user.read`, `roster.preview` |
| organizer | own | `session.mine`, `user.update`, `user.read`, `analytics.read`, `audit.read`, `review.history`, `review.read`, `review.decide`, `device.trustFromReview`, `risk.alerts`, `risk.readSession`, `risk.refer`, `place.read`, `place.create`, `place.update`, `session.create`, `session.cancel`, `session.live`, `session.qr`, `session.finalize`, `session.update`, `session.list`, `record.correct`, `session.read`, `roster.criteria`, `tag.create`, `tag.read`, `tag.members`, `tag.assign`, `tag.unassign`, `tag.delete` |
| organizer | all | `device.read`, `device.trust`, `device.reset`, `session.list`, `unit.read`, `user.list`, `user.read`, `roster.preview` |
| participant | own | `session.mine`, `user.update`, `user.read`, `attendance.checkin`, `device.register`, `device.read`, `device.request.read`, `device.request.create`, `device.request.cancel`, `risk.read`, `risk.explain`, `notice.read`, `notice.ack` |

Mọi mã ngoài bảng mặc định bị từ chối. `record.read` dành cho tích hợp đọc bản ghi theo phiên, chưa cấp riêng cho ba nhóm. Standalone hiện nhận bản ghi trong chi tiết phiên theo 49. Máy chủ đồng bộ được cấu hình riêng từng nguồn, không có mặt trong seed. Không tự cấp scope unit hoặc assigned khi tạo nhóm.

## Từ PERM-00 sang v2

Dùng nguyên **mã quyền và điều kiện từng dòng** của [ma trận HTTP](perm-00-http.md), ngoại trừ các quyết định dưới đây. Mã `a:` trong bảng chỉ vị trí xử lý tại adapter. Mọi phạm vi đều bị giới hạn trong một nguồn.

| ID | Quyết định |
|---|---|
| 00–01, 05–10 | Giữ hai lối đăng nhập theo quyền adapter, bỏ role trong JWT. Tạo tài khoản không cấp quản trị gốc. Thêm quyền quản lý nhóm riêng cho quản trị Standalone. |
| 15 | `review.decide` không cho tự duyệt. Cấp thêm `device.trustFromReview` cho organizer trong phiên mình tạo để giữ chức năng cũ. Khi có yêu cầu cấp trust, kiểm tra cả hai quyền trước khi ghi. Kiểm tra fingerprint và reviewId như cũ. |
| 22–27 | Giữ quyền tra cứu, đổi trust và reset toàn nguồn cho organizer để không âm thầm đổi quyền mặc định. Quyết định yêu cầu và thay thiết bị vẫn chỉ admin. `device.read/own` chỉ mở 17, không mở danh sách 22. Tương tự với 18 và 23. |
| 29–31 | `risk.read/own` chỉ thấy cờ bản thân. `risk.readSession/own` chỉ thấy cờ theo phiên mình tạo. Giữ phép ẩn trường riêng theo từng quan hệ, không trộn dữ liệu giữa hai tập. `risk.alerts/own` và `risk.refer/own` theo người tạo. `risk.explain/own` theo chủ cờ. Giữ bảng hành động R, ngưỡng và trạng thái của PERM-00. |
| 44–50 | Tách danh sách toàn nguồn khỏi chi tiết phiên. Giữ organizer xem danh sách mọi phiên nhưng chỉ xem chi tiết phiên mình tạo. `session.mine` dành cho cả ba nhóm, lọc theo tư cách tham gia. Export client tiếp tục dùng dữ liệu đọc được. Chưa có API export độc lập để cấp quyền riêng. |
| 61, 31 | Đếm người tham gia và xác định tài khoản có thể bị khóa là nghiệp vụ của adapter. Standalone dùng quan hệ gán nhóm participant gốc theo ID ổn định, không so tên hiển thị hoặc suy ngược từ quyền check-in. Đối tác quản lý trạng thái tài khoản tại nguồn của họ. |
| 71 | Kiểm tra chủ tag cho cả include và exclude trước khi xem trước roster. Luôn giao tập kết quả với phạm vi được phép, kể cả khi tiêu chí chọn cả cây. |
| 72–83 | Phân nguồn, bỏ role khi đồng bộ, bỏ danh tính do app gửi. Khi tạo phiên (76) dùng `session.create/own` cho chính người tạo hoặc `unit` với đơn vị đích đã xác minh. Không cấp assigned cho một phiên chưa tồn tại. Đọc phiên và bản ghi hỗ trợ chủ phiên, phân công còn hiệu lực, đơn vị hoặc toàn nguồn trong giới hạn kết nối. Hủy chỉ dành cho chủ phiên. |

## Quy tắc xác minh

1. Xác thực kết nối, suy ra nguồn và chế độ từ endpoint. Chỉ endpoint 73–75 nhận quyền máy chủ. Các quyền này luôn giới hạn toàn nguồn hiện hành và từ chối header ủy quyền. Job nội bộ có danh sách tác vụ riêng theo [PERM-00](perm-00.md), không dùng quyền máy chủ đồng bộ làm quyền tổng quát.
2. Với ủy quyền, giải mã một header `X-Attendance-Delegation` chứa JSON gọn theo OpenAPI. Dùng HTTPS, escape ký tự ngoài ASCII theo JSON. Không cho client chuyển tiếp header. Giới hạn 100 grant, tương ứng tối đa 100 phiên của một truy vấn analytics. Backend chia lô theo giới hạn header của hạ tầng trước khi gửi. Không ghi header vào log. Standalone truyền đối tượng nội bộ tương đương.
3. Xác minh cấu trúc bằng `isDelegation`, sau đó tra subject đang hoạt động trong nguồn. Kiểm tra **từng** grant thuộc tập hành động, scope và đích được phép của kết nối. Không có thứ tự bao hàm ngầm giữa các scope. Một grant vượt trần làm hỏng toàn yêu cầu. Quyền lạ, trường thừa hoặc sai đích về cấu trúc trả 400. Grant hợp lệ về hình thức chưa chứng minh quyền.
4. Hợp các grant cùng hành động, giữ cặp scope và đích của từng grant. `own` theo quan hệ tại từng dòng HTTP. `assigned` cần sessionId ngoài và phân công còn hiệu lực cho đúng phiên, roster đơn thuần không đủ. `unit` cần unitId ngoài và đơn vị sở hữu chính xác, không bao gồm con. `all` vẫn giới hạn nguồn. Ánh xạ ID ngoài sang ID nội bộ theo nguồn trước khi so sánh. Khi tạo, kiểm tra người tạo, đơn vị, roster và tag trước khi ghi. Khi chuyển đơn vị kiểm tra cả hai đầu.
5. Thiếu thao tác trả 403. Có thao tác nhưng không thấy tài nguyên trả 404 như khi không tồn tại. Truy vấn nhiều ID phải xác minh đủ mọi ID, danh sách lọc trước count, phân trang, tổng hợp và cache. Giữ kiểm tra trạng thái nghiệp vụ sau xác minh. Tính lại khi refresh, retry, drain outbox và từng lần challenge/check-in.
6. Hồ sơ chỉ cung cấp code, fullname và danh sách permission hiệu lực cho UI. Adapter có thể cung cấp danh sách quyền cục bộ ở endpoint quản trị riêng. Chi tiết tài nguyên dùng `allowedActions` cho đối tượng cụ thể. Không trả đích cấp, ACL, khóa, grant hay thông tin tài khoản khác. Không dùng lại danh sách UI làm quyền đầu vào.

## Ca hợp đồng cho từng chủ thể

| Chủ thể | Request đúng | Request bị từ chối |
|---|---|---|
| Standalone | GET /v2/users/me với JWT v2 hợp lệ → 200, ví dụ Profile trong OpenAPI | JWT cũ, tài khoản bị khóa hoặc phiên hết hiệu lực → 401 |
| Backend thay mặt U01 | GET /v2/integration/sessions/S01 với khóa X và grant session.read/assigned cho S01, có phân công → 200 | Đổi grant thành session.update → 403 khi thiếu quyền đọc. Đổi path sang S02 ngoài phân công → 404 |
| Máy chủ đồng bộ | PUT /v2/integration/users với khóa X được cấp integration.users.sync, không có header ủy quyền → 200 | Khóa chỉ có integration.tags.sync → 403. Body chèn role hoặc header ủy quyền → 400 |
| Backend không dùng nhóm | POST /v2/integration/analytics/query với analytics.read/unit cho D01 và các phiên thuộc D01 → 200 | Yêu cầu kèm phiên thuộc nguồn Y hoặc đơn vị con → 404. Grant vượt trần → 403 |
| Job nội bộ | Handler đã đăng ký, đúng nguồn và đúng lịch → xử lý một lần | Sai nguồn hoặc chưa đăng ký → không ghi, ghi nhận từ chối nội bộ. Không có HTTP status |
| Công khai | Probe sức khỏe thành công → 200 | Không có xác thực khi chuyển sang route được bảo vệ → 401 |

## Phiên bản và triển khai

- Standalone chuyển các route nghiệp vụ từ /v0, /tags và /units sang /v2, giữ method và phần đường dẫn sau tiền tố. Giữ / và /health. Dashboard và mobile tiếp tục phân biệt admin/auth và user/auth theo client. Login/refresh trả cặp token, logout trả null. JWT mới dùng sub = User.id, ver = 2, không chứa role hay grants. Thu hồi refresh cũ, đăng nhập lại.
- API tích hợp thay /v1/integration bằng /v2/integration. Giữ 12 method và suffix, dùng khóa theo kết nối và bỏ x-user-code. DTO sync users bỏ role. Profile, user lồng trong record, review, roster và session bỏ role. Không đổi nội dung ký, nonce hoặc chế độ Integrity của SDK-02.
- SDK alpha xuất thêm kiểu và bộ kiểm tra v2. Chưa đổi HTTP client đang chạy. Chốt bản SDK gọi v2 ở SDK-04, kiểm thử hai adapter và mẫu không role trước SDK-06. Không tự hạ phiên bản khi bị từ chối. Triển khai và quay lui cùng bộ theo PERM-06.
