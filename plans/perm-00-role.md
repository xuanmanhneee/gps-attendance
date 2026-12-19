# PERM-00 · Chỉ mục phụ thuộc role

[Phân tích và quyết định](perm-00.md) · [Ma trận HTTP](perm-00-http.md)

Quét hai bản trích xuất theo từ khóa chứa role hoặc từ độc lập admin, organizer, participant, lecturer, student, không phân biệt hoa thường. Bỏ thuộc tính HTML role tĩnh, tiền tố /v0/admin/, lockfile, package.json, dependency, build và code sinh. Phạm vi gồm mã ứng dụng, test, SQL, Prisma, script và cấu hình. Đây là chỉ mục để review, gồm cả tên biến, nhãn và chú thích. Mỗi file vào một nhóm chính, số dòng lấy theo từng SHA. Dấu = nghĩa là cùng vị trí khớp, không đảm bảo nội dung giống nhau. Dấu — là không có kết quả.

## Giữ nguyên hoặc chỉ sửa chú thích

Phân biệt lịch sử SQL, vai trò tiến trình APP_ROLE, tên service, accessibilityRole, đường dẫn, chú thích và thuật ngữ nghiệp vụ. Không thay hàng loạt.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `client/admin-dashboard/src/components/ui/DataState.tsx` | 45 | = |
| `client/mobile-client/src/components/device-trust-card.tsx` | 134, 285, 299 | = |
| `demo/lms/src/main.ts` | — | 6, 10 |
| `docker-compose.lms-demo.yml` | — | 27 |
| `docker-compose.yml` | — | 119, 122 |
| `docs/benchmark-20261216/compose.yaml` | 31 | = |
| `docs/benchmark-20261216/saturation/budget.yaml` | 14, 24 | = |
| `docs/benchmark-20261216/saturation/run.ps1` | 14 | = |
| `packages/shared/src/types/attendance/attendance-check-in.types.ts` | 81 | = |
| `packages/shared/src/types/attendance/attendance-session.types.ts` | 30 | = |
| `server/prisma/migrations/20260913072519_init/migration.sql` | 5, 61, 132 | = |
| `server/prisma/migrations/20261024000000_neutral_user_roles/migration.sql` | 1, 4, 7, 9, 10, 11, 12, 14, 16, 17, 18 | = |
| `server/scripts/verify-load.ts` | 46 | = |
| `server/src/audit-log/request-audit.ts` | 27 | = |
| `server/src/check-in-validation/check-in-validation.service.ts` | 27 | = |
| `server/src/check-in-validation/checks/accuracy.check.ts` | 16 | = |
| `server/src/integrity/integrity-verifier.ts` | 9 | = |
| `server/src/main.ts` | 37 | = |

## Fixture và kiểm thử

