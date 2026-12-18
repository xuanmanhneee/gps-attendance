# PERM-00 · Mốc phân quyền trước chuyển đổi

18/12/2026 · [Kế hoạch](phan-quyen-sdk.md) · [84 route và ca kiểm thử](perm-00-http.md) · [Chỉ mục role theo file và dòng](perm-00-role.md) · [SDK-00](sdk-00.md)

**Đã hoàn thành khảo sát.** Giữ nguyên hành vi đang chạy. Những thay đổi dưới đây là đề xuất để chốt ở PERM-01. Hai điểm cần quyết định trước khi seed là mức truy cập của organizer vào thiết bị và danh sách phiên toàn hệ thống.

## Mốc có thể tái hiện

| Kiểm thử chạy lại | Standalone | Integration |
|---|---|---|
| Git SHA | `620d42588d85471132cfbaaa4f58becc136461b5` | `dfaaeb79912f7be876608ddef3a6b56a4cbaaea2` |
| Jest server, gồm auth, guard và check-in | 375 đạt, 9 tách riêng | 400 đạt, 9 tách riêng |
| PostgreSQL analytics tách riêng | 9/9 | 9/9 |
| Jest e2e | 3/3 | 3/3 |
| attendance-client tại SHA | 14/14 | 14/14 |
| Router LMS qua Deno | Không có | 19/19 |
| OpenAPI tại mốc SDK-00 | 72 method + path | 84 method + path |

Số ca đạt trùng SDK-00 cho các bộ chạy lại. Có 46 decorator Roles trong 11 controller, không tương đương 46 endpoint. Các controller chung giữ cùng guard và route. Dòng 12 ở Standalone còn ghi cờ audit trước phản hồi để lượt kế tiếp thấy điểm mới. Khi hợp nhất cần giữ hành vi này. Ca 503 do thiếu record và cảnh báo Redis giả lập nằm trong các test đạt.

**Cách chạy lại** trên Windows với Node 24.18.0 và pnpm 11.12.0

1. Dùng `git archive` từng SHA vào thư mục trống ngoài source đang chỉnh. Chạy `pnpm install --offline --frozen-lockfile --ignore-scripts`, `pnpm build:shared` và `pnpm -C server exec prisma generate`.
2. Mỗi SHA có PostgreSQL 16 Alpine và Redis 7.4 Alpine tạm, cổng loopback riêng, không gắn volume demo. Dùng biến môi trường của `.github/workflows/attendance.yml` với URL fixture, Redis DB 11/12, NODE_ENV=test và INTEGRITY_MODE=off. Chạy `pnpm -C server exec prisma migrate deploy`, `pnpm -C packages/attendance-client test`, `pnpm -C server test --runInBand`, `pnpm -C server test:e2e --runInBand`.
3. Với DB PostgreSQL mới cho mỗi SHA, migrate rồi đặt ANALYTICS_TEST_DATABASE_URL trùng DATABASE_URL của DB mới. Chạy `pnpm -C server test --runInBand --runTestsByPath test/analytics/postgres.spec.ts`. Đã dừng các container sau thử nghiệm.
4. Cài offline workspace riêng `demo/lms` trước `deno task test`. Lần đầu thiếu @types/node, Deno tự sửa manifest ở bản tạm khiến tsconfig mobile bị nạp. Đã khôi phục package.json từ archive sau khi cài và chạy đạt trên manifest gốc.

**Thay đổi ngoài mốc** ghi nhận lúc bắt đầu trên standalone, không đưa vào phép đo

- AuthService, LocalStrategy và hai spec auth đang điều chỉnh giới hạn đăng nhập. Trên SHA, LocalStrategy gọi beginAttempt và recordSuccess. Bản làm việc chuyển trách nhiệm sang service.
- Workflow standalone, package.json gốc, lockfile, package.json của attendance-client, sdk/, tsconfig.sdk.json và hai file test client đang thay đổi. Chỉ so với 14 test gốc, không gộp 3 test bổ sung hay SDK đóng gói vào kết quả.
- Benchmark saturation gồm classes.cjs, run.ps1, stress.cjs, báo cáo analytics 18/12 và các tài liệu README, sdk-00, sdk-01, sdk-diem-danh, phan-quyen-sdk trong plans. Worktree integration/lms sạch.

## Ma trận hồi quy Standalone Adapter

