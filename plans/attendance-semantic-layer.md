# Kế hoạch truy vấn thống kê điểm danh với Prisma

Cập nhật ngày 18/12/2026. Admin và organizer dùng chung một cách tổng hợp dữ liệu đã lưu và dữ liệu tạm. Luồng ghi điểm danh giữ nguyên.

## Nguồn dữ liệu và tương thích

`GET /v0/attendance-sessions/statistics` giữ tham số, response và mã lỗi cũ. [Controller](../server/src/sessions/sessions.controller.ts) gọi [AnalyticsService.statistics](../server/src/analytics/analytics.service.ts) với phạm vi `all`, nhóm theo mã người dùng và bỏ phân trang nội bộ. Tổng và danh sách vắng được tính từ cùng tập nhóm. GET vẫn cho phép bỏ một hoặc cả hai mốc thời gian. Danh sách sắp theo mã người dùng và ID phiên tăng dần. POST không cho truyền `take: null`.

| `scope` trong POST | Phạm vi |
|---|---|
| `finalized` (mặc định) | Đã flush và hết hạn duyệt. Chỉ đọc PostgreSQL. |
| `provisional` | Đã mở nhưng chưa flush, kể cả khi vừa đóng hoặc đang chờ flush lại. |
| `all` | Toàn bộ phiên đã bắt đầu, trừ phiên bị hủy. |

Ví dụ xem đồng thời lượt đã chốt và tạm tính trong hai phiên.

```json
{
  "scope": "all",
  "select": {
    "total": true, "pending": true, "unmarked": true, "provisionalCount": true,
    "finalizedTotal": true, "finalizedAbsent": true, "finalizedExcused": true,
    "absentSessionIds": true
  },
  "groupBy": {"userCode": true},
  "where": {"sessionId": {"in": [12, 15]}},
  "orderBy": {"finalizedAbsent": "desc"}
}
```

- Lọc quyền, thời gian và phiên trong PostgreSQL trước khi đọc Redis. [LiveAttendanceSource](../server/src/analytics/infra/redis/live-attendance-source.ts) đọc nguyên tử từng lô tối đa 8 phiên bằng Lua. Mỗi dòng chỉ chứa ID phiên, ID người, trạng thái và hai cờ hiệu chỉnh, chờ duyệt.
- Trong transaction Repeatable Read, đọc lại các phiên chưa flush. Nếu phiên vừa flush, bỏ bản Redis và dùng PostgreSQL. Nếu thiếu dữ liệu cần thiết hoặc lệch roster, trả 503. Không có giao dịch nguyên tử chung giữa Redis và PostgreSQL hoặc giữa các lô Redis.
- Dùng `jsonb_to_recordset` và `UNION ALL` trước khi nhóm, đếm phân biệt, tính tỷ lệ, lọc nhóm, sắp xếp và phân trang. Mỗi truy vấn chốt một mốc `asOf`. Phiên đang mở hoặc đang chờ flush làm `provisional` của báo cáo bằng true, ngay cả khi lọc mã người không có kết quả.
- Với lượt vắng, hiệu chỉnh thủ công được ưu tiên. Nếu chưa hiệu chỉnh, còn hạn duyệt và có yêu cầu thì tính `pending`. Nếu chưa có yêu cầu và phiên đang mở thì tính `unmarked`. Các lượt còn lại giữ nguyên trạng thái.
- `provisionalCount` là số lượt chưa chốt ngoài `pending` và `unmarked`. `finalizedTotal`, `finalizedAbsent`, `finalizedExcused` chỉ tính phần đã flush. `absentSessionIds` trả mảng ID phiên vắng đã chốt, loại trùng và sắp tăng dần. Không dùng mảng trong `having` hay `orderBy`.

**Đối chiếu trước chuyển đổi.** So sánh kết quả với service cũ trên PostgreSQL và Redis tạm cho admin và organizer, mỗi vai trò 9 bộ lọc. Chuẩn hóa thứ tự người dùng trước khi so sánh. [Kiểm thử hồi quy](../server/test/analytics/unified.e2e-spec.ts) giữ kết quả mong đợi và mô phỏng flush xen giữa hai lần đọc. Dùng DB trống đã tạo schema, `POSTGRES_RECOVERY_TEST_URL` trùng `DATABASE_URL` và `REDIS_BUFFER_TEST_URL` riêng. Chạy `pnpm -C server test:e2e --runInBand unified`. Không dùng dữ liệu thật.