Giữ kiểm thử role trong adapter và demo. Đổi mock Core sang chủ thể, quyền, nguồn, quan hệ dữ liệu. Kiểm tra cả shape trả về.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `client/admin-dashboard/src/components/users/roster-import.test.ts` | 12 | = |
| `client/admin-dashboard/src/config/attendance-status.test.ts` | 9, 30, 31, 32 | = |
| `client/admin-dashboard/src/types/attendance-review.test.ts` | 13, 16, 61, 73 | 14, 17, 62, 74 |
| `client/admin-dashboard/src/types/attendance-session.test.ts` | 25, 98, 99, 103, 111, 149, 171, 200 | = |
| `client/admin-dashboard/src/utils/attendance-records/attendance-record-list.test.ts` | 13, 19, 25, 50, 56 | = |
| `client/admin-dashboard/src/utils/attendance-sessions/session-filter.test.ts` | 13, 17, 37, 44, 71 | = |
| `client/admin-dashboard/src/utils/export-session-records-to-excel.test.ts` | 9 | = |
| `demo/lms/lms-web/src/reviews/review-model.test.ts` | — | 19, 43 |
| `demo/lms/lms-web/src/session-report/report-csv.test.ts` | — | 36 |
| `demo/lms/lms-web/src/users/user-list.test.ts` | — | 7, 11, 14, 21, 22, 23, 24, 27, 30, 31, 35, 36, 38, 39, 40, 47 |
| `demo/lms/src/http/attendance.fixture.ts` | — | 8 |
| `demo/lms/src/http/lms-router.test.ts` | — | 8, 12, 25, 39, 42, 64, 65, 66, 70, 71, 72, 76, 80, 133, 315, 322, 338, 360, 384, 385, 386, 388, 405, 421, 471, 508, 527, 581, 602, 668, 699, 701, 703, 709, 712, 714, 715, 721, 725, 738, 742, 774, 779, 787, 791, 797, 798, 804, 807, 813, 816, 828, 844, 847, 855, 856, 864, 869, 870, 875, 879, 892, 893, 915, 916, 917, 918, 919, 954, 955, 971, 977, 990, 995, 998, 999, 1013, 1015, 1033, 1042, 1044, 1050, 1052, 1066, 1070, 1071, 1089, 1093, 1094, 1101, 1106, 1127, 1140, 1203, 1247, 1267, 1290, 1312, 1498, 1515, 1522, 1560, 1566, 1583, 1594, 1606, 1628, 1632, 1701, 1722, 2078, 2195, 2198, 2200, 2201 |
| `packages/attendance-client/test/attendance-client.test.ts` | 243 | = |
| `server/test/account/dto/create-account-with-user.dto.spec.ts` | 5, 9, 15, 18, 19, 20, 23, 24, 27, 28 | = |
| `server/test/analytics/analytics.spec.ts` | 5, 12, 55, 59 | = |
| `server/test/analytics/postgres.spec.ts` | 37, 49, 76, 111 | = |
| `server/test/analytics/unified.e2e-spec.ts` | 45, 53, 157, 389, 393, 396, 440 | = |
| `server/test/audit-log/audit-log.controller.spec.ts` | 9, 10, 19, 32, 35, 39 | = |
| `server/test/auth/auth.service.spec.ts` | 33, 39, 42, 48, 49, 57, 59, 60, 68 | = |
| `server/test/auth/jwt.strategy.spec.ts` | 6, 7, 9, 23 | = |
| `server/test/auth/login-retry.spec.ts` | 33, 35, 42 | = |
| `server/test/check-in/check-in.service.spec.ts` | 203, 222, 319, 354, 362, 365 | 204, 223, 320, 355, 363, 366 |
| `server/test/device-trust/device-trust.spec.ts` | 52, 70, 84, 93, 94, 114, 115, 123, 124 | = |
| `server/test/device-trust/requests.spec.ts` | 19 | = |
| `server/test/device-trust/roster-cache.spec.ts` | 138 | = |
| `server/test/integration/integration-analytics.spec.ts` | — | 66, 70 |
| `server/test/integration/integration-mobile.controller.spec.ts` | — | 26, 31, 38, 43, 55, 56 |
| `server/test/integration/integration.service.spec.ts` | — | 26, 28, 29, 30, 131, 223, 224 |
| `server/test/records/infra/in-memory-record.repository.spec.ts` | 51 | = |
| `server/test/records/infra/recovery.spec.ts` | 46, 47, 48, 50 | = |
| `server/test/risk/risk.spec.ts` | 80, 88, 89 | = |
| `server/test/security/route-guards.spec.ts` | 13, 20, 21, 85, 86, 87, 93, 97, 98, 100 | = |
| `server/test/sessions/session-query.my-sessions.spec.ts` | 89 | = |
| `server/test/sessions/session-query.service.spec.ts` | 20, 28, 30, 31, 60, 67, 78, 96, 105, 115, 119, 120, 129, 137, 138 | = |
| `server/test/standalone.e2e-spec.ts` | 48, 49, 50, 51, 53, 54, 59, 65, 78, 117, 118, 123, 131, 138, 142, 146, 176, 185, 186, 205, 230, 234, 243, 260, 277, 283, 293, 300, 305, 308, 311, 314, 319, 324, 329, 334, 341, 346, 351, 356, 367, 374, 384, 390, 395, 404, 408, 413, 419, 427, 461, 554, 574, 587, 601, 631, 635, 653, 656, 685, 694, 749, 758, 774, 784, 813, 844, 871, 889, 895, 919 | = |

## Seed và tải

