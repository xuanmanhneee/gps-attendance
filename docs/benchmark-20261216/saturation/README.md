# Điểm danh 10.000 sinh viên với cùng 3,25 CPU và 4 GiB RAM

**Nếu mục tiêu là 10.000 sinh viên trong một phút, chọn standalone.** Cả standalone và Phước chốt đúng 10.000 ID ở tải này. Phước tiết kiệm CPU và giảm độ trễ nhưng dùng hơn gấp đôi RAM tích lũy, cần vận hành worker và cần sửa hạn mức chung IP. Nếu 10.000 người thực sự cùng bấm và yêu cầu tất cả thành công, chưa chọn bản nào để triển khai nguyên trạng. integration/lms nhận đủ ở đợt đồng loạt nhưng bài chốt 10.000 người khác đã lỗi hai lần.

[Điều kiện và cách chạy](method.md) · [Số đo từng đợt](results.json) · [So sánh chức năng](../lms.md)

A là nhánh Phước cc11272, B là standalone 7ac5d2b, C là integration/lms 2b7ae0f. Đã cộng API, PostgreSQL, Redis, worker riêng của A và Deno + SQLite của C. Cùng trần CPU và RAM, nhưng trần kết nối PostgreSQL của A là 30, B và C mỗi bản 15. Chưa đo số kết nối thực dùng. Xem [rà soát mã nguồn](../main-review.md). Giới hạn một máy, mỗi kịch bản một lần mỗi bản được nêu. Dùng phân vị trên các lượt VALID và báo riêng lỗi. Không gọi dịch vụ xác thực thiết bị bên ngoài. A đã nâng hạn mức challenge trong container thử nghiệm. Với giới hạn gốc 5/phút/IP, A chỉ đạt 5/300 trên mạng chung trong [đo lần trước](../README.md).

## 1. Mười nghìn người trong 60 giây

Mỗi bản nhận đủ 10.000 lượt VALID và đúng 10.000 ID trong Redis. Cột CPU và RAM tích lũy tính cho **1.000 lượt VALID** từ trước challenge đến hết cửa sổ xử lý nền. RAM đỉnh tính cho cả hệ thống. Chi phí chốt PostgreSQL, tạo phiên và đăng nhập nằm ngoài cửa sổ này.

| Bản             | p95 (ms) | p99 (ms) | CPU-giây/1.000 | GiB-giây/1.000 | RAM đỉnh (MiB) | Chốt phiên riêng                  |
| --------------- | -------: | -------: | -------------: | -------------: | -------------: | --------------------------------- |
| Phước           |     5,74 |    12,82 |          4,702 |          4,718 |            865 | 10.000 ID đúng cả hai lần         |
| standalone      |    34,31 |    86,74 |          6,712 |          2,243 |            391 | 10.000 ID đúng cả hai lần         |
| integration/lms |     6,93 | 1.022,36 |          3,915 |          3,122 |            543 | P2028, 0 bản ghi sau khi thử chốt |

**Chi tiết CPU-giây cho toàn bộ 10.000 lượt trong bài một phút**

| Bản             |    API | Worker tách riêng |    LMS | PostgreSQL | Redis |   Tổng |
| --------------- | -----: | ----------------: | -----: | ---------: | ----: | -----: |
| Phước           | 23,157 |            11,155 |      — |      5,167 | 7,538 | 47,017 |
| standalone      | 44,253 |         trong API |      — |     18,113 | 4,751 | 67,117 |
| integration/lms | 19,294 |         trong API | 10,414 |      5,681 | 3,762 | 39,151 |

Tại đây A tiết kiệm 2,01 CPU-giây nhưng cần thêm 2,475 GiB-giây cho mỗi 1.000 lượt so với B. RAM đỉnh cao hơn 474 MiB. Worker chiếm 24% CPU của A, Deno chiếm 27% CPU của C. Không quy đổi ra tiền khi chưa có giá hạ tầng. Trên máy thuê cố định cùng cấu hình, CPU dùng ít hơn chưa chắc giảm hóa đơn.