## Bản thử nghiệm đã triển khai

Mốc trước khi sửa code là `aad82b4`. Không cần migration, biến môi trường mới khi chạy ứng dụng hoặc dịch vụ Cube. Build `packages/shared` trước server và dashboard như các thay đổi shared khác.

**Thử trên dashboard.** Đăng nhập với quyền admin hoặc organizer. Trong Thống kê điểm danh, chọn “Phiên đã chốt (thử nghiệm)”, nhập đủ hai ngày rồi bấm “Xem báo cáo”. Đổi nhóm giữa tháng, ngày, mã người dùng, mã phiên hoặc ID đơn vị hiện tại. Bộ lọc mã người dùng và mã phiên vẫn áp dụng khi đổi nhóm. Mỗi trang có 20 nhóm. Chọn lại “Tất cả phiên đã mở” và bấm xem để quay về API cũ.

**Thử qua API.** Gửi JSON ở mục 2 với JWT như khi gọi API phiên. Dashboard hiển thị bốn chỉ số cố định, còn API cho phép chọn cả 18 trường thống kê và kết hợp nhiều chiều. Ví dụ sau trả về mỗi cặp đơn vị và tháng có ít nhất một lượt, chỉ giữ các nhóm có tỷ lệ tham dự dưới 80%.

```json
{
  "select": {"total": true, "attendanceRate": true},
  "groupBy": {"currentUnitId": true, "openAt": "month"},
  "where": {"openAt": {"gte": "2026-09-01T00:00:00+07:00", "lt": "2027-01-01T00:00:00+07:00"}},
  "having": {"attendanceRate": {"lt": 0.8}},
  "orderBy": {"attendanceRate": "asc"}
}
```

**Cách đọc code.** [Hợp đồng chung](../packages/shared/src/api/attendance-analytics/index.ts) quy định các trường công khai. [Bộ kiểm tra](../server/src/analytics/dto/attendance-analytics-query.dto.ts) kiểm tra JSON gốc, kể cả những trường thừa. [Service](../server/src/analytics/analytics.service.ts) xác định phạm vi từ JWT. [Repository](../server/src/analytics/infra/prisma/prisma-attendance-analytics.repository.ts) ánh xạ tên trường sang biểu thức SQL đã đăng ký. Giá trị lọc được bind riêng. Thêm một chỉ số cần cập nhật danh mục shared, biểu thức trong repository, miền giá trị khi lọc nếu khác số đếm hoặc tỷ lệ, và fixture kiểm thử.

Với truy vấn trên, SQL nhóm theo tháng mở phiên và đơn vị hiện tại rồi tính tỷ lệ trên từng nhóm. Điều kiện dưới 80% áp dụng ở truy vấn ngoài, sau khi tính đủ mẫu số. Các lần đọc PostgreSQL để đối soát roster và tổng hợp dùng cùng snapshot Repeatable Read. Mỗi câu lệnh có giới hạn 4 giây, transaction 10 giây. Phiên đã flush nhưng lệch roster trong phạm vi xét sẽ làm cả báo cáo trả 503, kể cả khi bộ lọc người dùng chỉ chọn một phần roster.

**Kiểm thử.** Đặt `ANALYTICS_TEST_DATABASE_URL` trỏ tới PostgreSQL thử nghiệm riêng rồi chạy `pnpm -C server test --runInBand analytics route-guards`. [Test HTTP](../server/test/analytics/postgres.spec.ts) dùng JWT ký bằng khóa thử, giả lập danh sách tài khoản, chạy SQL trên bảng tạm cùng kết nối. Nếu thiếu biến này, Jest bỏ qua nhóm PostgreSQL. Không dùng URL production.

**Đo nhanh PostgreSQL 16 trước khi hợp nhất hai nguồn.** Một lượt EXPLAIN (ANALYZE, BUFFERS) trên bảng tạm, 1.464 phiên × 200 người, 10 organizer, nhóm theo tháng với total, absent, attendanceRate. Thời gian dưới đây tính bằng ms, chưa gồm HTTP, lấy kết nối và trả kết quả.

| Phạm vi | Ngày | Đối soát | Tổng hợp |
|---|---:|---:|---:|
| Admin | 30 | 41 | 40 |
| Organizer | 30 | 5 | 2 |
| Admin | 366 | 461 | 174 |
| Organizer | 366 | 54 | 43 |

