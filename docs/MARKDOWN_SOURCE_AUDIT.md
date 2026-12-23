# Rà soát tài liệu Markdown và mức độ đối chiếu mã nguồn

Tài liệu này chốt phạm vi rà soát các file Markdown được workspace hiện hành
hiển thị ở cấp dự án (không bao gồm thư mục phụ ẩn hoặc artifact được sinh ra
trong `.perf-results`, `runs`). Khi tài liệu xung đột với mã nguồn, cần dùng
ước lượng/giả thuyết nào chưa được kiểm chứng rõ ràng làm danh mục follow-up,
không diễn giải thành kết quả đã nghiệm thu.

## 1. Phân loại tài liệu

| Nhóm | File tiêu biểu | Vai trò và tiêu chí đối chiếu |
|---|---|---|
| Báo cáo gốc | `README.md`, `Bao_Cao_DB.md`, `Bao_Cao_So_Sanh.md`, `Bao_Cao_Tinh-Nang.md`, `Ha_Tang_Chiu_Tai.md`, `Kiem_Thu_Chiu_Tai.md`, `Luong_Nghiep_Vu.md`, `Noi_Dung_Thuyet_Trinh.md`, `Phan_Tich_He_Thong.md` | Cần đối chiếu module, schema, route, test và artifact đo tải; số liệu benchmark phải gắn đúng môi trường |
| Tài liệu hệ thống | `docs/architecture.md`, `docs/SYSTEM.md`, `docs/SYSTEM_OVERVIEW.md`, `docs/system-overview.md`, `docs/api.md`, `docs/PROJECT_ARCHITECTURE_AND_FIXES.md`, `docs/PROJECT_STRUCTURE.md` | Cần map trực tiếp sang module/controller/schema/Docker và đánh dấu tài liệu trùng tên hoặc tài liệu cũ |
| Quy ước | `docs/conventions/*.md`, `AGENTS.md` | Kiểm tra tính nhất quán với implementation; convention là nguồn quy tắc khi repo mô tả mâu thuẫn |
| README/structure con | `server/attendance/README.md`, `client/*/README.md`, `packages/shared/README.md`, `tests/load/README.md` | Cần chạy/kiểm tra command và xác nhận đường dẫn/package thực tế |
| Kế hoạch | `plans/*.md` | Phân biệt mục tiêu đề xuất, công việc đã hoàn thành và trạng thái còn lại trong mã nguồn |
| Chương trình pilot/vận hành | `docs/*RUNBOOK*.md`, `docs/*ROLLOUT*.md`, `docs/*CHECKLIST*.md`, `docs/PHASE*.md` | Cần đối chiếu script/config/CI và ghi rõ quy trình mẫu chưa được staging/production nghiệm thu |
| Slide/presentation | `presentation/*.md` | Chỉ nên chứa tóm tắt từ báo cáo đã đối chiếu; không lặp số liệu chưa có nguồn |

## 2. Nguyên tắc “bám sát mã nguồn”

1. Một chức năng được ghi là “đã có” khi có route/module/component/schema/test
   tương ứng trong repo.
2. “Đã nghiệm thu” chỉ khi có command/test/fixture/artifact và môi trường phù hợp.
3. Cấu hình Docker/CI không được suy ra là đã triển khai production.
4. Mục tiêu hiệu năng là acceptance target, không phải kết quả đạt được.
5. Redis HA/Sentinel, attestation thiết bị thật, BLE native thật và Play Integrity/
   App Attest cần bằng chứng tương ứng mới được kết luận là đạt.
6. Khi tài liệu và code khác nhau, ghi rõ khác biệt thay vì chọn một phía bằng
   suy đoán.

## 3. Chỉ mục đối chiếu ưu tiên

| Chủ đề | Mã nguồn |
|---|---|
| Khởi tạo ứng dụng/module | `server/attendance/src/app.module.ts` |
| API check-in | `server/attendance/src/attendance-check-in/attendance-check-in.controller.ts`, `server/attendance/src/attendance-check-in/attendance-check-in.service.ts` |
| Schema dữ liệu | `server/attendance/prisma/schema.prisma` |
| Mobile | `client/mobile-client/src/` |
| Dashboard | `client/admin-dashboard/src/` |
| Contract dùng chung | `packages/shared/src/` |
| Redis/queue/worker | `server/attendance/src/attendance-check-in/`, Redis scripts và cấu hình Docker |
| Hạ tầng | `docker-compose*.yml`, `infra/`, `nginx.conf` |
| Kiểm thử | `*.spec.ts`, `*.test.ts`, `tests/load/` |
| Benchmark local | `runs/`, `.perf-results/` |

## 4. Trạng thái tổng quát

- README gốc đã có phần phân biệt mục tiêu, local benchmark và production;
  đã bổ sung ma trận đối chiếu mã nguồn tại [README.md](../README.md).
- Các báo cáo gốc có kích thước lớn và cần được rà từng chương/claim thay vì
  chỉnh một lần; không nên sao chép số liệu hoặc kết luận từ tài liệu sang tài
  liệu khác khi chưa truy vết artifact.
- Các tài liệu quy ước đã là nguồn tham chiếu chính cho naming/API/auth/theme/
  typography/roles/module structure.
- Các file kết quả/performance runner nằm trong thư mục chạy cần giữ tính
  reproducible; không tự động sửa hoặc gom thành kết luận chung.

## 5. Việc còn lại theo batch

1. Đối chiếu từng báo cáo root với controller/service/schema/test tương ứng.
2. Đồng bộ API/architecture docs với route và module thực tế.
3. Cập nhật README con và structure docs theo package scripts/path thực tế.
4. Phân loại plan items thành hoàn thành/chưa hoàn thành dựa trên mã nguồn.
5. Kiểm tra pilot/runbook/staging docs với Compose/profile/script/CI thực có.
6. Loại bỏ claim không có bằng chứng hoặc gắn nhãn rõ “mục tiêu”, “đề xuất”
   hoặc “chưa nghiệm thu”.