**Chốt dữ liệu.** C gọi upsert cho từng người trong một transaction tại server/src/records/infra/redis/prisma-attendance-record.repository.ts. Khi ép chốt phiên 10.000 người qua service, Prisma báo P2028 sau 5.001 ms với ngưỡng 5.000 ms. SQL độc lập ngay sau đó trả 0 dòng. Chi phí trên bảng của C chỉ áp dụng cho kết quả API khớp Redis. Không thể tính chi phí trên 1.000 kết quả đã chốt khi số chốt bằng 0.

**Thử chốt lần nữa trên phiên LMS độc lập.** Khi phát 1.000 lượt/giây, 9.623 người nhận VALID, 216 người gặp HTTP 502 ở challenge và 161 người gặp HTTP 502 ở bước gửi. Redis có 9.784 ID có mặt, gồm toàn bộ 9.623 người thành công và thêm 161 ID. Số dư bằng số lỗi ở bước gửi, log không lưu phép ghép từng ID lỗi với từng mã. Khi gọi chốt, P2028 lặp lại, PostgreSQL vẫn 0 dòng. Redis sau lỗi còn đủ 10.000 ID, trong đó 9.784 có mặt. Không có bằng chứng mất toàn bộ dữ liệu. Cần giữ buffer và đối soát trước khi thử lại, đồng thời cho client tra cứu trạng thái sau lỗi. Đây là phép thử một phiên 10.000 người, có thể khác nhiều lớp nhỏ.

## 2. Mười nghìn người cùng bấm

Bộ phát khởi chạy đủ 10.000 tác vụ trong 0,62–0,74 giây. Cột HTTP tính đến phản hồi cuối, không chỉ đến phản hồi thành công cuối. Cửa sổ đo tài nguyên gồm cả khoảng chờ tối thiểu 2 giây để tính phần chạy nền.

| Bản             |  VALID | p95 (giây) | HTTP (giây) | VALID/giây | Cửa sổ tài nguyên (giây) | CPU-giây/1.000 | GiB-giây/1.000 | Đỉnh MiB |
| --------------- | -----: | ---------: | ----------: | ---------: | -----------------------: | -------------: | -------------: | -------: |
| Phước           |  8.950 |       8,67 |       10,38 |        862 |                    28,46 |          2,959 |          2,952 |    1.262 |
| standalone      |  8.909 |      29,78 |       30,61 |        291 |                    32,62 |          5,674 |          2,861 |      942 |
| integration/lms | 10.000 |      12,17 |       16,08 |        622 |                    18,08 |          2,392 |          1,654 |    1.163 |

- A từ chối 1.050 lượt bằng 503 ATTENDANCE_SYSTEM_OVERLOADED. Hàng đợi về 0 sau khoảng 18,08 giây kể từ phản hồi cuối. Việc ghi bằng chứng của worker vẫn tiếp diễn sau khi client được báo kết quả.
- B có 617 HTTP 500 và 70 HTTP 401 lúc lấy challenge, 404 lượt HTTP 401 khi gửi điểm danh. Guard của B có thể quy lỗi xác thực về AUTH_INVALID_TOKEN khi có lỗi nội bộ. Chưa xác nhận nguyên nhân cụ thể của từng phản hồi.
- C không báo lỗi HTTP trong đợt này. Chưa chốt riêng đợt burst. C có nonce rỗng mặc định, B kiểm chữ ký P-256, A dùng thiết bị tin cậy và lưu thêm bằng chứng. Không thể quy mọi khác biệt cho framework hoặc số tiến trình.
- Tập ID trong Redis khớp từng phản hồi thành công ở cả ba. Không tự gửi lại. So A với B, tốc độ HTTP cao gấp 2,96 lần, nhưng chỉ thêm 41 sinh viên thành công (0,41 điểm phần trăm). Chia số VALID cho cả cửa sổ tài nguyên được khoảng 314 và 273 lượt/giây, chênh 15%. Đây là tỷ lệ trong cửa sổ quan sát, không phải tốc độ ghi sổ cuối kỳ.

## 3. Từ tải nhẹ đến bão hòa