Đây là phép đo trên dữ liệu giả, chưa kiểm thử đồng thời. Trước khi dùng rộng rãi cần đối chiếu phiên cũ trên dữ liệu thực, đặc biệt phiên thiếu roster, và kiểm tra chi phí đối soát dưới tải.

## Kết quả cần đạt

Một route `POST /v0/attendance/analytics/query` trả lời được cả ba câu hỏi sau bằng cùng một tập định nghĩa nghiệp vụ.

| Câu hỏi | select | groupBy | Điều kiện |
|---|---|---|---|
| Bao nhiêu lượt có mặt, vắng và tỷ lệ có mặt là bao nhiêu? | attended, absent, attendanceRate | bỏ qua | Theo khoảng ngày |
| Ai vắng từ 3 buổi? | absent, total, attendanceRate | userCode | absent ≥ 3, sắp xếp giảm dần |
| Tỷ lệ có mặt từng tháng của mỗi đơn vị hiện tại? | attendanceRate | currentUnitId, tháng mở phiên | Theo học kỳ |

API dùng object theo phong cách Prisma. Giữ ý tưởng định nghĩa chỉ số nghiệp vụ tập trung của Cube. NestJS kiểm tra quyền và yêu cầu, Prisma gửi SQL có tham số, PostgreSQL tổng hợp. Chưa cần dịch vụ, ORM hoặc bảng mới.

## 1. Chốt dữ liệu trước khi viết truy vấn

Một dòng đầu vào tương ứng một cặp `(sessionId, userId)` duy nhất trong [schema](../server/prisma/schema.prisma). Dùng toàn bộ roster đã ghi thành record, kể cả người chưa từng check-in. Không suy số vắng từ log, không đếm số lần thử.

- Lọc theo `openAt >= from AND openAt < until`. Bắt buộc cả hai mốc ISO 8601 có offset. Nhóm ngày/tháng theo `Asia/Ho_Chi_Minh` cho bản đầu. Khi dùng SQL kiểm tra kiểu cột và quy ước UTC của Prisma trước khi chuyển múi giờ.
- Luôn loại `cancelled`. Trạng thái còn lại tính từ giờ mở và đóng. Một phiên đã hoàn tất vẫn có thể lưu `pending`. Phạm vi `finalized` dùng `flushedAt IS NOT NULL` và `closeAt <= asOf - REVIEW_RESOLUTION_WINDOW_MS`. Theo lịch bình thường hệ thống chỉ flush sau hạn duyệt 10 phút. Với phiên cũ có roster SQL NULL, yêu cầu tối thiểu một record theo cách kiểm tra của GET cũ.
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

## 2. Hợp đồng object query

Đường dẫn và xác thực giữ nguyên. Payload `measures/dimensions/filters` của bản thử nghiệm trước đã được thay thế. Client cũ gọi analytics cần cập nhật cùng server. API `GET /v0/attendance-sessions/statistics` không thay đổi.

Ví dụ tìm người vắng từ ba buổi trong tháng 12 theo giờ Việt Nam. Có thể gửi trực tiếp JSON này hoặc truyền object vào `attendanceSessionsApi.analytics()`.

```json
{
  "select": {"absent": true, "total": true, "attendanceRate": true},
  "groupBy": {"userCode": true},
  "where": {
    "openAt": {"gte": "2026-12-01T00:00:00+07:00", "lt": "2027-01-01T00:00:00+07:00"}
  },
  "having": {"absent": {"gte": 3}},
  "orderBy": {"absent": "desc"},
  "take": 50,
  "skip": 0
}
```

Phản hồi minh họa theo `ApiResponse<T>`.

```json
{
  "success": true,
  "data": {
    "scope": "finalized",
    "provisional": false,
    "asOf": "2027-01-02T00:00:00Z",
    "rows": [
      { "userCode": "P012", "absent": 3, "total": 10, "attendanceRate": 0.7 }
    ],
    "hasMore": false
  }
}
```

### TypeScript

```ts
const query = {
  select: { absent: true, attendanceRate: true },
  groupBy: { userCode: true },
  where: {
    openAt: { gte: '2026-12-01T00:00:00+07:00', lt: '2027-01-01T00:00:00+07:00' },
    sessionId: { in: [1, 2, 3] }
  },
  having: { absent: { gte: 1 } },
  orderBy: { absent: 'desc' }
} satisfies AttendanceAnalyticsQuery;

const result = await attendanceSessionsApi.analytics(query);
type Row = (typeof result.rows)[number];
// { absent: number; attendanceRate: number | null; userCode: string }
```

