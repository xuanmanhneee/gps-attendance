# So sánh chức năng cho trường đại học · 16/12/2026

**Chọn nhánh Phước làm nền nếu trường cần hệ thống điểm danh có quản lý học phần và báo cáo dựa trên dữ liệu thật.** Trước pilot phải sửa hạn mức challenge, đọc phiên và kiểm thử lại qua mạng trường. Nếu trường đã có LMS quản lý hồ sơ và điểm, ưu tiên ranh giới tích hợp của integration/lms và để LMS thật làm chủ nghiệp vụ đào tạo. Bản LMS demo hiện chưa dùng được để quyết định điểm hoặc cảnh báo học vụ.

## Phạm vi

Đã fetch origin. Phước ở cc11272. integration/lms local ở 2b7ae0f4914ec6e626ea5bad4cf3db69c719aacb, đi trước origin/integration/lms 46279ee hai commit, worktree sạch. So sánh cả server, demo/lms, lms-web, dashboard, mobile và packages theo mã nguồn. Dùng Deno 2.9.8 để chạy kiểm tra bổ sung phía LMS.

integration/lms và standalone có tổ tiên chung 3a3e489. Riêng server/src khác 110 file giữa hai commit đã xét. Mobile LMS qua Deno rồi gọi NestJS bằng API key và mã người dùng. Không chuyển số liệu hiệu năng, thiết bị hay test của standalone sang integration/lms. [Bài đo trước](README.md) chỉ áp dụng cho Phước và standalone.

## Đối chiếu nghiệp vụ

| Luồng | Phước | integration/lms |
|---|---|---|
| Học phần, danh sách và lịch | Nhập học phần, tạo lớp, nhập danh sách, tăng sức chứa, CRUD khung giờ trong NestJS | Deno + SQLite quản lý lớp, sinh viên, tòa nhà, lịch và tạo trước chuỗi phiên theo lịch qua adapter |
| Danh tính | Dùng tài khoản và phân quyền trong ứng dụng | LMS xác thực web/mobile, ánh xạ lecturer/student sang organizer/participant, giữ API key ở server |
| Điểm danh | GPS, BLE, QR, xác thực giảng viên, Play Integrity và App Attest tùy thiết bị | GPS, kiểm trùng deviceId, Play Integrity tùy cấu hình, mặc định off. Không kế thừa nguyên quy trình chữ ký của standalone |
| Theo dõi và duyệt | Có API live, duyệt từng attempt, lưu lịch sử | LMS lấy records thật từng phiên và hiển thị JSON, có hủy phiên. Attendance có service duyệt nhưng chưa thấy ReviewsPage được nối vào router LMS web |
| Báo cáo | Truy vấn attendanceRecord theo phiên đã đóng hoặc hết giờ, loại phiên hủy. Cần lưu ý thời gian chờ ghi từ Redis | Có bảng điểm, nhập điểm giữa kỳ/cuối kỳ, xuất CSV. Phần chuyên cần mặc định tạo từ fixture, chưa tổng hợp records thật |
| Thông báo | Dịch vụ cảnh báo đọc lịch sử vắng của phiên đóng | Có SSE, long polling và SMTP. Bộ quét cảnh báo dùng cùng nguồn chuyên cần giả lập |
| Vận hành | Dữ liệu nghiệp vụ chung, có worker và outbox. Chịu ảnh hưởng của giới hạn IP trong bài đo trước | Tách lõi điểm danh và LMS thuận lợi khi thay LMS. Thêm Deno, SQLite, đồng bộ định danh, lỗi gateway và đối soát hai hệ thống |

## Phát hiện cần xử lý trước triển khai

Trong demo/lms/src/attendance-summary/attendance-summary.service.ts dòng 133–165, source là mock, số phiên cố định 12, số buổi vắng bằng index % 5. Điểm chuyên cần mặc định lấy từ tỷ lệ này nếu chưa có điểm lưu. notifications/notification.service.ts dòng 99–165 dùng kết quả để tạo cảnh báo và thông báo cấm thi. main.ts khởi động quét tự động. Đây là trạng thái thông báo, chưa chứng minh có thao tác khóa quyền dự thi.

Thử độc lập trên SQLite :memory: bằng createDatabase, CourseService và AttendanceSummaryService, không khởi động bộ gửi. Seed có 12 lớp, 70 lượt ghi danh, 0 phiên thực. Tổng hợp vẫn trả 12 phiên mỗi lớp, 13 lượt warning và 11 lượt exam_banned. Không tính các lượt này là sinh viên duy nhất. Tại Phước, xem server/attendance/src/attendance-sessions/attendance-session-query.service.ts dòng 1672 và attendance-record/absence-alert.service.ts dòng 59–69.

Điều kiện nghiệm thu cho LMS là lớp trống không phát cảnh báo, thay thứ tự danh sách không đổi kết quả, phiên hủy không tính, bản ghi được duyệt cập nhật đúng báo cáo và không gửi trùng. Nên chặn tính điểm tự động và phát cảnh báo khi nguồn là mock hoặc dữ liệu chưa đầy đủ.

## Kiểm thử và bảo trì

- deno task check đạt. deno task test dừng ở TS18048 do slot có thể undefined trong src/http/lms-router.test.ts dòng 1584, 1605 và 1661. Chạy deno test --allow-env --allow-net=127.0.0.1 --no-check src/http/lms-router.test.ts đạt 15/15. Test dùng SQLite bộ nhớ, gateway mô phỏng và SMTP loopback. Chưa xác thực liên thông toàn hệ thống.
- Dòng vật lý TS/TSX trong src của các thành phần trên, bỏ spec, test và generated, gồm cả chú thích và dòng trống. Backend Phước 23.179, phía integration/lms 10.483 + 5.663 = 16.146. Cộng cả client và packages tương ứng là 57.022 và 44.817. Số dòng phản ánh lượng mã phải đọc, không đo được độ khó vận hành hoặc mức hoàn thiện.
- Chưa chạy tải qua Deno → NestJS, chưa thử điện thoại thật hay xác nhận luồng trên giao diện. Cần benchmark từ cổng LMS với tài khoản LMS và đối chiếu cả kết quả cuối kỳ trước khi kết luận hiệu năng giữa hai bản.
