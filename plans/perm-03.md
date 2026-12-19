# PERM-03 · Phân quyền server

[Tiến độ](phan-quyen-sdk.md) · [Ma trận](perm-01.md) · [Module](../server/src/permissions/) · [Kiểm thử](../server/test/security/permissions.spec.ts)

## Hợp đồng HTTP

Server Standalone chuyển toàn bộ route nghiệp vụ sang `/v2`, gồm `/v2/tags` và `/v2/units`. Giữ method và phần đường dẫn còn lại. Không phát hành riêng server với client v0. Phần dashboard và mobile thuộc PERM-04. Kết nối ngoài trên nhánh `integration/lms` thuộc PERM-05.

| Nhóm | Route | Xác minh |
|---|---|---|
| Công khai | GET / và GET /health | Probe |
| Không yêu cầu access token | POST /v2/{admin,user}/auth/{login,refresh,logout} | Mật khẩu qua LocalAuthGuard hoặc refresh token của luồng tương ứng |
| Chỉ cần đăng nhập | GET /v2/permissions | Catalog chỉ đọc, trả các scope hợp lệ theo mã Core |
| Standalone | POST /v2/accounts và GET /v2/accounts/:id | account.create và account.read. Tạo tài khoản dùng groupId của nhóm organizer hoặc participant, không nhận nhóm quản trị gốc |
| Nghiệp vụ | Các handler còn lại | Quyền trong ma trận PERM-01, kết hợp kiểm tra tài nguyên và trạng thái |

Hồ sơ chỉ trả `code`, `fullname` và `permissions`. Chi tiết phiên có `allowedActions` theo quan hệ tài nguyên. Trạng thái phiên và điều kiện nghiệp vụ vẫn được xét tại thời điểm thao tác. Guard từ chối trường tự cấp quyền kể cả trong phần tử mảng. Metadata bị thiếu trả 403. [Test route](../server/test/security/route-guards.spec.ts) duyệt controller từ ModulesContainer và so khớp danh sách ngoại lệ.

## Điều kiện dữ liệu

- Nguồn do pool và ngữ cảnh xác thực quyết định. Dùng `runAs` ở biên xác thực. Mỗi thao tác giữ nguyên scope và đích. Danh sách theo đơn vị chỉ lấy đơn vị chính xác. Khi dùng tag để chọn người, quyền thao tác tag đi cùng phạm vi `roster.preview`. Server lưu giới hạn đơn vị kèm tiêu chí để áp lại khi khởi tạo roster trễ. Kiểm tra chủ của cả tag include và exclude.
- Đọc, sửa, QR và duyệt theo phân công kiểm tra ID ngoài và thời hạn. Lệnh sửa phiên xét lại điều kiện trong UPDATE. Duyệt theo phân công giữ khóa chia sẻ trên dòng phân công khi ghi. Cấm tự duyệt. Cấp trust từ review cần cả hai quyền. Challenge và check-in xác thực riêng từng lần.
- Risk áp phạm vi trước phân trang, ẩn trường theo từng cờ. Analytics giới hạn phiên trước khi đọc Redis và trước tổng hợp SQL. Truy vấn nhiều ID bị từ chối nếu có ID ngoài phạm vi.
- Middleware requestAudit ghi kết quả HTTP theo nguồn, chủ thể, thao tác, tài nguyên và trạng thái. Ghi sau khi kết thúc response nên lỗi ghi audit được báo trong log. Không ghi JWT, khóa hoặc danh sách grant.

## Tác vụ hệ thống

| Tác vụ | Giới hạn |
|---|---|
| attendance:init-roster | Chỉ nhận sessionId từ hàng đợi của nguồn, xác minh lịch, trạng thái và tiêu chí đã lưu |
| attendance:flush | Đọc lại phiên, giờ đóng và hạn duyệt trước khi chốt hoặc dọn bộ đệm |
| recoverSchedules và reconcileOverdue | Khôi phục lịch chưa xác nhận và đối soát phiên đến hạn trong nguồn |
| RedisRecordBuffer và flushSeen | Khôi phục chỉ mục và cập nhật thời điểm nhìn thấy thiết bị từ khóa Redis trong nguồn |

Worker chỉ gọi handler đã đăng ký. Không nhận quyền hoặc nguồn từ payload. Không cấp quyền máy chủ đồng bộ cho worker.

## Kiểm chứng

Dùng PostgreSQL 16 và Redis 7.4 tạm, migrate từ DB trống. Kiểm thử bao gồm thu hồi và hết hạn phân công, thay ID phiên, giới hạn đơn vị, từ chối quyền tự chèn, kiểm tra lại sau challenge, tự duyệt, cờ cá nhân kết hợp cờ phiên và truy vấn nhiều ID. Bộ test route cũ theo từng role được thay bằng phép duyệt toàn bộ controller.