Cấp tài khoản và nhóm ở adapter. Token tải không tự thêm role. Giữ ID người tạo và danh sách người tham gia trong fixture.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `docs/benchmark-20261216/saturation/classes.cjs` | 18, 77, 97, 108, 147, 156 | = |
| `docs/benchmark-20261216/saturation/seed.js` | 5 | = |
| `server/perf/check-in-race.js` | 31, 43, 58 | = |
| `server/perf/check-in.js` | 12, 13, 85, 90 | = |
| `server/perf/login.js` | 23 | = |
| `server/perf/multi-session.js` | 9, 12, 58 | = |
| `server/perf/read-api.js` | 12, 13, 43, 44, 70, 75, 78 | = |
| `server/scripts/measure-roster-init.ts` | 32, 35, 39, 62 | = |
| `server/scripts/prepare-load.ts` | 10, 35, 50, 51, 57, 68, 69, 91, 93, 94, 102, 105, 133, 137, 165, 166, 168, 169, 170, 178, 182, 184, 191, 204, 242, 253, 254, 255, 260, 262 | = |
| `server/src/common/mock-data/accounts.mock.ts` | 7, 17 | = |
| `server/src/common/mock-data/users.mock.ts` | 7, 16, 25, 34, 43 | = |
| `server/src/prisma/seed/accounts.seed.ts` | 16 | = |
| `server/src/prisma/seed/users.seed.ts` | 1, 6, 9, 19, 25, 31, 42, 48, 54, 60, 66, 72, 78, 84, 90, 96, 104 | = |

## Đối tác LMS

Chính sách lớp, nhãn người học, điểm, tài khoản và router thuộc LMS. Thay mapper, gateway và outbox ở biên bằng hợp đồng quyền.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `demo/lms/lms-web/src/api/lms-api.ts` | — | 95, 96, 97, 99, 105, 110, 115, 121, 123, 127, 129, 134, 137, 143, 146, 150, 153, 160, 165, 171, 176 |
| `demo/lms/lms-web/src/app/app-shell.tsx` | — | 24, 31, 36, 80, 84, 93, 98, 99, 101, 185, 264, 375 |
| `demo/lms/lms-web/src/app/router.tsx` | — | 3, 35, 45, 61, 71, 73, 79 |
| `demo/lms/lms-web/src/attendance/attendance-envelope.ts` | — | 74 |
| `demo/lms/lms-web/src/components/async-state.tsx` | — | 24 |
| `demo/lms/lms-web/src/components/ui/page-breadcrumb.tsx` | — | 14, 15 |
| `demo/lms/lms-web/src/features/admin/admin-page.tsx` | — | 4, 77, 207, 223, 224, 253, 401, 435, 436, 531, 535, 541, 547, 548, 566, 631, 636, 698, 699, 700, 729, 730, 812, 813, 894, 895, 1107, 1108, 1149, 1150, 1307, 1308 |
| `demo/lms/lms-web/src/features/attendance/attendance-summary-page.tsx` | — | 19, 105, 120, 121, 124, 125, 126, 129, 131, 133, 182, 183, 184, 185, 186, 217, 218, 220, 221, 225, 226, 227, 276, 277, 279, 281, 282, 283, 285, 287, 289, 293, 294, 295, 296, 297, 307, 309, 311, 312, 313, 507, 509, 524, 525, 527, 528, 529, 535, 537, 538, 540, 543, 545, 548, 550, 551, 555, 557, 559, 574, 579, 583, 585, 591, 597, 600, 605, 607, 608, 617, 618, 626, 639, 640, 649, 662, 663, 672, 704, 705 |
| `demo/lms/lms-web/src/features/attendance/general-session-form.tsx` | — | 175, 176, 177, 184, 185, 327, 355, 357, 373, 375, 393, 394, 422, 423, 440, 442, 448, 450, 455, 458 |
| `demo/lms/lms-web/src/features/attendance/session-page.tsx` | — | 134 |
| `demo/lms/lms-web/src/features/auth/login-page.tsx` | — | 151, 155 |
| `demo/lms/lms-web/src/features/courses/course-detail-page.tsx` | — | 69, 214, 282, 302, 417, 418, 419, 422, 424, 426, 565 |
| `demo/lms/lms-web/src/features/courses/courses-page.tsx` | — | 12, 47, 52, 67 |
| `demo/lms/lms-web/src/features/dashboard/dashboard-page.tsx` | — | 176 |
| `demo/lms/lms-web/src/features/integration/integration-page.tsx` | — | 42, 122 |
| `demo/lms/lms-web/src/features/timetable/timetable-page.tsx` | — | 13, 46, 298, 300 |
| `demo/lms/lms-web/src/reviews/ReviewsPage.tsx` | — | 80, 188, 210, 321, 357, 423 |
| `demo/lms/lms-web/src/reviews/review-model.ts` | — | 16, 22, 28, 60, 66, 70, 71, 80, 90 |
| `demo/lms/lms-web/src/session-report/report-csv.ts` | — | 89 |
| `demo/lms/lms-web/src/types.ts` | — | 15 |
| `demo/lms/lms-web/src/users/UserList.tsx` | — | 8, 9, 10, 12, 24, 53, 55, 56, 77, 79, 84, 86, 113, 116, 140 |
| `demo/lms/lms-web/src/users/user-list.ts` | — | 4, 5, 6, 8, 9, 10, 11, 19, 30, 31, 37, 56, 60, 68, 69, 72 |
| `demo/lms/mobile-client/src/api/lms.api.ts` | — | 78 |
| `demo/lms/mobile-client/src/app/(tabs)/profile.tsx` | — | 17, 24, 25, 26, 27, 38, 98, 99, 276, 282 |
| `demo/lms/src/admin/admin-directory.service.ts` | — | 53, 434, 458, 462, 480, 497, 600, 601, 602, 605, 608, 667, 668, 759, 812 |
| `demo/lms/src/attendance-summary/attendance-summary.service.ts` | — | 176, 177, 200, 216, 217, 268 |
| `demo/lms/src/auth/auth.service.ts` | — | 18, 29, 43, 48 |
| `demo/lms/src/database/lms.repository.ts` | — | 15 |
| `demo/lms/src/database/sqlite-lms.repository.ts` | — | 45, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 342, 466, 491, 497, 865 |
| `demo/lms/src/database/sync-store.ts` | — | 40, 42 |
| `demo/lms/src/http/lms-router.ts` | — | 1, 23, 403, 407, 411, 412, 425, 438, 452, 453, 466, 480, 490, 500, 511, 517, 547, 548, 551, 555, 565, 576, 588, 600, 601, 613, 625, 645, 662, 670, 681, 703, 712, 722, 781, 789, 802, 863, 907, 943, 1026, 1065, 1132, 1172, 1174, 1253, 1263 |
| `demo/lms/src/integration/attendance-report.ts` | — | 31, 38 |
| `demo/lms/src/integration/attendance.gateway.ts` | — | 6 |
| `demo/lms/src/integration/attendance.integration.ts` | — | 4, 17, 67, 68, 148, 149, 165, 177 |
| `demo/lms/src/integration/lms-role.mapper.ts` | — | 3, 7, 11, 12, 13, 15, 16, 20, 21, 26 |
| `demo/lms/src/notifications/notification.service.ts` | — | 104, 106, 107, 110, 117, 131, 132, 134, 142, 146, 148, 154, 159, 161 |
| `demo/lms/src/students/student.service.ts` | — | 13, 14, 17, 23, 28, 43, 58, 59, 60, 62 |

