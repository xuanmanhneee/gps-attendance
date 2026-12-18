# Kế hoạch truy vấn thống kê điểm danh với Prisma

Đề xuất ngày 18/12/2026. Phạm vi đầu tiên là báo cáo các phiên đã chốt cho admin và organizer. Giữ nguyên API hiện tại và luồng ghi điểm danh.

## Kết quả cần đạt

Một route `POST /v0/attendance/analytics/query` trả lời được cả ba câu hỏi sau bằng cùng một tập định nghĩa nghiệp vụ.

| Câu hỏi | measures | dimensions | Điều kiện |
|---|---|---|---|
| Bao nhiêu lượt có mặt, vắng và tỷ lệ có mặt là bao nhiêu? | attended, absent, attendanceRate | [] | Theo khoảng ngày |
| Ai vắng từ 3 buổi? | absent, total, attendanceRate | userCode | absent ≥ 3, sắp xếp giảm dần |
| Tỷ lệ có mặt từng tháng của mỗi đơn vị hiện tại? | attendanceRate | currentUnitId, tháng mở phiên | Theo học kỳ |

Mượn [cách mô tả truy vấn của Cube](https://cube.dev/docs/product/apis-integrations/rest-api/query-format) cho một mô hình duy nhất tên `attendance`. Không cam kết tương thích SDK. NestJS kiểm tra quyền và yêu cầu, Prisma gửi SQL có tham số, PostgreSQL tổng hợp. Chưa cần dịch vụ, ORM hoặc bảng mới.

## 1. Chốt dữ liệu trước khi viết truy vấn

Một dòng đầu vào tương ứng một cặp `(sessionId, userId)` duy nhất trong [schema](../server/prisma/schema.prisma). Dùng toàn bộ roster đã ghi thành record, kể cả người chưa từng check-in. Không suy số vắng từ log, không đếm số lần thử.

- Lọc theo `openAt >= from AND openAt < until`. Bắt buộc cả hai mốc ISO 8601 có offset. Nhóm ngày/tháng theo `Asia/Ho_Chi_Minh` cho bản đầu. Khi dùng SQL kiểm tra kiểu cột và quy ước UTC của Prisma trước khi chuyển múi giờ.
- Chỉ lấy `status = closed`, `flushedAt IS NOT NULL` và `closeAt <= asOf - REVIEW_RESOLUTION_WINDOW_MS`. Chốt một giá trị `asOf` phía server cho cả truy vấn. Dùng hằng số [shared](../packages/shared/src/types/attendance/attendance-record.types.ts) theo [quy tắc duyệt](../server/src/reviews/attendance-review.constants.ts), hiện là 10 phút. Loại cả phiên trong thời hạn duyệt, kể cả khi không có yêu cầu chờ. Đây là lựa chọn bảo thủ để không cần đọc Redis.
- [Luồng flush](../server/src/records/infra/redis/prisma-attendance-record.repository.ts) kiểm tra roster và đặt mốc flush trong transaction. Trước khi bật API, đối soát các phiên cũ đã flush với tập user ID thực tế, gồm cả trường hợp đủ số lượng nhưng sai người. Xử lý dữ liệu thiếu hoặc sai trước khi mở phạm vi tương ứng. Nếu không bảo đảm được điều kiện này, thêm kiểm tra theo lô cùng snapshot và trả lỗi khi lệch. Không trả số liệu một phần như thể đã đủ.
- Đọc trạng thái mới nhất tại lúc truy vấn. Sửa điểm danh sau chốt có thể làm đổi số lịch sử. `asOf` là thời điểm xét điều kiện, không phải khả năng xem lại dữ liệu tại một thời điểm bất kỳ.
- `currentUnitId` lấy từ `users.unit_id` hiện tại. Người chuyển đơn vị sẽ làm thay đổi phân nhóm quá khứ. Tạm hoãn nhóm theo tag vì quan hệ nhiều-nhiều có thể nhân số lượt. Nếu chỉ lọc tag sau này, ưu tiên `EXISTS` và kiểm tra quyền sở hữu tag.

| Measure | Công thức trên các dòng hợp lệ |
|---|---|
| total | Số lượt người × phiên thực tế, mỗi cặp tính một lần |
| present, late, absent, excused | Đếm theo từng trạng thái tương ứng |
| attended | present + late |
| attendanceRate | attended / total |
| completionRate | (attended + excused) / total |
| absenceRate | absent / total |
| userCount, sessionCount | Đếm ID phân biệt trên các record đã chọn |

Giữ cách tính [attendanceSummary](../packages/shared/src/types/attendance/attendance-record.types.ts) trên cùng tập dữ liệu. Vắng có phép nằm trong mẫu số. Chia số thực, trả tỷ lệ 0–1, không làm tròn trước khi lọc. Tính lại từ tổng từng nhóm, không lấy trung bình tỷ lệ. Phiên roster rỗng không đóng góp vào `sessionCount`.

## 2. Hợp đồng đề xuất

Ví dụ tìm người vắng từ ba buổi trong tháng 12 theo giờ Việt Nam.

```json
{
  "measures": ["attendance.absent", "attendance.total", "attendance.attendanceRate"],
  "dimensions": ["attendance.userCode"],
  "timeDimensions": [{
    "dimension": "attendance.openAt",
    "dateRange": ["2026-12-01T00:00:00+07:00", "2027-01-01T00:00:00+07:00"]
  }],
  "filters": [
    { "member": "attendance.absent", "operator": "gte", "values": [3] }
  ],
  "order": { "attendance.absent": "desc" },
  "limit": 50,
  "offset": 0
}
```

Phản hồi minh họa theo `ApiResponse<T>`.

```json
{
  "success": true,
  "data": {
    "scope": "finalized",
    "asOf": "2027-01-02T00:00:00Z",
    "rows": [
      { "attendance.userCode": "P012", "attendance.absent": 3, "attendance.total": 10, "attendance.attendanceRate": 0.7 }
    ],
    "hasMore": false
  }
}
```

- Yêu cầu ít nhất một measure. Dimensions cho phép `userCode`, `sessionId`, `currentUnitId`. Đúng một time dimension `openAt`. Bỏ `granularity` để chỉ lọc, thêm `day` hoặc `month` để nhóm. Trả khóa `attendance.openAt.month` dạng `YYYY-MM` hoặc `attendance.openAt.day` dạng `YYYY-MM-DD`.
- Kết hợp các filter bằng AND. Dimension dùng `equals` hoặc `in` trước tổng hợp. Measure đã chọn dùng `equals`, `gt`, `gte`, `lt`, `lte` sau tổng hợp. Kiểm tra kiểu, số giá trị và miền hợp lệ theo member. Không lọc trạng thái trực tiếp để tránh vô tình thay đổi mẫu số.
- Đề xuất giới hạn ban đầu 366 ngày, 10 filter, 100 giá trị mỗi `in`, 100 dòng mặc định, tối đa 500 dòng, offset 0–10.000. Từ chối member lạ, trùng, thuộc tính thừa và hướng sort ngoài `asc/desc`. Chỉ sort theo cột đầu ra, nối thêm các khóa nhóm còn thiếu để thứ tự ổn định. Đọc thêm một dòng để tính `hasMore`.
- Khi rỗng và không nhóm, trả một dòng với count bằng 0 và rate bằng null trước lọc measure. Khi có nhóm, trả `rows: []`. Không tự sinh các tháng trống.
- Dùng `JwtAuthGuard`, `RolesGuard` như [statistics](../server/src/sessions/sessions.controller.ts). Admin xem toàn bộ phạm vi hợp lệ. Luôn AND thêm `s.created_by = viewer.userId` từ JWT cho organizer, kể cả khi client chỉ định sessionId. Phiên ngoài quyền cho kết quả như không có dữ liệu. Participant nhận 403. Không cho client truyền scope, biểu thức SQL hoặc tên bảng.

## 3. Chia công việc theo PR

### PR 1 — Hợp đồng và dữ liệu kiểm thử

- [ ] Khai báo danh mục member, kiểu request/response tại `packages/shared/src/api/attendance-analytics/`, export qua index của package. Thêm `AttendanceAnalyticsErrorCode` tại `api/response/error_codes/attendance-analytics-error.codes.ts` cho truy vấn sai, vượt giới hạn và dữ liệu không khả dụng. Tái sử dụng lỗi auth sẵn có.
- [ ] Trong `server/src/attendance-analytics/`, tạo DTO lồng nhau, service, interface repository và DI token. Dùng mock trong test để xác minh scope, mốc thời gian và lỗi trước khi chạm DB. Chưa công bố route khi chưa có repository thật.
- [ ] Tạo fixture chung gồm hai organizer, nhiều phiên, roster rỗng, người lặp lại, phiên đang duyệt và bản ghi đã sửa. Đối soát roster cũ trên môi trường thử nghiệm.

**Đạt khi** request mẫu hợp lệ, truy vấn sai bị chặn trước repository và test chứng minh client không thể ghi đè phạm vi.

### PR 2 — Truy vấn PostgreSQL và route NestJS

- [ ] Tạo `infra/prisma/prisma-attendance-analytics.repository.ts`. Ánh xạ từng member được phép sang mảnh `Prisma.sql` cố định trong repository. Shared chỉ chứa hợp đồng công khai. Kiểm thử danh mục shared khớp các ánh xạ.
- [ ] Dùng `attendance_records r JOIN attendance_sessions s`, chỉ join `users u` khi cần code hoặc đơn vị. Dựng WHERE theo quyền, phiên, ngày và filter dimension. GROUP BY theo khóa đã chọn, dùng `COUNT(*) FILTER (...)`, `COUNT(DISTINCT ...)` và `NULLIF` cho tỷ lệ. Dùng truy vấn ngoài để lọc và sort theo alias measure, tương đương HAVING.
- [ ] Ghép bằng `Prisma.sql`, `Prisma.join` và `$queryRaw`. Bind mọi giá trị, chỉ dùng biểu thức, alias và hướng sort do server định nghĩa. Kiểm tra COUNT kiểu bigint trước khi chuyển sang JSON number. Áp timeout truy vấn phù hợp sau khi đo.
- [ ] Đăng ký controller, service và provider qua token trong `AttendanceAnalyticsModule`, import ở `AppModule`. Đặt HTTP 200 cho POST đọc dữ liệu. Kiểm thử tích hợp PostgreSQL thật và e2e với guard.

**Đạt khi** cả ba câu hỏi dùng cùng route, số truy vấn DB không tăng theo số phiên, không gọi `getDetail()` từng phiên và không đọc Redis. Đo `EXPLAIN (ANALYZE, BUFFERS)` trên dữ liệu thử cho admin và organizer ở 30/366 ngày trước khi cân nhắc index.

### PR 3 — Đối chiếu và đưa vào dashboard

- [ ] So sánh với [SessionQueryService.statistics](../server/src/sessions/session-query.service.ts) trên cùng các phiên đủ điều kiện. Không so trực tiếp toàn khoảng khi còn phiên tạm tính.
- [ ] Thêm hàm API trong dashboard và dùng thử cho bảng người vắng hoặc biểu đồ tháng với nhãn “Phiên đã chốt”, nêu rõ thời hạn duyệt. Không thay toàn bộ `StatisticsPage.tsx`. Trang hiện tại còn cần `pending`, `unmarked`, `provisional` và danh sách ID phiên vắng.
- [ ] Giữ `GET /v0/attendance-sessions/statistics` và luồng mobile như cũ. Nếu số liệu lệch, ngừng dùng khối báo cáo mới, giữ báo cáo hiện tại và đối soát. Không có migration cần hoàn tác trong phạm vi dự kiến.

**Đạt khi** báo cáo ghi rõ phạm vi, dashboard xử lý được null, rỗng, lỗi và phân trang, kiểm thử hồi quy API cũ vẫn qua.

## 4. Bảng nghiệm thu tối thiểu

| Tình huống | Kỳ vọng |
|---|---|
| Phiên A có 1 present, phiên B có 1 late, 1 absent, 1 excused | total 4, attended 2, attendanceRate 0,5, completionRate 0,75, absenceRate 0,25 |
| Cùng người có mặt ở A và đi muộn ở B | userCount 3, sessionCount 2 trên fixture trên |
| Phiên mở, hủy, pending, chưa flush hoặc còn hạn duyệt | Không đóng góp vào cả tử và mẫu |
| Hết hạn duyệt đúng tại asOf, đã flush | Được tính. Sửa absent thành present thì truy vấn sau phản ánh thay đổi |
| Phiên mở đúng from, đúng until, sát nửa đêm giờ Việt Nam | Bao gồm from, loại until, nhóm đúng ngày/tháng |
| Lọc absent ≥ 3 với người vắng 2 và 3 buổi | Chỉ người vắng 3 buổi, total vẫn gồm cả lượt có mặt |
| Organizer lọc ID phiên của người khác, participant gọi API, thiếu JWT | Lần lượt không có dữ liệu thuộc quyền, 403, 401 |
| Member hoặc sort chứa SQL, mã người dùng chứa dấu nháy | Từ chối cú pháp lạ, mã hợp lệ luôn được bind như dữ liệu |
| Hai nhóm bằng điểm, lật trang khi dữ liệu ổn định | Không lặp hoặc mất dòng |

## 5. Để sau khi có nhu cầu

Chỉ thêm metadata endpoint khi có client cần tự khám phá danh mục. Chưa làm trình tạo báo cáo, cache, bảng tổng hợp, dữ liệu live hay snapshot đơn vị/tag. Nếu cần tái hiện đúng đơn vị tại từng buổi, phải thiết kế lưu lịch sử trước khi công bố chỉ số đó.
