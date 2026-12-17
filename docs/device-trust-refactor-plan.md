# Kế hoạch refactor Device Trust và Fast Check-in

Xem [kế hoạch tối ưu thời gian chờ và thử nghiệm ngưỡng GPS cho máy sạch](../plans/fast-check-in-may-sach.md) cho giai đoạn tiếp theo.

Mỗi tài khoản có tối đa một máy chính và mỗi khóa chỉ có một chủ. Người tham gia được mượn máy để điểm danh thường. Cùng một yêu cầu phải cho cùng kết quả nghiệp vụ khi bật hoặc tắt Fast Check-in.

## Kết quả triển khai cục bộ

- API và cách bật cache được mô tả trong [tài liệu API](api.md#fast-check-in). Cache mặc định tắt. Không bật single-process nếu có nhiều tiến trình ghi quyền.
- Chạy migration 20261216070000_device_requests trên PostgreSQL 16 tạm sau 16 migration trước. Kiểm thử với Redis 7.4 bao gồm tranh chấp khi duyệt, lỗi ghi quyết định giữa giao dịch và tình huống khóa trùng máy hết hạn trong lúc buffer phiên còn tồn tại.
- Giữ thêm dấu fingerprint ngay trong buffer đến khi chốt phiên. Bản cũ đọc toàn bộ giá trị trong buffer như bản ghi điểm danh. Chốt các phiên cũ trước khi nâng cấp hoặc hạ phiên bản, tránh chạy hai định dạng cùng lúc.
- Đo riêng DeviceTrustService.register trên localhost, mỗi nhánh chạy tuần tự 10 lần làm nóng rồi 100 lần lấy mẫu với cùng một máy. Bảng dưới tính bằng mili giây.

| Phiên bản | PostgreSQL p50 / p95 | Cache p50 / p95 |
|---|---|---|
| Trước khi sửa | 2,73 / 3,65 | 0,38 / 0,56 |
| Sau khi sửa | 2,43 / 2,97 | 0,36 / 0,47 |

Cache đã tồn tại ở phiên bản trước. Phép đo này chỉ so sánh chi phí đăng ký theo hai đường xử lý, chưa đo toàn bộ thời gian từ lúc nhấn nút đến kết quả trên điện thoại. Cần đo GPS, QR, Play Integrity, tỷ lệ cache hit và tải đồng thời trên môi trường triển khai trước khi bật rộng.

## Quy tắc hiện hành

- Mỗi phiên có tối đa một lượt thành công cho mỗi người và mỗi fingerprint, kể cả duyệt thủ công. Kiểm tra và ghi nhận trong cùng thao tác Redis. Yêu cầu chờ duyệt chưa chiếm lượt.
- Đăng nhập phụ không tạo liên kết chéo, không làm giảm uy tín, không gắn cờ. Người mượn không được hưởng Fast Check-in hay tích lũy tiến độ trên máy đó. Nếu không ai khác dùng máy trong phiên thì lượt điểm danh vẫn hợp lệ khi đạt các kiểm tra khác.
- Chỉ tài khoản thử điểm danh sau khi máy đã ghi nhận tài khoản khác trong cùng phiên nhận cờ DUPLICATE_DEVICE (30 điểm). Máy bị tạm dừng tăng tốc 14 ngày tính từ lần trùng gần nhất. Chủ máy không bị phạt chỉ vì cho mượn. Thử lại bằng chính tài khoản đã điểm danh không phải là trùng máy giữa hai người.
- Fast Check-in yêu cầu đúng liên kết, 3 phiên hợp lệ hoặc yêu cầu được admin duyệt, Risk Score dưới 20 và không trong thời gian tạm dừng. Vẫn kiểm tra chữ ký, nonce, GPS, quyền, QR và integrity theo cấu hình.
- Yêu cầu xác nhận chỉ dành cho máy đang liên kết. Đổi máy cần bằng chứng khóa của máy mới chưa có chủ và ID liên kết cũ. Máy đề xuất được lưu riêng dưới dạng candidate, không hiện trong danh sách máy đang liên kết. Duyệt đổi máy thu hồi máy cũ và kích hoạt máy mới cùng giao dịch. Hủy hoặc từ chối không đổi quyền.
- Migration 20261216080000_device_ownership lưu các liên kết phụ vào lịch sử. Ưu tiên giữ liên kết TRUSTED hoặc BLOCKED, sau đó là liên kết đầu tiên. Nếu có nhiều liên kết đã duyệt hoặc chặn xung đột thì migration dừng để xử lý dữ liệu. Hai unique index bảo vệ liên kết hoạt động theo user và fingerprint.