## Hợp đồng và adapter tích hợp

Gỡ role trong sync, profile, lọc roster và chủ thể giả lập cho analytics. Dùng nguồn, liên kết chủ thể và phân công.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `docs/integration/integration-openapi.yaml` | 149, 150, 393, 405, 407 | 56, 202, 211, 224, 246, 278, 312, 338, 342, 362, 366 |
| `server/src/integration/dto/integration.dto.ts` | — | 60, 61 |
| `server/src/integration/infra/prisma/prisma-integration-session-link.repository.ts` | — | 21 |
| `server/src/integration/integration-analytics.service.ts` | — | 41 |
| `server/src/integration/integration-mobile.controller.ts` | — | 42, 77, 80 |
| `server/src/integration/integration.service.ts` | — | 121, 133, 134, 138, 149, 159, 167, 172, 214, 216, 221, 226, 259 |

## Schema và tài khoản

Bỏ trường vai trò trong mô hình người dùng Core, SELECT raw, dữ liệu đồng bộ và DTO. Dời cấp tài khoản sang Standalone.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `client/admin-dashboard/src/components/users/RosterImport.tsx` | 23 | = |
| `client/admin-dashboard/src/components/users/UserFormModal.tsx` | 6, 28, 61, 120, 122, 124, 129, 130 | = |
| `client/admin-dashboard/src/components/users/UsersPanel.tsx` | 8, 23, 24, 36, 40, 43, 99, 101, 103, 106, 107, 108, 109, 141, 153, 168 | = |
| `client/admin-dashboard/src/components/users/roster-import.ts` | 4, 15, 29, 37, 39, 41, 50 | = |
| `packages/shared/src/types/users/user.types.ts` | 1, 5, 11, 17 | = |
| `server/prisma/schema.prisma` | 22, 23, 24, 25, 117, 133 | 22, 23, 24, 25, 119, 135 |
| `server/src/account/account.controller.ts` | 21, 22, 38, 39, 58, 59 | = |
| `server/src/account/account.model.ts` | 1, 24 | = |
| `server/src/account/account.service.ts` | 41 | 42 |
| `server/src/account/dto/create-account-with-user.dto.ts` | 10, 21, 22, 23 | = |
| `server/src/account/infra/prisma/prisma-account.repository.ts` | 15 | = |
| `server/src/users/dto/create-user.dto.ts` | 3, 10, 11 | = |
| `server/src/users/infra/in-memory/in-memory-user.repository.ts` | 87 | 92, 106 |
| `server/src/users/infra/prisma/prisma-user.repository.ts` | — | 93 |
| `server/src/users/user.controller.ts` | 17, 19, 36, 37, 50, 54, 68, 73, 74, 83, 84, 90, 91 | = |
| `server/src/users/user.model.ts` | 1, 6 | = |
| `server/src/users/user.repository.ts` | — | 32 |
| `server/src/users/users.service.ts` | — | 65, 76 |

