# Chọn bản nộp cho đề tài điểm danh GPS

**Chọn standalone cho sản phẩm nộp độc lập.** Nó có đủ luồng điểm danh, quản lý phiên, thiết bị và phúc khảo. Khi yêu cầu GPS quyết định vùng hợp lệ, nên giữ trường hợp giao ranh giới ở trạng thái cần duyệt dù đã quét QR. **integration/lms hiện xét vị trí chặt nhất**, phù hợp để minh họa cách kết nối với hệ thống học vụ.

Đã fetch origin. Local standalone `7ac5d2b` đi trước remote 3 commit, integration/lms `2b7ae0f` đi trước 2 commit. Đối chiếu riêng thay đổi chưa commit của standalone ngày 16/12/2026. Các đường dẫn dưới đây tính từ gốc nhánh tương ứng.

## GPS ảnh hưởng thế nào đến kết quả

Đã gọi trực tiếp CheckInValidationService và các lớp kiểm tra thật, kể cả GeoService, với 9 ca cho mỗi bản. Bán kính 100 m, ngưỡng sai số mặc định 50 m, tín hiệu thiết bị hợp lệ, thời gian mới trừ ca cuối. Cột QR biểu thị cờ đã xác minh truyền vào bộ xét duyệt standalone. LMS không dùng cờ này. Đây là kết quả trước các bước xử lý rủi ro, phúc khảo và ghi dữ liệu.

| Cách tâm / sai số | QR | standalone commit | standalone đang sửa | integration/lms |
|---|---|---|---|---|
| 10 m / 5 m | Không | VALID | VALID | VALID |
| 95 m / 10 m | Không | REVIEW | REVIEW | REJECTED |
| 95 m / 10 m | Có | VALID | VALID | REJECTED |
| 105 m / 10 m | Có | VALID | VALID | REJECTED |
| 115 m / 10 m | Có | REJECTED | REJECTED | REJECTED |
| 10 m / 65 m | Có | REVIEW | VALID | REVIEW |
| 10 m / 80 m | Có | REVIEW | REVIEW | REVIEW |
| 10 m / 5 m, cờ vị trí giả | Có | REJECTED | REJECTED | REJECTED |
| 10 m / 5 m, cũ 180 giây | Có | REJECTED | REJECTED | REJECTED |

- Hai bản đều dùng Expo Location độ chính xác cao và Haversine. Không thấy Wi-Fi hoặc BLE tham gia xét duyệt. API vị trí của hệ điều hành không cho phép suy ra mọi mẫu đều chỉ đến từ vệ tinh.
- `server/src/check-in-validation/checks/location.check.ts` so sánh khoảng cách cộng sai số với bán kính. LMS từ chối nếu tổng vượt bán kính, kể cả khi tọa độ báo về ở bên trong. Điều này có thể từ chối nhầm sinh viên sát biên.
- `server/src/check-in-validation/check-in-validation.service.ts` của standalone cho QR giải quyết trường hợp vùng sai số giao biên. Bản đang sửa còn cho QR bù sai số đến 75 m khi toàn bộ vùng sai số nằm trong phiên và chỉ vướng độ chính xác. `server/src/check-in/check-in.service.ts` xác minh token trước khi truyền cờ.
- Bản đang sửa còn gợi ý SCAN_QR khi chỉ có LOW_ACCURACY và chưa quét, kể cả khi sai số vượt 75 m. Với cùng mẫu 80 m, quét xong vẫn cần duyệt. Nên dùng cùng điều kiện cho gợi ý và xét duyệt.
- Để đối chiếu, main `ba50973` có indoorQrOverride tại `server/attendance/src/attendance-check-in/attendance-check-in.service.ts` dòng 393–402. Phước `cc11272` thêm BLE trong `ble-check-in-policy.ts`. Hai bản này chỉ được đối chiếu qua mã nguồn trong lượt rà soát này.

## Phần tồn đọng chung

Lần theo import TypeScript từ `server/src/main.ts`, đối chiếu test và Prisma CLI. Cả hai commit có cùng 17 file ngoài luồng khởi động. Năm file seed được gọi qua `server/prisma.config.ts`, bốn bản in-memory có test sử dụng. Còn tám file nên rà trước khi dọn, tính từ `server/src/`.

| File hoặc lớp | Bằng chứng |
|---|---|
| `check-in/infra/redis/redis-attendance-record.buffer.ts` | File 0 byte. RecordsModule dùng `records/infra/redis/redis-attendance-record-buffer.ts`. |
| `tags/tag.repository.token.ts` | Khai báo Symbol trùng tên. TagModule nhập token từ tag.service.ts. Hai Symbol khác nhau, dễ tiêm nhầm phụ thuộc. |
| `job-scheduler/redis-client.provider.ts` | Không tìm thấy nơi đăng ký provider này. |
| CheckLocationDto, UpdateTagDto, AssignUsersDto | Không thấy controller hoặc test tham chiếu ba DTO. |
| InMemoryAccountRepository, InMemoryUnitOfWork | Không thấy nơi dùng trong ứng dụng và test hiện tại. |

Mỗi backend dùng một PrismaService khi chạy. Cả hai còn `server/config/attendance-policy.example.jsonc` mô tả cách tính trọng số cũ. File ghi rõ chưa được nạp. Giới hạn thử 3 lần trong 120 giây nằm trong `check-in/checks/attempt.check.ts`.

## Giao diện và học vụ

- Từ entry của admin, standalone có 9 file ngoài luồng import, LMS có 8. Cả hai còn HelpCard, RoleStatus, SessionFormLocationCard, SessionLocationMap, PanelActionLink, useAttendanceSessionDetail, useOrganizers và AttendanceRecordsPage. Standalone còn PlaceholderPage. Trang tạo và sửa phiên dùng SessionLocationPickerModal, vẫn cần Leaflet.
- Từ các route Expo, cả hai còn `client/mobile-client/src/api/index.ts` chỉ xuất lại API. Chưa thấy nơi dùng file này trong các route.
- Từ `client/lms-web/src/main.tsx`, 8 file thuộc các nhóm attendance, reviews, session-report và users nằm ngoài luồng import, gồm ReviewsPage, SessionReport và UserList. Một số hàm phụ trợ vẫn có test. Xác nhận nhu cầu giữ màn hình trước khi xóa.
- **Rủi ro lớn nhất của LMS nằm ở dữ liệu tổng hợp.** `demo/lms/src/integration/mobile-attendance.integration.ts` chuyển yêu cầu điểm danh đến NestJS. Tuy nhiên `demo/lms/src/attendance-summary/attendance-summary.service.ts` dòng 133–164 dùng 12 buổi mẫu và số buổi vắng bằng index % 5 để tính cảnh báo và điểm mặc định. Trang `features/attendance/attendance-summary-page.tsx` đọc tổng hợp này. Chỉ dùng để demo, tránh dùng làm căn cứ chấm điểm.

Phân tích import tĩnh không bao quát mọi cách nạp động, công cụ ngoài ứng dụng hoặc mã sinh tự động. Chưa chạy toàn bộ ứng dụng, thử ngoài thực địa hay đo tải lại. Không sửa mã sản phẩm.
