# Chọn phiên bản GPS Attendance · 16/12/2026

[Kết quả mới hơn với 10.000 sinh viên, ba nhánh cùng ngân sách CPU/RAM](saturation/README.md)

[So sánh chức năng Phước và integration/lms cho trường đại học](lms.md). Các số đo bên dưới chỉ áp dụng cho Phước và standalone.

**Đề xuất dùng standalone 7ac5d2b làm nền cho bản độc lập Android.** Với giả định ưu tiên cả lớp điểm danh được trên cùng Wi‑Fi, đội nhỏ vận hành và bảo trì, đây là bản ít thay đổi nhất để đưa vào pilot. Chọn nhánh Phước cc11272 nếu phải quản lý học phần, thời khóa biểu, tích hợp LMS hoặc hỗ trợ App Attest iOS ngay trong hệ thống, sau khi xử lý hạn mức và kiểm thử lại. Chưa có dữ liệu để cam kết năng lực production.

[Điều kiện và cách tái lập](method.md) · [Dữ liệu từng lượt](results.json) · [Bộ phát tải](load.cjs) · [Điều phối](run.ps1)

## 1. Cùng Wi‑Fi, cấu hình mặc định

Ba lượt độc lập mỗi nhánh, mỗi lượt 300 người, một IP. Kết quả thành công lặp lại giống nhau cả ba lượt. Redis khớp đúng ID của người nhận VALID. p95 là trung vị của ba p95 trên những lượt thành công.

| Nghiệp vụ                    |                    Phước |     standalone |
| ---------------------------- | -----------------------: | -------------: |
| Điểm danh thành công         |           15/900 (1,67%) | 900/900 (100%) |
| HTTP 429 lúc xin challenge   |                      885 |              0 |
| Đọc phiên thành công         |            360/900 (40%) | 900/900 (100%) |
| HTTP 429 lúc đọc phiên       |                      540 |              0 |
| p95 điểm danh khi thành công | 210,4 ms, chỉ 5 mẫu/lượt |     1.090,4 ms |
| p95 đọc khi thành công       |   288,3 ms, 120 mẫu/lượt |       375,3 ms |

Vòng đầu A diễn ra gần cuối giai đoạn giải nén image B. Hai lần lặp sau build vẫn cho đúng 5 và 120 lượt thành công. Các vòng so năng lực đều chạy sau build.

Trong `server/attendance/src/attendance-check-in/attendance-check-in.controller.ts`, A đặt 5 challenge/60 giây. Route gửi điểm danh có SkipThrottle nhưng client Android cần challenge trước (xem `client/mobile-client/src/services/attendance.ts`). Guard toàn cục dùng mức 120/60 giây cho route đọc theo `app.module.ts` và `common/policy/policy-loader.service.ts`. Lỗi 429 xuất hiện trước bước ghi. Chỉ so thời gian của những người qua được hạn mức sẽ làm sai quyết định.

Cách xử lý nên thử ở A là giới hạn theo tài khoản và thiết bị đã xác thực, đồng thời đặt hạn mức tổng phù hợp với NAT thực tế. B cũng cần kiểm tra ngân sách chống lạm dụng và quá tải khi ra Internet. Kết quả 300/300 chỉ xác nhận các lượt hợp lệ trong bài này.

## 2. Cùng ngân sách máy, đã loại nút thắt challenge ở A

Một thay đổi chỉ trong container A nâng trần challenge từ 5 lên 3.000/60 giây. Không dùng token giả của script perf gốc. Ba vòng chính mỗi nhánh, thứ tự AB–BA–AB. Mỗi nhánh đạt **7.650/7.650** lượt VALID gồm cả khởi động, khớp từng ID trong Redis. Bảng dùng trung vị của từng chỉ số qua ba vòng, đơn vị ms. Cột cuối là tốc độ hoàn tất trong đợt.

| Tải                | Bản        |     p50 |     p95 |     p99 |      Khoảng p95 | Lượt/s |
| ------------------ | ---------- | ------: | ------: | ------: | --------------: | -----: |
| 200/s trong 5 giây | Phước      |     3,2 |    17,7 |    32,4 |       15,5–18,2 |    200 |
|                    | standalone |     9,9 |    23,1 |    30,4 |       19,7–67,3 |    200 |
| 300 đồng thời      | Phước      |   216,5 |   308,8 |   314,7 |     275,1–395,5 |    923 |
|                    | standalone |   740,9 |   871,6 |   876,5 |     757,4–998,0 |    339 |
| 1.200 đồng thời    | Phước      |   998,0 | 2.101,6 | 2.181,6 | 2.054,0–2.122,6 |    538 |
|                    | standalone | 1.742,0 | 3.553,6 | 3.741,3 | 3.504,9–3.632,1 |    317 |

A giảm khoảng **41% p95** ở đợt 1.200 người. Trong ba lượt A, verifier còn kiểm tra mỗi phiên có 2.550 attempt đã ghi, 5.100 sự kiện lịch sử, 5.100 audit log, 2.550 kiểm tra integrity và hàng đợi đã hết. B có bước ký từng yêu cầu trên máy phát và kiểm chữ ký trên server. A chấp nhận thiết bị đã được tin cậy khi thiếu token nhà cung cấp. Do đó không thể gán toàn bộ chênh lệch cho framework hay SQL. Không lấy 538 hoặc 317 làm trần tải dài hạn.

Đọc lại phiên sau tải lớn cũng cho thấy hạn mức A còn tác động, chỉ 120/300 lượt thành công mỗi vòng so với 300/300 ở B. Nếu tiêu chí là p95 dưới 2 giây cho 1.200 lượt cùng lúc thì cả hai đều chưa đạt trên máy này. Đây là ví dụ ngưỡng quyết định, chưa phải yêu cầu đã thống nhất.