**Khoảng bão hòa thực dụng cho một phiên 10.000 người**. Mỗi mức trong bảng dùng trọn 10.000 tài khoản mới, không dừng giữa đợt. Tiêu chí do người đo chọn là ít nhất 99% VALID, p95 dưới 1 giây và tốc độ hoàn thành đạt ít nhất 95% tải yêu cầu. Tiêu chí chỉ đánh giá phản hồi và đối chiếu Redis. Khả năng chốt PostgreSQL là điều kiện riêng, bắt buộc trước khi triển khai.

| Bản             | Mức cao nhất đã đạt | Mức kế tiếp không đạt | Dấu hiệu                                                |
| --------------- | ------------------: | --------------------: | ------------------------------------------------------- |
| Phước           |               400/s |                 625/s | 937 phản hồi 503 ở 625/s, tăng lên 4.066 ở 1.000/s      |
| standalone      |               250/s |                 325/s | Vẫn đủ VALID nhưng chỉ hoàn thành 286/s, p95 4,79 giây  |
| integration/lms |               400/s |                 625/s | Đủ VALID nhưng p95 1,085 giây. Ở 1.000/s có 377 lỗi 502 |

Mức cao nhất đã kiểm chứng của A gấp 1,6 lần B. Chưa xác định chính xác trần giữa hai nấc, không có cơ sở khẳng định tăng 2–3 lần ở mức chất lượng này. Độ trễ phát yêu cầu p95 dưới 2 ms ở các lượt liên tục. Thời gian từng đợt từ 10 đến 60 giây, không phải phép thử chạy bền.

| Bản             | Yêu cầu/s |  VALID | VALID/s |  p95 ms | CPU-giây/1.000 | GiB-giây/1.000 | Đỉnh MiB |
| --------------- | --------: | -----: | ------: | ------: | -------------: | -------------: | -------: |
| Phước           |     166,7 | 10.000 |   166,7 |     5,7 |          4,702 |          4,718 |      865 |
| Phước           |       400 | 10.000 |     400 |    15,7 |          3,915 |          2,133 |      896 |
| Phước           |       625 |  9.063 |   566,4 |   122,3 |          3,516 |          1,791 |      920 |
| Phước           |     1.000 |  5.934 |   593,3 |   993,4 |          3,609 |          1,835 |      886 |
| standalone      |     166,7 | 10.000 |   166,7 |    34,3 |          6,712 |          2,243 |      391 |
| standalone      |       250 | 10.000 |     250 |   376,2 |          6,019 |          1,612 |      420 |
| standalone      |       325 | 10.000 |   286,3 | 4.792,6 |          6,111 |          1,654 |      509 |
| integration/lms |     166,7 | 10.000 |   166,7 |     6,9 |          3,915 |          3,122 |      543 |
| integration/lms |       400 | 10.000 |     400 |   269,2 |          3,112 |          1,447 |      592 |
| integration/lms |       625 | 10.000 |     625 | 1.084,6 |           2,66 |          1,016 |      633 |
| integration/lms |     1.000 |  9.623 |     960 | 4.684,8 |          2,192 |           0,85 |      818 |

### Vì sao không dùng đợt ngắn làm cam kết

Ở nấc 1.000/s chỉ 3.000 người trong bài tăng tải, A và C đều xử lý đủ. Khi phát đủ 10.000 người ở cùng tốc độ, A chỉ nhận 59,34% và C nhận 96,23%. A có thể nhận nhanh hơn tốc độ ghi bằng chứng trong khoảng ngắn, rồi từ chối để giới hạn hàng đợi. B mất hai kết nối ở nấc 1.000/s. C có biến động khi vừa khởi động, p95 1.231 ms ở 250/s trong bài high so với 6,2 ms trong ramp. Các nấc này minh họa ảnh hưởng của lịch phát, trạng thái hệ thống và thời gian nghỉ.

