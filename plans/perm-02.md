# PERM-02 · Dữ liệu và phiên đăng nhập

[Quay lại kế hoạch](./phan-quyen-sdk.md)

## Triển khai

- [Migration](../server/prisma/migrations/20261218010000_permission_sources/migration.sql) giữ lịch sử cũ, bỏ `User.role`, tạo nguồn Standalone có ID 1 và giới hạn mã người dùng theo nguồn. Mỗi loại tài nguyên có bảng riêng. Khóa ngoại ghép và trigger kiểm tra cả danh sách người tham gia lưu trong JSON.
- Pool PostgreSQL cố định theo nguồn. RLS lọc cả SQL thống kê. Core không có quyền đọc tài khoản, phiên đăng nhập hoặc bảng RBAC Standalone. Redis dùng tiền tố `source:<id>:` cho cả cache và hàng đợi. Không dùng lại hàng đợi cũ.
- [Adapter quản lý quyền](../adapters/access/permissions.ts) hợp quyền từ các nhóm. JWT v2 chỉ mang định danh người, mã phiên, phiên bản và mốc thời gian. Mỗi lô request kiểm tra lại tài khoản, phiên và quyền trực tiếp. Refresh thay phiên và làm mất hiệu lực access token cũ.
- Trong lúc chờ PERM-03, guard v0 chỉ nhận nhóm mặc định còn đủ quyền. DTO v0 hiển thị `participant` khi không còn nhóm mặc định vì client cũ bắt buộc có nhãn. Nhãn này không cấp quyền. Các truy vấn hồ sơ, đếm thành viên và xử lý rủi ro v0 vẫn phụ thuộc Standalone. Luồng xác thực kết nối ngoài sẽ triển khai ở PERM-05.

## Điều kiện vận hành

Dùng DB trống. Migration dừng nếu bảng users có dữ liệu. Tài khoản migrate cần quyền tạo và cấp hai role PostgreSQL `gps_attendance_standalone`, `gps_attendance_core`. Nếu dùng tài khoản chạy ứng dụng riêng, cấp quyền SET ROLE tương ứng. Chỉ server được chọn pool và nguồn. Buộc đăng nhập lại khi chuyển phiên bản.

Đã thử trên PostgreSQL 16. Prisma cảnh báo về SetNull trên ba quan hệ ghép. SQL chỉ đặt NULL cho cột tùy chọn và giữ nguyên source_id. Dùng migration SQL để giữ các ràng buộc này và RLS. Build shared trước khi chạy seed. Seed tạo tài khoản mẫu cho môi trường phát triển.

## Kiểm chứng

- Áp dụng 19 migration từ DB trống, chạy seed hai lần, giữ 14 thành viên trong ba nhóm mặc định.
- [Fixture Core](../server/test/security/source-isolation.spec.ts) chạy độc lập với Standalone Adapter, hai nguồn trùng mã, người bị khóa, phân công, quyền và kiểm tra liên kết chéo. [Redis](../server/test/security/redis-source.spec.ts) kiểm tra SCAN và Lua.
- TypeScript server, test và script đã sửa đều đạt. PostgreSQL và Redis tạm chạy 391 test trong 49 suite và 3 test e2e. Có kiểm tra Account.id khác User.id, token cũ, thu hồi quyền, khóa tài khoản, refresh và logout.