## Đăng nhập và hợp đồng chung

Tách xác thực khỏi cấp quyền. Bỏ role trong JWT và profile Core. Kiểm tra kiểu lồng UserResponse và mã lỗi.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `packages/shared/src/api/response/codes/auth.codes.ts` | 5 | = |
| `packages/shared/src/types/attendance/attendance-record.types.ts` | 68, 87 | = |
| `packages/shared/src/types/auth/auth.types.ts` | 1, 3, 4, 5, 6 | = |
| `server/src/auth/auth.module.ts` | 4 | = |
| `server/src/auth/auth.service.ts` | 11, 89, 97, 128, 152, 164 | = |
| `server/src/auth/controllers/admin-auth.controller.ts` | 21, 22, 27, 34, 36, 37, 44, 50, 51 | = |
| `server/src/auth/controllers/user-auth.controller.ts` | 34, 36 | = |
| `server/src/auth/decorators/roles.decorator.ts` | 2, 4, 6 | = |
| `server/src/auth/dto/login.dto.ts` | 7, 13 | = |
| `server/src/auth/guards/roles.guard.ts` | 8, 10, 14, 18, 23, 37, 39 | = |
| `server/src/auth/strategies/jwt.strategy.ts` | 8, 13, 37, 46 | = |
| `server/src/auth/types/authenticated-user.type.ts` | 1, 6 | = |

## Kiểm tra HTTP

Đối chiếu từng method với ma trận HTTP, kể cả route chỉ xác thực và metadata ghi đè.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `server/src/analytics/analytics.controller.ts` | 3, 4, 10, 11 | = |
| `server/src/audit-log/audit-log.controller.ts` | 4, 6, 14, 15, 24 | = |
| `server/src/check-in/check-in.controller.ts` | 24, 25, 46, 47, 62, 63, 91, 92, 102, 104, 105, 116, 120, 121 | 21, 22, 40, 41, 56, 57, 70, 71, 81, 83, 84, 95, 99, 100 |
| `server/src/device-trust/device-registration.controller.ts` | 14, 15, 30, 31 | = |
| `server/src/device-trust/device-trust.controller.ts` | 15, 16, 30, 31, 32, 43, 49, 69 | = |
| `server/src/risk/risk.controller.ts` | 14, 15, 23, 24, 28 | = |
| `server/src/sessions/sessions.controller.ts` | 24, 25, 47, 48, 55, 56, 62, 63, 69, 70, 80, 81, 88, 89, 99, 100, 101, 112, 114, 115, 130, 131, 146, 147, 157, 158, 169, 170, 171, 193, 194, 201, 202, 203, 213, 215, 216, 237, 238, 252, 253, 264, 266, 267 | = |
| `server/src/tags/tag.controller.ts` | 17, 18, 27, 28 | = |
| `server/src/units/unit.controller.ts` | 15, 17, 26, 31, 37, 45, 51, 57, 63, 69 | = |

## Chính sách và dữ liệu server