Dùng ID trong [bảng HTTP](perm-00-http.md). Với mỗi hàng tạo phiên hợp lệ, kiểm tra các ID cho qua guard, mọi ID JWT còn lại phải từ chối. Sau guard vẫn xét điều kiện ở từng dòng. Đây là đầu vào để viết test theo bảng, chưa phải kết quả chạy 84 cặp ca mới.

| Nhóm seed ở adapter | ID qua JWT và metadata | Đăng nhập và refresh |
|---|---|---|
| admin | 00–02, 04, 22–27, 29–32, 44, 46–47, 49, 59–71 | 05–06, từ chối 08–09 |
| organizer | 02, 04, 13–15, 22, 25, 27, 29–31, 33–35, 38–45, 47–60, 63, 66–68, 70–71 | 05–06, từ chối 08–09 |
| participant | 11–12, 16–21, 30–31, 36–37, 47, 67–68 | 08–09, từ chối 05–06 |
| Không JWT | Không qua route J. 03 và 28 công khai | 07 và 10 thu hồi theo refresh token, không yêu cầu JWT |

- JWT cũ đòi sub hợp lệ, tài khoản active, role khớp người dùng khi tra theo lô. Fixture dùng User.id khác Account.id. Thử token sai, khóa sau login, refresh đã xoay và logout lặp. Admin không mặc nhiên tạo phiên hay check-in.
- Dòng 31, **bảng hành động R**. P có `risk.explain` cho cờ của mình. O có `risk.refer` trong phiên mình tạo. A có `risk.confirm`, `risk.dismiss`, `risk.clear`, `risk.lock`, `risk.unlock` trên toàn nguồn. Test chéo mọi action còn lại. Giữ trạng thái, ngưỡng LOCK, lọc referral và ẩn explanation theo nghiệp vụ. Tách điều kiện người có thể bị khóa khỏi quyền thao tác khóa.
- Swagger ở `/api-docs` và tài liệu JSON/YAML do SwaggerModule sinh ngoài controller. Thử production mặc định tắt, bật tường minh mới có tài liệu. Giữ CORS preflight tách khỏi thao tác nghiệp vụ.

## Bộ ca tương ứng cho Core

Dùng hai nguồn X và Y cùng mã U01, S01. Trong X có người tạo U01, người được giao U02, thành viên U03, người ngoài U04, hai đơn vị ngang cấp và một đơn vị con. Tạo phiên pending, mở, đóng, hủy, đang flush và hai tag khác chủ. Dữ liệu đầu vào chỉ gồm nguồn đã xác thực, subject, grants và quan hệ thật. Không cần bảng nhóm hay role.

| Ca | Dữ liệu cho phép | Biến thể từ chối hoặc kết quả cần giữ |
|---|---|---|
| C1 · Mọi dòng nghiệp vụ | Chạy mỗi dòng HTTP với đúng mã và phạm vi, fixture thỏa cột cho phép | Bỏ grant, đổi nguồn, đổi ID, mã lạ, hết phân công. Không ghi DB, buffer, job hay tạo nonce nghiệp vụ khi bị chặn |
| C2 · Đọc và ghi | U02 đọc toàn nguồn, chỉ sửa S01 khi có phân công | Sửa S02 bị chặn. Thu hồi phân công rồi gửi lại phải bị chặn dù phiên đăng nhập còn hạn |
| C3 · Roster | U03 có attendance.checkin và có record của phiên mở | Chỉ có grant hoặc chỉ có roster đều thiếu. Thu hồi giữa challenge và submit. Không ghi trùng khi retry |
| C4 · Duyệt và thiết bị | Người duyệt có review.decide, đúng phiên, đúng reviewId, xác nhận trực tiếp khi approve | Tự duyệt, reviewId cũ, vượt hạn. Thiếu device.trustFromReview không được đổi trust. Giữ kết quả duyệt nếu cập nhật thiết bị thất bại sau khi ghi |
| C5 · Phạm vi truy vấn | Lọc trước count, trang, live, analytics, lịch sử và báo cáo | Không lộ người khác qua trường nhạy cảm, cache, file Excel tạo tại client hay dữ liệu tổng hợp. Unit không tự bao gồm đơn vị con |
| C6 · Tích hợp | Kết nối X có quyền tối đa, subject thuộc X và được giao đúng phiên | Khóa Y, grant vượt trần, app tự truyền danh tính, job thiếu quyền hoặc mã trùng nguồn khác bị từ chối. Không hạ xuống chế độ máy chủ |
| C7 · Bình đẳng giữa adapter | Hai backend tạo cùng ngữ cảnh hợp lệ từ chính sách khác nhau | Kết quả Core giống nhau. Đổi tên nhóm bên ngoài không làm đổi quyền. Hồ sơ và DTO đồng bộ không được tự cấp quyền |

