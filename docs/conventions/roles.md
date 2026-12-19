# Quyền trực tiếp trong Attendance

## Attendance Core

- Dùng danh mục trong `packages/shared/src/api/permissions`. Mã công khai dạng `session.read`, scope là `own`, `assigned`, `unit` hoặc `all`. Mỗi lần cấp giữ nguyên hành động, scope và đích. Chỉ chấp nhận cặp có trong danh mục.
- Một Attendance kết nối với một hệ thống ngoài. Dùng chung database với dashboard. User.code duy nhất toàn hệ thống và ánh xạ đến User.id do Attendance cấp. Kiểm tra thao tác và quan hệ thực tế trên server cho cả HTTP, lời gọi nội bộ, job và truy vấn tổng hợp. Thiếu điều kiện thì từ chối. Không có quyền mặc định theo chức danh hay wildcard.
- Core không lưu role, không nhập module RBAC, không nhận role qua JWT, hồ sơ, đồng bộ hay SDK. Roster, người tạo, phân công, đơn vị và trạng thái User là dữ liệu nghiệp vụ. Có mặt trong roster chưa đủ để điểm danh.
- Danh sách permission trả về để dựng UI không phải bằng chứng cấp quyền. Không tin grant do ứng dụng người dùng gửi.

## Ứng dụng nội bộ

Mỗi User có tối đa một dòng user_permissions. Kiểm tra dashboard.login, mobile.login và quyền quản trị tại biên nội bộ. Seed chỉ sao chép quyền demo. Không cấp quản trị gốc qua API. Khóa điểm danh độc lập với khóa đăng nhập.

## Hệ thống ngoài qua S2S

Backend đối tác xác thực người dùng và gửi subject qua HTTPS. Mẫu quyền chỉ tồn tại ở đối tác. Cấp và thu hồi qua API máy chủ có quyền riêng. Mỗi request nghiệp vụ dùng quyền đã lưu trong giới hạn của API key. Nếu gửi thêm grants, từng quyền phải có sẵn và chỉ giới hạn request đó. Không đưa khóa xuống web hay mobile.