Tách điều kiện đọc, tác vụ, đếm, chiếu trường và quan hệ theo ma trận. Không suy ra tư cách thành viên từ quyền.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `server/src/analytics/analytics.service.ts` | 14, 20 | = |
| `server/src/audit-log/infra/prisma-audit-log.repository.ts` | 24, 26, 41, 52, 54 | = |
| `server/src/check-in/check-in.service.ts` | 343, 344, 350, 351, 352, 353, 388, 391, 397, 398, 399, 400 | 375, 376, 382, 383, 384, 385, 420, 423, 429, 430, 431, 432 |
| `server/src/risk/repositories/prisma-risk.repository.ts` | 25, 26, 50, 66, 69, 80, 85, 107, 114, 140, 142, 146, 153, 158, 160, 163, 164, 165, 166, 197 | = |
| `server/src/risk/risk.service.ts` | 13, 14, 15, 16, 39 | = |
| `server/src/sessions/session-query.service.ts` | 63, 66, 80, 150, 364 | = |
| `server/src/units/infra/in-memory/in-memory-unit.repository.ts` | 93 | 104 |
| `server/src/units/infra/prisma/prisma-unit.repository.ts` | 72 | 89 |

## Mobile

Đổi điều kiện đăng ký thiết bị sang quyền, lấy nhãn hồ sơ từ adapter.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `client/mobile-client/src/app/(tabs)/profile.tsx` | 15, 25, 26, 27, 28, 39, 91, 140, 141 | = |
| `client/mobile-client/src/context/auth-context.tsx` | 78, 104, 221 | = |

## Dashboard quản lý người dùng

Gán nhóm và kiểm tra import qua adapter. Tách quyền chuyển đơn vị khỏi vai trò hiển thị.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `client/admin-dashboard/src/api/users.api.ts` | 6 | = |
| `client/admin-dashboard/src/hooks/useUsers.ts` | 7 | = |
| `client/admin-dashboard/src/types/admin-user.ts` | 1, 7, 14 | = |

## Dashboard phiên và báo cáo

Tách điều kiện truy cập khỏi lọc theo người tạo, tên người học, nhãn trạng thái và export tại client.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `client/admin-dashboard/src/api/attendance-sessions.api.ts` | 68, 76, 78, 79, 83 | = |
| `client/admin-dashboard/src/components/attendance-records/AttendanceRecordsTable.tsx` | 50, 65, 66, 68, 74, 78, 80, 84, 88, 92, 93, 97, 99, 100, 105, 117, 127, 150 | = |
| `client/admin-dashboard/src/components/attendance-records/AttendanceReviewDecisionDialog.tsx` | 99, 119, 122 | = |
| `client/admin-dashboard/src/components/attendance-records/AttendanceReviewHistory.tsx` | 26, 79, 82 | = |
| `client/admin-dashboard/src/components/attendance-records/AttendanceReviewQueue.tsx` | 141, 162, 167 | = |
| `client/admin-dashboard/src/components/sessions/SessionCard.tsx` | 31 | = |
| `client/admin-dashboard/src/config/attendance-status.ts` | 1, 6, 28, 29, 30, 31, 32 | = |
| `client/admin-dashboard/src/hooks/useAttendanceSessions.ts` | 18, 19, 20, 21, 22, 28, 50, 75, 113, 114 | 11, 12, 13, 14, 15, 21, 41, 66, 104, 105 |
| `client/admin-dashboard/src/pages/AttendanceReviewsPage.tsx` | 152 | = |
| `client/admin-dashboard/src/pages/SessionDetailPage.tsx` | 15, 24, 66, 69, 70, 73, 85, 134, 177, 192, 232, 457, 468, 567, 569, 574, 579, 580, 584, 586, 588, 605 | = |
| `client/admin-dashboard/src/pages/SessionsPage.tsx` | 13, 227, 231 | = |
| `client/admin-dashboard/src/pages/StatisticsPage.tsx` | 250 | = |
| `client/admin-dashboard/src/types/attendance-review.ts` | 1, 7, 30, 31, 43, 63, 64, 65, 95, 104, 105, 106 | = |
| `client/admin-dashboard/src/types/attendance-session.ts` | 1, 8, 49, 50, 115, 123 | = |
| `client/admin-dashboard/src/types/tag.ts` | 22 | = |
| `client/admin-dashboard/src/utils/attendance-records/attendance-record-list.ts` | 19, 20, 24 | = |
| `client/admin-dashboard/src/utils/attendance-sessions/session-filter.ts` | 2, 9, 14, 21, 49, 50 | = |