Dòng 00–01 và 05–10 kiểm thử ở adapter, không đưa login hay quản lý tài khoản vào Core. Probe có test vận hành riêng. Các ca C1–C7 mở rộng bộ hiện có trong `server/test/security/route-guards.spec.ts`, auth, sessions, check-in, risk, device-trust, analytics, integration và `standalone.e2e-spec.ts`.

## Job, đường gọi trực tiếp và dữ liệu ngoài controller

| Chủ thể và điểm vào | Điều kiện hiện tại và dữ liệu chạm tới | Ca cần giữ hoặc bổ sung |
|---|---|---|
| Worker RedisJobSchedulerService.tick, 10 giây | Claim job đến hạn, lease, gia hạn và retry. SessionsService.onModuleInit đăng ký hai handler | Chỉ chấp nhận loại job đã đăng ký, nguồn và phiên khớp. Thử hai worker và job phát lại |
| Worker attendance:init-roster hoặc initializeNow | initializeRoster đọc lại phiên, mốc giờ, criteria, trạng thái khởi tạo, resolveUserIds, snapshot, RecordsService.initializeForSession, preload thiết bị | Đổi lịch khi đang lọc, hủy, thiếu criteria và chạy trùng. Không dùng quyền người gọi cũ để mở rộng roster |
| Worker attendance:flush | flushIfDue đọc lại closeAt và cửa sổ duyệt. RecordsService.flushSessionToDb khóa snapshot trước khi lưu và dọn buffer | Trước hạn phải lên lịch lại. Lỗi DB giữ dữ liệu. Phiên hủy đi qua cleanupCancelled, không ghi lại dữ liệu đã hủy |
| Worker reconcileOverdue 60 giây, recoverSchedules 15 giây | Quét phiên quá hạn hoặc lịch chưa xác nhận, tạo lại job, cập nhật TTL review, dọn phiên hủy | Lịch cũ, restart và Redis lỗi không được xác nhận nhầm lịch hoặc chạy khác nguồn |
| RedisRecordBuffer.onModuleInit, DeviceTrustService.flushSeen 5 giây | Quét attendance:buffer để khôi phục chỉ mục. Đọc ZSET thiết bị, ghi recordSeen rồi dọn theo batch | Không nhận buffer nguồn khác, không mất seen mới hơn khi batch cũ hoàn thành |
| Người dùng qua SessionsService, SessionQueryService và UserFilterService | Danh sách, chi tiết, lịch và notices đọc DB, criteria, record Redis/DB và review. resolveUserIds hợp include rồi trừ exclude theo cây đơn vị, mã và tag. findUserIdsByTag nội bộ không nhận actor | Xác minh tag và phạm vi trước cả preview, tạo, sửa, init. Phân biệt cây tiêu chí với giới hạn quyền. Không trả danh sách thiếu khi buffer không nhất quán |
| Người dùng qua CheckInService, ReviewsService, RecordsService | Nonce, giới hạn lượt, tín hiệu, thiết bị, claim và markPresent. resolveReview cập nhật record, ghi lịch sử, có thể gọi trustFromReview. Audit qua requestAudit và AuditLogService.record | Giữ ràng buộc người dùng, phiên, thiết bị, fingerprint và reviewId. Lỗi lịch sử phải đối soát khi flush. Duyệt không mặc nhiên cấp trust |
| Người dùng qua AnalyticsService và repository | Điều kiện creator trước tổng hợp, LiveRecordSource đọc snapshot buffer và review, đối chiếu PostgreSQL khi flush | Đổi trạng thái trong lúc truy vấn, không đếm trùng. Kiểm tra riêng audit 04 và trường nhạy cảm ở 30 |
| Backend qua IntegrationService và IntegrationAnalyticsService | Tra link externalId, fingerprint chống tạo trùng. cancelSession truyền session.createdBy. Analytics dựng viewer organizer từ link. Proxy mobile gọi thẳng getMySessions, issueChallenge và checkIn | Phải kiểm tra actor thật trước service, kể cả gọi thẳng. Thử sai owner, không có link, xung đột payload, trùng mã khác nguồn. Không dùng creator thay cho bằng chứng ủy quyền |
| LMS main.ts, gateway, outbox | integration.drain mỗi 5 giây, cảnh báo học vụ và thông báo mở phiên. Đối soát session/cancel bằng externalId | Job đồng bộ dùng quyền máy chủ giới hạn. Retry thay mặt người dùng kiểm tra lại phân công. Không áp kết quả cũ sau đổi lớp hoặc hủy |