Truyền object trực tiếp hoặc dùng `satisfies` khi lưu thành biến để giữ tên trường cụ thể. Khai báo biến bằng kiểu rộng `const q: AttendanceAnalyticsQuery` sẽ mất thông tin cột đã chọn. Hàm client suy ra hai kiểu từ `select` và `groupBy`. `NoInfer` ngăn `having` và `orderBy` tự thêm cột vào kiểu kết quả. Kiểu của khóa nhóm động có thể là tùy chọn. Xem [kiểm thử biên dịch](../client/admin-dashboard/src/api/attendance-analytics.typecheck.ts).

- `select` chọn ít nhất một chỉ số với giá trị `true`. `groupBy` tùy chọn, nhận `userCode`, `sessionId`, `currentUnitId` với giá trị `true` và `openAt` với `day` hoặc `month`. Kết quả dùng khóa `openAt` dạng `YYYY-MM-DD` hoặc `YYYY-MM`.
- Nếu có `where.sessionId` có thể bỏ khoảng ngày. Khi lọc thời gian, `where.openAt` cần `gte` và `lt`. Các trường còn lại trong `where` dùng `equals` hoặc `in` trước tổng hợp. Mã người là chuỗi, ID phiên và đơn vị là số nguyên dương. `having` chỉ áp dụng cho chỉ số đã chọn, hỗ trợ `equals`, `gt`, `gte`, `lt`, `lte` với giá trị số. Các điều kiện kết hợp bằng AND.
- Giới hạn 366 ngày, 10 điều kiện ngoài khoảng thời gian, 100 giá trị mỗi `in`, `take` mặc định 100 và tối đa 500, `skip` từ 0 đến 10.000. `orderBy` chỉ dùng cột đầu ra với `asc` hoặc `desc`. Server thêm khóa nhóm còn thiếu để sắp xếp ổn định và đọc thêm một dòng để tính `hasMore`.
- Khi rỗng và không nhóm, trả một dòng với count bằng 0 và rate bằng null trước lọc measure. Khi có nhóm, trả `rows: []`. Không tự sinh các tháng trống.
- Dùng `JwtAuthGuard`, `RolesGuard` như [statistics](../server/src/sessions/sessions.controller.ts). Admin xem toàn bộ phạm vi hợp lệ. Luôn AND thêm `s.created_by = viewer.userId` từ JWT cho organizer, kể cả khi client chỉ định sessionId. Phiên ngoài quyền cho kết quả như không có dữ liệu. Participant nhận 403. Không cho client ghi đè quyền, biểu thức SQL hoặc tên bảng.

## 3. Bảng nghiệm thu tối thiểu

| Tình huống | Kỳ vọng |
|---|---|
| Phiên A có 1 present, phiên B có 1 late, 1 absent, 1 excused | total 4, attended 2, attendanceRate 0,5, completionRate 0,75, absenceRate 0,25 |
| Cùng người có mặt ở A và đi muộn ở B | userCount 3, sessionCount 2 trên fixture trên |
| Với finalized, phiên chưa mở, đang mở, hủy, chưa flush hoặc còn hạn duyệt | Không đóng góp vào cả tử và mẫu |
| Hết hạn duyệt đúng tại asOf, đã flush | Được tính. Sửa absent thành present thì truy vấn sau phản ánh thay đổi |
| Phiên mở đúng from, đúng until, sát nửa đêm giờ Việt Nam | Bao gồm from, loại until, nhóm đúng ngày/tháng |
| Lọc absent ≥ 3 với người vắng 2 và 3 buổi | Chỉ người vắng 3 buổi, total vẫn gồm cả lượt có mặt |
| Organizer lọc ID phiên của người khác, participant gọi API, thiếu JWT | Lần lượt không có dữ liệu thuộc quyền, 403, 401 |
| Member hoặc sort chứa SQL, mã người dùng chứa dấu nháy | Từ chối cú pháp lạ, mã hợp lệ luôn được bind như dữ liệu |
| Hai nhóm bằng điểm, lật trang khi dữ liệu ổn định | Không lặp hoặc mất dòng |

## 4. Để sau khi có nhu cầu

Chỉ thêm metadata endpoint khi có client cần tự khám phá danh mục. Chưa làm trình tạo báo cáo, cache, bảng tổng hợp hay snapshot đơn vị/tag. Nếu cần tái hiện đúng đơn vị tại từng buổi, phải thiết kế lưu lịch sử trước khi công bố chỉ số đó.