## 3. Toàn vẹn dữ liệu và khả năng vận hành

Kiểm tra riêng trên một phiên mới mỗi nhánh. Sau 2.550 lượt VALID, gọi service chốt **hai lần**. Cả hai lần đều khớp đúng 2.550 ID có mặt ở PostgreSQL, không trùng. Sau lần hai Redis còn 0 bản ghi của phiên. A tạo đúng một webhook trong outbox với 2.550 bản ghi, chưa giao đến LMS thật. Phép thử này gọi trực tiếp service nên chưa xác nhận lịch tự động.

Trong lượt bổ sung này, p95 tại 200 lượt/giây là **22,0 ms ở A và 465,7 ms ở B**. B vẫn nhận đủ 1.000 lượt. Chưa xác định lý do biến động, nên chưa cam kết độ trễ ổn định. p95 đợt 1.200 là 1.948,1 ms ở A và 3.553,2 ms ở B. Lượt này được lưu riêng với nhãn flush, không đưa vào trung vị ba vòng chính.

- **Phước** dùng hàng đợi ghi bằng chứng, có kiểm soát quá tải và Retry-After, hỗ trợ tách worker, đối soát phiên chưa chốt, lưu kết quả theo lô 500 và tạo sự kiện webhook khi hoàn tất. Có lợi khi cần truy vết và tích hợp. Cần theo dõi tuổi hàng đợi, lỗi từng lô và webhook. Một phiên lớn có thể có nhiều transaction. Xem `attendance-record/repositories/prisma-attendance-record.repository.ts`, `common/guards/backpressure.guard.ts`, `attendance-sessions/session-flush-reconciler.service.ts` trong server/attendance/src.
- **standalone** lưu danh sách ID đã chốt trong PostgreSQL, khóa hàng phiên, so từng ID trước khi ghi cả phiên bằng jsonb_to_recordset trong transaction, kiểm số bản ghi và đặt flushed_at. Nếu thiếu ID, cần đối soát và khôi phục trước khi chốt. Xem `server/src/records/infra/redis/prisma-attendance-record.repository.ts` và `docs/standalone-recovery.md`. Thời gian chờ duyệt mặc định 10 phút, cần xác nhận phù hợp với quy trình khiếu nại. A mặc định 24 giờ.
- **Cả hai** phụ thuộc Redis trước khi chốt. Sau tải và trước khi chốt, attendance_records trong PostgreSQL của fixture vẫn bằng 0. AOF everysec và đối chiếu danh sách không bảo đảm giữ được mọi trạng thái nếu mất ổ đĩa. Cần diễn tập phục hồi ở môi trường đích.

## 4. Bảo trì và phạm vi sản phẩm

| Chỉ dấu backend                                 |  Phước | standalone |
| ----------------------------------------------- | -----: | ---------: |
| File TypeScript trong src, bỏ spec và generated |    235 |        206 |
| Dòng vật lý gồm chú thích và dòng trống         | 23.179 |     12.919 |
| File trên 500 dòng                              |      9 |          1 |
| File dài nhất                                   |  2.079 |        784 |
| Dependency trực tiếp khi chạy                   |     29 |         22 |
| Thư mục migration                               |     33 |         16 |

**Kiểm thử backend**. Cả hai build thành công, migration chạy được trên PostgreSQL trống. Với Redis và PostgreSQL riêng, B qua 300/300 test trong 39 suite. A qua 335/335 trong 75 suite sau khi chuyển ts-jest sang isolatedModules, bỏ kiểm tra kiểu liên file ở bước Jest. Lệnh Jest gốc của A hết heap ở giới hạn mặc định khoảng 1 GiB và khi thử heap 3 GiB trong container 4 GiB. Đây là chi phí công cụ kiểm thử, không phải số đo RAM khi phục vụ API. Hai bộ test khác phạm vi, không thể suy ra độ bao phủ từ số test.

Các chỉ dấu phản ánh phạm vi phải đọc và triển khai. A gộp nhập học phần, xếp lịch, báo cáo và duyệt vào attendance-session-query.service.ts dài 2.079 dòng. Khi một nhóm làm nhiều phần, đây là nơi dễ phát sinh xung đột. Đổi lại A có mô hình học kỳ, lớp học phần, phòng, BLE, tích hợp và giám sát phong phú hơn. B tách phiên, bản ghi, tín hiệu và duyệt, có gói attendance-client, hỗ trợ QR, thống kê, hiệu chỉnh và thông báo. B vẫn cần quản lý nhất quán giữa cache, thiết bị, lịch job và cơ sở dữ liệu.

**Thứ tự ra quyết định** cho sản phẩm độc lập là tỷ lệ điểm danh đúng trên mạng lớp học, khả năng đối soát, đủ chức năng cần dùng, chi phí vận hành rồi độ trễ. B thắng ở điều kiện mạng mặc định và có phạm vi bảo trì nhỏ hơn. A thắng về tốc độ xử lý khi nới hạn mức và chiều sâu nghiệp vụ đại học. Nếu cần những nghiệp vụ đó ngay, sửa hạn mức A có thể ít công hơn xây lại ở B. Không nên nhập nguyên hai nhánh vì khác giao thức chứng minh thiết bị, schema và quy trình chốt.

Trước khi triển khai rộng, cần thử trên điện thoại thật với chính sách xác thực dự kiến, nhiều lớp đồng thời, mất kết nối và gửi lại, Redis khởi động lại, lịch chốt tự động, đăng nhập đồng loạt và tải dài. Chưa đánh giá trực tiếp UX dashboard hoặc mobile, chi phí cloud, chất lượng GPS trong nhà hay mức chống gian lận thực địa.
