# Auth & Guards

## Hợp đồng đích từ PERM-01

- Attendance Server kiểm tra chữ ký, hạn, phiên bản token, phiên đăng nhập và tài khoản đang hoạt động. JWT v2 dùng `sub = User.id` và `ver = 2`. Không dùng claim role hoặc grants. Server tính quyền từ Role của Account ở mỗi request và sau refresh. Chỉ backend S2S đã xác thực trên route tích hợp được bỏ qua Account và Role nội bộ.
- Backend tích hợp xác thực bằng khóa kết nối qua HTTPS. Endpoint xác định chế độ máy chủ hay thay mặt người dùng. Không lấy nguồn hoặc quyền từ app. Không ghi khóa, token hay ngữ cảnh ủy quyền vào log.
- Sau xác thực, kiểm tra permission của thao tác và giới hạn kết nối. Service kiểm tra nguồn, đích và điều kiện dữ liệu ngay cả khi được gọi trực tiếp. Lọc trước đếm, phân trang và tổng hợp. Không có chính sách thì từ chối, trừ route công khai đã khai báo.
- Theo [PERM-01](../../plans/perm-01.md), trả 401 khi xác thực sai, 403 khi thiếu quyền, 404 khi tài nguyên không tồn tại hoặc ngoài tầm nhìn. Lỗi cấu trúc request trả 400. Dùng `ApiResponse<T>` và mã lỗi dùng chung.

## Server từ PERM-03

- Handler khai báo `@Require(...)` cho nghiệp vụ, `@Local(...)` cho quản trị nội bộ hoặc `@Integration(...)` cho S2S. `PermissionGuard` toàn cục từ chối handler thiếu chính sách, gọi `JwtAuthGuard` cho phiên nội bộ và `IntegrationAccess` cho S2S. Từ chối trộn hai loại thông tin xác thực. Challenge và check-in đi qua hàng đợi giới hạn tải trước JWT.
- `@CurrentUser()` nhận ngữ cảnh do `JwtStrategy` nạp theo lô từ `sid`. Kiểm tra `sub` khớp `User.id` của phiên. `Account.id` chỉ xác định tài khoản đăng nhập.
- `PermissionContext` dùng `runAs` để giới hạn ngữ cảnh trong một request. Lời gọi nội bộ thay mặt người dùng phải dùng ngữ cảnh đã xác thực và repository cùng nguồn. Không truyền quyền từ body vào hàm này.
- Xem [danh sách ngoại lệ, job và điều kiện tài nguyên](../../plans/perm-03.md). Test `server/test/security/route-guards.spec.ts` duyệt các controller đã đăng ký trong NestJS.