## Biên LMS cần kiểm thử cùng SDK

Phạm vi HTTP của bảng chính là Attendance Service. Các route sau là caller ở `demo/lms/src/http/lms-router.ts`, thuộc hệ thống ngoài. Giữ nghiệp vụ học vụ, cơ sở vật chất, thông báo và điểm trong LMS.

| Đường vào LMS | Điều kiện và ca âm | Đích |
|---|---|---|
| GET /api/attendance-options, POST /api/sessions | Giảng viên, kiểm tra người tham gia. Từ chối tài khoản khác loại | 76 |
| POST /api/classes/:id/sessions, POST /api/classes/:id/timetable/:slot/schedule-sessions | Giảng viên phụ trách đúng lớp. Đổi classId hoặc slot | 76 |
| GET /api/integration/sessions/:key và /records, POST /api/integration/sessions/:key/cancel | Đọc theo admin hoặc phân công hiện hành. Hủy còn yêu cầu giảng viên tạo. Thử chuyển giảng viên và truy cập chéo lớp | 77–79 |
| POST /api/integration/sync, GET /api/integration/report, POST /api/integration/webhooks/session-finalized | Admin LMS, từ chối giảng viên. Báo cáo đồng bộ cục bộ khác analytics | 73–75 và đối soát |
| GET /api/classes/:id/attendance-summary, GET hoặc PUT /api/classes/:id/grades, POST /api/classes/:id/warnings/dispatch | Đọc đúng lớp, ghi điểm hoặc phát cảnh báo theo giảng viên phụ trách. Chỉ tính kết quả đủ điều kiện | 72 và logic LMS |
| GET /v0/users/me, GET /v0/attendance-sessions/me, POST /v0/attendance/challenge và /check-in | Proxy dựng mã từ phiên LMS. Từ chối thiếu phiên, sai route hoặc giả header | 80–83 |

## Chênh lệch quyền cần chốt ở PERM-01

1. **Danh sách phiên.** Giữ riêng session.list toàn nguồn cho A/O ở 44 và session.read theo creator cho O ở 49. Nếu thu hẹp 44 về own phải ghi nhận thay đổi. Không hợp nhất thành một quyền làm lộ chi tiết. Giữ 47, 67, 68 cho cả ba nhóm.
2. **Thiết bị.** 22, 25, 27 đang cho phép A/O toàn hệ thống. 23, 24, 26 chỉ A. Đề xuất giữ tương đương trong từng nguồn cho đến khi có quyết định thu hẹp. Dòng 15 tách quyền trustFromReview cho O đúng phiên, thêm chặn tự duyệt khi một người có nhiều quyền.
3. **Roster và tag.** Dòng 71 gọi trực tiếp resolveUserIds, thiếu bước assertTagsOwnedBy như khi tạo phiên. Đề xuất chặn cả include và exclude tag không thuộc chủ. Không đổi ngầm tư cách roster thành điều kiện role. Dòng 61 hiện đếm P, quy tắc LOCK cũng xét P. Cần định nghĩa đối tượng đếm và khóa tại adapter hoặc quan hệ nghiệp vụ trước khi bỏ cột.
4. **Tích hợp.** Khóa chung, x-user-code và externalId hiện chưa phân nguồn. Thay bằng từng kết nối, giới hạn máy chủ, ủy quyền theo request và đối chiếu phân công. Từ chối liên nguồn và hành động thiếu grant là thay đổi có chủ đích. Không cấp quyền mới chỉ vì đã đồng bộ người dùng.
5. **Hợp đồng.** Đổi token khiến phiên cũ cần đăng nhập lại. Loại role khỏi profile, record, review và sync, giữ nhãn tại adapter. Export Excel hiện tạo tại client từ dữ liệu đã đọc. Nếu muốn giới hạn export độc lập cần chốt dữ liệu trả về và cách phát hành báo cáo, ẩn nút không thể thu hồi dữ liệu đã tải.

Chưa chạy Android thật, Play Integrity thật, tải lớn hoặc toàn bộ D1–D3. Không lấy kết quả test hiện có làm bằng chứng cho chính sách tương lai.