| Bản             | Bài  | Yêu cầu/s | Người | VALID | VALID/s |  p95 ms | Chờ nền giây |
| --------------- | ---- | --------: | ----: | ----: | ------: | ------: | -----------: |
| Phước           | ramp |       100 | 1.000 | 1.000 |   100,1 |    10,4 |            2 |
| Phước           | ramp |       250 | 1.500 | 1.500 |   250,1 |     5,9 |            2 |
| Phước           | ramp |       400 | 2.000 | 2.000 |   399,9 |    10,6 |            2 |
| Phước           | ramp |       625 | 2.500 | 2.500 |   624,4 |    25,6 |            2 |
| Phước           | ramp |     1.000 | 3.000 | 3.000 |   996,7 |    56,1 |          3,5 |
| Phước           | high |       250 | 1.000 | 1.000 |     250 |    25,4 |            2 |
| Phước           | high |     1.000 | 2.500 | 2.500 |   994,2 |   176,1 |          3,5 |
| Phước           | high |     1.500 | 3.000 | 3.000 | 1.012,3 | 1.532,4 |          3,5 |
| Phước           | high |     2.200 | 3.500 | 3.500 | 1.081,4 |   1.646 |          4,3 |
| standalone      | ramp |       100 | 1.000 | 1.000 |     100 |    13,4 |            2 |
| standalone      | ramp |       250 | 1.500 | 1.500 |   249,8 |    58,6 |            2 |
| standalone      | ramp |       400 | 2.000 | 2.000 |   331,3 | 1.722,4 |            2 |
| standalone      | ramp |       625 | 2.500 | 2.500 |   338,3 | 3.883,1 |            2 |
| standalone      | ramp |     1.000 | 3.000 | 2.998 |   312,3 | 7.934,4 |            2 |
| integration/lms | ramp |       100 | 1.000 | 1.000 |     100 |     6,8 |            2 |
| integration/lms | ramp |       250 | 1.500 | 1.500 |     250 |     6,2 |            2 |
| integration/lms | ramp |       400 | 2.000 | 2.000 |   399,9 |    13,9 |            2 |
| integration/lms | ramp |       625 | 2.500 | 2.500 |   624,8 |    13,1 |            2 |
| integration/lms | ramp |     1.000 | 3.000 | 3.000 |   999,1 |    74,3 |            2 |
| integration/lms | high |       250 | 1.000 | 1.000 |     250 | 1.230,9 |            2 |
| integration/lms | high |     1.000 | 2.500 | 2.500 |   975,3 |   108,5 |            2 |
| integration/lms | high |     1.500 | 3.000 | 3.000 | 1.007,9 | 1.445,1 |            2 |
| integration/lms | high |     2.200 | 3.500 | 3.500 | 1.239,8 | 1.606,4 |            2 |

## 4. Quyết định triển khai

1. **Pilot 10.000 người/phút, ưu tiên gọn và ổn định.** Dùng standalone, phân tán thời điểm mở lớp, kiểm tra tải trên điện thoại thật và nhiều lớp. Đo lỗi 401/500 dưới tải trước khi mở rộng. Tránh đăng xuất hàng loạt chỉ dựa trên 401 nếu chưa phân biệt được lỗi phụ thuộc lúc xác thực.
2. **Cần giảm thời gian phản hồi ở tải dồn hoặc cần đầy đủ lịch sử từng attempt.** Phước có lợi thế về phản hồi và có cơ chế chủ động từ chối khi hàng đợi quá dài. Cần thiết kế lại hạn mức cho mạng dùng chung IP, thử cân lại CPU giữa API và worker, rồi đo lại trước khi tăng ngưỡng nhận. Không lấy tốc độ HTTP ngắn nhân lên thành số người/phút.
3. **Cần tích hợp LMS.** Giữ ranh giới adapter. Ưu tiên sửa khâu ghi từng người bằng ghi theo lô có đối chiếu roster và khả năng chạy lại, kiểm tra trạng thái sau timeout và thay dữ liệu mô phỏng trong báo cáo học vụ. Chạy lại thử nghiệm trước khi coi LMS là bản có thể dùng để chốt chuyên cần.
4. **Giới hạn kết luận.** Không tách được tác động riêng của Fastify, chữ ký, worker hay LMS khi so ba sản phẩm khác nhau. Thí nghiệm cho biết nên chọn cấu hình nào cho tải đã nêu. Chưa có phép thử cùng một codebase bật/tắt từng phần, mất máy, tải kéo dài nhiều giờ, nhiều lớp nhỏ hoặc xác thực nhà cung cấp thật.
