# Vận hành standalone Android

## Nâng cấp lên v2

Dùng [quy trình PERM-06](../plans/perm-06.md) và [cấu hình nguồn](integration/permissions-v2.md). Migration PERM-02 yêu cầu database mới. Giữ nguyên kho dữ liệu cũ để đối soát.

## Nâng cấp nội bộ bản v0 (lưu trữ)

1. Sao lưu PostgreSQL và Redis cùng thời điểm. Đợi phiên cũ đã chốt danh sách ghi xong và kiểm tra số người trước khi đổi API. Tránh chạy đồng thời worker cũ và mới.
2. Chạy `pnpm install --frozen-lockfile`, `pnpm -C server exec prisma generate`, `pnpm build` và `pnpm -C server exec prisma migrate deploy` với đúng DATABASE_URL. Migration 20261216020000 thêm cột, không suy diễn danh sách từ các bản ghi có thể thiếu. Phiên cũ có roster_user_ids hoặc flushed_at NULL cần đối soát với nguồn gốc trước khi điền lại. Nếu thiếu bằng chứng, giữ nguyên và tạm dừng hiệu chỉnh phiên đó.
3. Cấp ATTENDANCE_QR_SECRET ngẫu nhiên riêng ít nhất 32 byte, khác JWT_SECRET, giống nhau trên các API. Không ghi token vào log. Khởi động API rồi dashboard và Android. Bản mới yêu cầu đăng nhập lại một lần vì thay khóa lưu SecureStore.
4. Mặc định để trống ATTENDANCE_DEVICE_CACHE. Chỉ thử single-process trên một tiến trình duy nhất quản lý mọi thay đổi thiết bị. Khi tắt, khởi động lại API và để tác vụ ghi lastSeenAt vét hết hàng đợi Redis. Không dùng kết quả đo tắt Play Integrity để cam kết năng lực production.
5. Khi cần quay lại, ngừng nhận phiên mới, chốt và đối soát hết dữ liệu đang đệm trước khi hạ phiên bản. Giữ các cột và nhật ký mới. Nếu còn phiên lỗi thì cô lập và phục hồi trước, tránh để worker cũ tự dọn.

## Phục hồi

Mục tiêu vận hành đề xuất là không mất kết quả đã báo thành công. Redis AOF everysec vẫn có khoảng rủi ro khoảng một giây hoặc lâu hơn nếu đĩa lỗi. Dùng noeviction, theo dõi dung lượng, lỗi AOF và thử appendfsync always trên hạ tầng đích nếu cần giảm khoảng rủi ro. Mất cả volume vẫn cần bản sao độc lập. Chưa chứng minh RPO bằng 0.

| Dữ liệu | Nguồn đối soát |
| --- | --- |
| Giờ mở, đóng, hủy | attendance_sessions trong PostgreSQL. schedule_pending được kiểm tra mỗi 15 giây. |
| Tiêu chí trước khi chốt | Redis attendance:session:ID:criteria. Nếu mất, phục hồi bản sao hoặc nhờ chủ phiên xác nhận lại trước khi mở. |
| Danh sách đã chốt | roster_user_ids trong PostgreSQL. Mảng rỗng khác NULL. Đối chiếu từng ID với hash attendance:buffer:ID. |
| Điểm danh, hiệu chỉnh chưa flush, yêu cầu chờ duyệt | Redis và bản sao AOF. Duyệt đã ghi có thêm audit_logs. Nhật ký không thay thế dữ liệu điểm danh. |
| Kết quả sau flush | attendance_records, flushed_at và audit_logs. Mỗi quyết định dùng review_key duy nhất. |

Khi mất Redis, dừng ghi và worker, giữ bản sao hiện trạng rồi nạp AOF trên máy riêng. Kiểm tra cờ roster-initialized, danh sách, kết quả, hàng đợi duyệt, hạn duyệt và scheduler:data cùng scheduler:index. Đặc biệt kiểm tra yêu cầu đã hết TTL trong thời gian gián đoạn. Nếu mất kết quả, kể cả khi số lượng còn đủ nhưng bản sao cũ, khoanh vùng thời gian, đối chiếu với chủ phiên và người tham gia. Không tạo bản ghi vắng từ danh sách, không tự mở lại quyền duyệt.

