# Permission trong Core và Role nội bộ

Áp dụng [kiến trúc phân quyền](../../plans/refactor-phan-quyen.md) cho hợp đồng mới. Từ PERM-03, server dùng permission cho các route v2. Không triển khai từng phần hoặc dùng guard cũ làm phương án dự phòng khi thiếu quyền.

## Attendance Core

- Dùng danh mục trong `packages/shared/src/api/permissions`. Mã công khai dạng `session.read`, scope là `own`, `assigned`, `unit` hoặc `all`. Mỗi lần cấp giữ nguyên hành động, scope và đích. Chỉ chấp nhận cặp có trong danh mục.
- Xét nguồn từ kết nối đã xác thực trước khi tra người, đơn vị, phiên và dữ liệu liên quan. Kiểm tra thao tác và quan hệ thực tế trên server cho cả HTTP, lời gọi nội bộ, job và truy vấn tổng hợp. Thiếu điều kiện thì từ chối. Không có quyền mặc định theo chức danh hay wildcard.
- Core không lưu role, không nhập module RBAC, không nhận role qua JWT, hồ sơ, đồng bộ hay SDK. Roster, người tạo, phân công, đơn vị và trạng thái User là dữ liệu nghiệp vụ. Có mặt trong roster chưa đủ để điểm danh.
- Danh sách permission trả về để dựng UI không phải bằng chứng cấp quyền. Không tin grant do ứng dụng người dùng gửi.

## Ứng dụng nội bộ

Auth, Account và Roles cùng chạy trong NestJS. Quan hệ `account_roles` gắn Role với Account. Một Account có thể có nhiều Role. Hợp quyền theo từng thao tác, scope và đích. Kiểm tra quyền đăng nhập dashboard, mobile và quyền quản trị tại biên nội bộ. Chỉ chuyển `userId`, `sourceId` và `grants` vào Core.

Seed tạo `admin`, `organizer` và `participant`. Không cấp quản trị gốc qua API. User không bắt buộc có Account. Khóa điểm danh là trạng thái nghiệp vụ của User, độc lập với khóa đăng nhập.

## Hệ thống ngoài qua S2S

Chỉ backend đã xác thực qua HTTPS mới được bỏ qua Account và Role nội bộ. Backend tự xác thực người dùng và ánh xạ quyền. Không đưa khóa kết nối hoặc khả năng tự khai quyền xuống web, mobile.

Backend đối tác có thể dùng nhóm, thuộc tính hoặc quyền trực tiếp. Mỗi request thay mặt người dùng phải mang định danh và tập quyền hiện hành trong giới hạn kết nối. Máy chủ đồng bộ chỉ được dùng các quyền đồng bộ đã cấp. Không đổi chế độ nếu thiếu danh tính hoặc quyền. Không đưa nhãn nghề nghiệp hay bảng ánh xạ vào Core và SDK.
