# LMS-02 — Đưa chức năng quản trị cơ bản lên LMS Web

Trạng thái **Chưa thực hiện** · Nhánh đích `integration/lms` · Mốc tham chiếu `6f81b6e`

## Mục tiêu demo

Admin tạo đơn vị, tài khoản giảng viên, tài khoản sinh viên và lớp học ngay trên LMS Web. Giảng viên vừa tạo đăng nhập, mở lớp, kiểm tra danh sách sinh viên rồi tạo phiên điểm danh bằng luồng sẵn có. Người demo không cần mở Attendance Dashboard hay gọi API thủ công.

Làm trên nhánh mới từ `integration/lms`. Giữ nguyên `standalone`, `client/admin-dashboard`, Attendance API và mobile. Phối hợp với người làm `feature/lms-ui` khi sửa menu và router. Dùng lại bố cục và CSS của LMS Web, để phần thiết kế giao diện cho nhánh đó.

## Phạm vi tối thiểu

Thêm một mục **Quản trị** tới `/admin`, chỉ cho tài khoản LMS `admin`. Một trang với ba khu vực hoặc ba tab là đủ. Mỗi khu vực có danh sách và form tạo mới, dùng các trường có nhãn và nút lưu.

| Khu vực | Thao tác | API tạo đã có |
| --- | --- | --- |
| Đơn vị | Nhập mã, tên, chọn đơn vị cha nếu có | `POST /api/admin/units` |
| Người dùng | Nhập mã, họ tên, tên đăng nhập, mật khẩu. Chọn đơn vị và vai trò giảng viên hoặc sinh viên | `POST /api/admin/users` |
| Lớp học | Nhập mã, tên lớp. Chọn một giảng viên và ít nhất một sinh viên, không trùng mã | `POST /api/admin/classes` |

Hiển thị tên kèm mã khi chọn. Sau khi lưu, cập nhật danh sách và các ô chọn liên quan ngay. Hiển thị trạng thái tải, danh sách trống, lỗi và kết quả lưu. Khóa nút gửi trong lúc chờ. Tận dụng trang chi tiết lớp hiện có để xem danh sách sinh viên.

## Nối dữ liệu

- Bổ sung `GET /api/admin/units` và `GET /api/admin/users` trong [router LMS](../demo/lms/src/http/lms-router.ts). Dùng `StudentService.units()` và `StudentService.users()` đã có. Trả `{ success: true, data: [...] }` theo kiểu `LmsUnit[]` và `LmsUser[]`. Chỉ trả giảng viên và sinh viên, không trả dữ liệu đăng nhập.
- Mở rộng kiểm tra quyền hiện chỉ áp dụng cho POST sang hai GET mới. Trả 401 nếu chưa đăng nhập và 403 nếu tài khoản web không phải admin. Chặn cả truy cập trực tiếp vào trang quản trị. Giữ nguyên quyền giảng viên trên `/api/attendance-options`.
- Dùng lại `GET /api/classes` và `GET /api/classes/:id`. Thêm hàm gọi API ở [lms-api.ts](../client/lms-web/src/api/lms-api.ts) qua helper `request` hiện có. Xem [payload mẫu](../demo/lms/README.md#api-quản-trị-directory) và [validation phía LMS](../demo/lms/src/admin/admin-directory.service.ts).
- LMS lưu vào SQLite và tự đồng bộ qua adapter. Web chỉ gửi token LMS tới LMS API. Giữ khóa tích hợp ở server. Không gọi trực tiếp API quản trị Attendance hoặc gửi thêm yêu cầu đồng bộ sau mỗi lần lưu.
- Nếu gặp `LMS_ADMIN_SYNC_FAILED`, dữ liệu có thể đã được lưu ở LMS. Báo rõ lỗi đồng bộ, cho phép thử lại với cùng dữ liệu và xử lý cả HTTP 200 lẫn 201. Không lưu mật khẩu vào bộ nhớ trình duyệt lâu dài hoặc ghi ra log.

Không làm sửa/xóa, tạo admin, nhập Excel, dashboard mới, thiết kế lại giao diện hay thay đổi nghiệp vụ tạo phiên.

## Nghiệm thu

- [ ] Đăng nhập bằng `admin / demo123`. Tạo đơn vị, một giảng viên, một sinh viên rồi tạo lớp cho hai người đó hoàn toàn qua giao diện. Tải lại trang vẫn thấy dữ liệu.
- [ ] Giảng viên mới đăng nhập, mở đúng lớp, thấy đúng sinh viên và tạo được phiên qua Attendance thật. Luồng hiện có của `gv001 / demo123` vẫn chạy.
- [ ] Giảng viên không thấy menu Quản trị, không vào được `/admin` và không gọi được API quản trị. Sinh viên vẫn chỉ đăng nhập qua mobile.
- [ ] Thử mã trùng với dữ liệu khác và lỗi đồng bộ. UI báo lỗi đúng, gửi lại cùng dữ liệu sau khi kết nối phục hồi không tạo bản ghi trùng.
- [ ] Bổ sung test quyền và dữ liệu trả về của hai GET trong [lms-router.test.ts](../demo/lms/src/http/lms-router.test.ts). Chạy các lệnh dưới đây từ gốc repo và ghi kết quả cùng các bước demo vào PR nhắm tới `integration/lms`.

```sh
deno task --cwd demo/lms check
deno task --cwd demo/lms test
pnpm --filter @gps-attendance/lms-web build
```