## Dashboard phiên đăng nhập, điều hướng và giao diện

Thay điều kiện role bằng quyền hiệu lực, giữ nhãn ở adapter. Phân biệt tên component, CSS và chuỗi dịch với kiểm tra quyền.

| File | 620d425 | dfaaeb7 |
|---|---|---|
| `client/admin-dashboard/src/App.tsx` | 11, 12 | = |
| `client/admin-dashboard/src/components/DashboardSidebar.tsx` | 3, 11, 38, 63 | = |
| `client/admin-dashboard/src/components/layout/SidebarNav.tsx` | 5, 6, 15, 18, 39 | = |
| `client/admin-dashboard/src/components/layout/Topbar.tsx` | 8, 27, 67 | = |
| `client/admin-dashboard/src/config/navigation.ts` | 3, 23, 27, 41, 48, 55, 62, 69, 75, 81, 87, 94, 98, 99, 100, 103, 104, 105, 110, 112, 113, 114, 117, 118, 120, 136, 138, 140 | 3, 23, 27, 33, 34, 42, 49, 56, 63, 70, 76, 82, 88, 95, 99, 100, 101, 104, 105, 106, 111, 113, 114, 115, 118, 119, 121 |
| `client/admin-dashboard/src/context/auth-context-value.ts` | 19 | = |
| `client/admin-dashboard/src/context/auth-context.tsx` | 13 | = |
| `client/admin-dashboard/src/hooks/useRole.ts` | 2, 3, 9, 11, 14 | = |
| `client/admin-dashboard/src/i18n/translations/en.ts` | 21, 22, 33, 34, 42, 59, 103, 125, 149, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 200, 201, 215, 216, 218, 219, 225, 227, 251, 256, 267, 273, 274, 285, 298, 299, 337, 347, 363, 365, 366, 367, 406, 414, 432, 470, 473, 493, 555, 562, 564, 569, 581, 601, 738 | 24, 25, 36, 37, 45, 62, 106, 128, 152, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 203, 204, 218, 219, 221, 222, 228, 230, 254, 259, 270, 276, 277, 288, 301, 302, 340, 350, 366, 368, 369, 370, 409, 417, 435, 473, 476, 496, 558, 565, 567, 572, 584, 604, 741 |
| `client/admin-dashboard/src/i18n/translations/vi.ts` | 19, 20, 31, 32, 40, 57, 159, 160, 161, 162, 163, 164, 165, 166, 167, 198, 199, 213, 214, 216, 217, 223, 225, 248, 281, 294, 345, 575, 595, 733 | 22, 23, 34, 35, 43, 60, 162, 163, 164, 165, 166, 167, 168, 169, 170, 201, 202, 216, 217, 219, 220, 226, 228, 251, 284, 297, 348, 578, 598, 736 |
| `client/admin-dashboard/src/pages/ActivityPage.tsx` | 16, 53, 80, 84, 98, 114, 223, 236 | = |
| `client/admin-dashboard/src/pages/DashboardPage.tsx` | 1, 9, 11 | = |
| `client/admin-dashboard/src/pages/DevicesPage.tsx` | 215 | = |
| `client/admin-dashboard/src/pages/LoginPage.tsx` | 40 | = |
| `client/admin-dashboard/src/pages/RiskPage.tsx` | 19, 32, 33, 45, 72, 92, 119, 151, 226, 250 | = |
| `client/admin-dashboard/src/pages/overview/AdminOverview.tsx` | 56, 115 | = |
| `client/admin-dashboard/src/pages/overview/OrganizerOverview.tsx` | 115 | = |
| `client/admin-dashboard/src/routes/AppRoutes.tsx` | 22, 39, 46, 52, 53, 66, 86, 87, 88, 99, 102, 124, 125 | 21, 41, 48, 54, 55, 68, 88, 89, 90, 101, 104, 134, 135 |
| `client/admin-dashboard/src/routes/RoleGuard.tsx` | 3, 4, 5, 7, 8, 14, 18, 19, 21, 22 | = |
| `client/admin-dashboard/src/routes/paths.ts` | 9, 33, 35, 36 | = |
| `client/admin-dashboard/src/types/user-role.ts` | 1, 6, 9, 11, 14, 16, 19, 20 | = |
