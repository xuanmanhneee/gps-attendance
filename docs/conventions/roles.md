# Permission trong Core và role tại adapter

Áp dụng từ [PERM-01](../../plans/perm-01.md) cho hợp đồng mới. Từ PERM-03, server dùng permission cho các route v2. Không triển khai từng phần hoặc dùng guard cũ làm phương án dự phòng khi thiếu quyền.

## Attendance Core

- Dùng danh mục trong `packages/shared/src/api/permissions`. Mã công khai dạng `session.read`, scope là `own`, `assigned`, `unit` hoặc `all`. Mỗi lần cấp giữ nguyên hành động, scope và đích. Chỉ chấp nhận cặp có trong danh mục.
- Xét nguồn từ kết nối đã xác thực trước khi tra người, đơn vị, phiên và dữ liệu liên quan. Kiểm tra thao tác và quan hệ thực tế trên server cho cả HTTP, lời gọi nội bộ, job và truy vấn tổng hợp. Thiếu điều kiện thì từ chối. Không có quyền mặc định theo chức danh hay wildcard.
- Core không lưu role, không nhập module RBAC, không nhận role qua JWT, hồ sơ, đồng bộ hay SDK. Roster, người tạo, phân công, đơn vị và trạng thái tài khoản là dữ liệu nghiệp vụ. Có mặt trong roster chưa đủ để điểm danh.
- Danh sách permission trả về để dựng UI không phải bằng chứng cấp quyền. Không tin grant do ứng dụng người dùng gửi.

## Adapter quản lý quyền

Attendance Server sở hữu xác thực và tài khoản. Server chỉ đọc quyền hiện hành từ user_access của nguồn nội bộ. [Adapter](../../adapters/access/README.md) chạy ngoài tiến trình NestJS, sở hữu schema access_adapter và ánh xạ nhóm thành quyền. Ba nhóm seed là `admin`, `organizer`, `participant`. Xem [ma trận seed](../../plans/perm-01.md) để biết quyền và phạm vi cụ thể. Một người có thể có nhiều nhóm. Quản trị gốc chỉ cấp qua seed hoặc vận hành server. Tạo tài khoản không cấp quản trị gốc.

Dashboard và mobile kiểm tra permission, chỉ dùng tên nhóm để hiển thị và quản lý trong adapter. Quyền đăng nhập và quản trị tài khoản được cấp trực tiếp. Quyền quản lý nhóm chỉ có ở adapter. Không import adapter vào server, kể cả trong auth hoặc seed.

## Hệ thống ngoài

Backend đối tác có thể dùng nhóm, thuộc tính hoặc quyền trực tiếp. Mỗi request thay mặt người dùng phải mang định danh và tập quyền hiện hành trong giới hạn kết nối. Máy chủ đồng bộ chỉ được dùng các quyền đồng bộ đã cấp. Không đổi chế độ nếu thiếu danh tính hoặc quyền. Không đưa nhãn nghề nghiệp hay bảng ánh xạ vào Core và SDK.