Sau khi xác minh, chỉ đặt schedule_pending = true cho ID cần dựng lại lịch chưa flush hoặc cần dọn khi hủy. Theo dõi worker đặt lịch khởi tạo trước giờ mở 5 phút, flush sau giờ đóng 10 phút. Khi báo thiếu roster hoặc buffer không khớp, giữ khóa và dữ liệu còn lại, phục hồi từ bản sao rồi thử lại. Nếu DB đã commit, chạy lại chỉ xác nhận và dọn Redis. So từng ID, trạng thái và thời điểm duyệt, thử lại lần hai để kiểm tra không phát sinh bản ghi trùng.

## Kiểm tra trước phát hành

Dùng PostgreSQL và Redis riêng như [.github/workflows/attendance.yml](../.github/workflows/attendance.yml). Không trỏ URL test vào dữ liệu thật. Đã thử restart Redis AOF và kiểm tra lại 5 khóa mẫu gồm cờ, kết quả, hàng chờ và hai khóa lịch. Bộ test [recovery](../server/test/records/infra/recovery.spec.ts) kiểm tra mất dữ liệu phiên, lỗi ghi và chạy lại trên PostgreSQL và Redis riêng.

Bản cài nội bộ dùng profile preview trong client/mobile-client/eas.json. Trước phát hành cần kiểm tra khóa ký, API đích, cấu hình Play Integrity và thử trên Android thật. Thử đổi tài khoản, khởi động lại với hai lựa chọn ghi nhớ, GPS vùng biên, từ chối camera, mất mạng, quét lặp và duyệt đồng thời. Đóng, đợi flush, hiệu chỉnh và so lịch sử với Excel.

## Nâng cấp 7A–7D

1. Sao lưu PostgreSQL và Redis, ghi lại phiên đang mở và kiểm tra phục hồi trên bản sao. Hoàn tất migration attendance_recovery trước.
2. Trong server, chạy `pnpm exec prisma migrate deploy` rồi `pnpm exec prisma generate`. Migration 20261216030000_organizer bổ sung địa điểm, khóa lần lặp và chỉ mục phiên quá hạn. Migration 20261216040000_notices thêm trạng thái thông báo theo người và phiên. Phiên đơn cũ giữ nguyên dữ liệu.
3. Triển khai API trước dashboard và mobile. Kiểm tra quyền /operations, tạo phiên từ địa điểm, thử gửi lại một lần lặp và đổi tài khoản khi xem thông báo.
4. Nếu phải quay lại phiên bản cũ, giữ nguyên các cột nullable và bảng mới. Dừng các thao tác sửa chuỗi và danh mục trong thời gian lùi phiên bản. Nếu phải khôi phục DB, phục hồi bản sao vào môi trường riêng, đối chiếu và chuyển phần phát sinh sau sao lưu trước khi đổi kết nối. Không xóa bảng hoặc chạy reset trên dữ liệu thật.

Cứ 60 giây, API tìm các phiên chưa hủy, chưa flush và đã đóng ít nhất 10 phút. Nếu mất một trong hai thành phần của lịch Redis, API đặt lại tác vụ theo cùng ID. Tác vụ còn đủ dữ liệu giữ nguyên thời gian chờ thử lại. Worker kiểm tra lại thời gian đóng, trạng thái hủy và danh sách trước khi ghi. Theo dõi ID trên trang tổng quan admin. Nếu cảnh báo lặp lại, kiểm tra Redis, PostgreSQL, nhật ký init-roster/flush và đối chiếu theo hướng dẫn phục hồi ở trên. Danh sách tác vụ lỗi phản ánh các lần thử lại quan sát được từ lúc tiến trình khởi động.
