# Kết quả bổ sung tín hiệu chống gian lận — 22/11/2026

Nhánh `feature/anti-fraud-signals`, tách từ `main` (`bad96de`), độc lập với
`feature/security-hardening` (đặt tên file có hậu tố để hai nhánh không xung
đột khi merge). Mục tiêu theo yêu cầu: **nâng chi phí gian lận, ưu tiên đơn giản**,
không nhắm chặn tuyệt đối. Phần phụ thuộc Play Integrity được làm bằng verifier
giả để test được toàn luồng.

## 1. Vấn đề gốc trên `main`

Thử trực tiếp trên server (migration + seed) trước khi sửa:

- `GET /v0/attendance-sessions/me` trả `latitude`, `longitude`, `radius` cho
  participant. Participant gửi `POST /v0/attendance/check-in` đúng tọa độ đó,
  `isMockLocation: false`, `integrityToken` là chuỗi bất kỳ → `VALID`. Không cần
  giả GPS, root hay công cụ gì ngoài `curl`.
- Chấm điểm: mọi hệ số đều nhị phân nên điểm chỉ có thể là 89,5 (hợp lệ) hoặc
  49,5 (ngoài bán kính). Nhánh `REVIEW` (60–79) không bao giờ đạt được, và token
  integrity bất kỳ được tính 0,7 (không token 0,5, vẫn đủ 82,5 ≥ 80).
- Theo code (chưa thử trên `main`): `accuracy = 0` làm điều kiện
  `khoảng cách + accuracy ≤ bán kính` dễ qua nhất, và không có kiểm tra nào
  chặn; thiết bị chỉ bị chặn trùng trong cùng một phiên.

## 2. Thay đổi

| Thay đổi | Mục đích |
|---|---|
| `MyAttendanceSessionResponse` không còn tọa độ/bán kính | Participant không biết vị trí để gửi check-in giả. Organizer/admin vẫn thấy đủ. Mobile không dùng các trường này. |
| Thay chấm điểm bằng luật: từ chối cứng / review / hợp lệ | Dễ hiểu, `REVIEW` đạt được, trả đủ mọi lý do. |
| `LOW_ACCURACY` → review (accuracy > 50 m, hoặc ≤ 0) | Chặn kiểu khai `accuracy: 0` để lọt bán kính. Cấu hình `ATTENDANCE_MAX_ACCURACY_M`. |
| `DEVICE_SHARED` → review (thiết bị từng dùng cho tài khoản khác, 14 ngày) | Phát hiện nhờ bạn điểm danh hộ qua các phiên. Trước đây chỉ chặn trong một phiên. |
| `DUPLICATE_DEVICE` vẫn từ chối cứng trong cùng phiên | Giữ nguyên mức cũ; kiểm tra trước nonce. |
| Challenge: `POST /v0/attendance/challenge`, nonce dùng một lần, 120 s, gắn (user, phiên) | Chống replay/sao chép bằng chứng integrity. |
| `IntegrityVerifier`: `off` (mặc định) \| `mock` | Chạy toàn luồng không cần Google; `mock` bị từ chối khởi động ở production. |
| `attendance-client` tự xin challenge, mobile có `EXPO_PUBLIC_MOCK_INTEGRITY` | Chạy thử end-to-end ở chế độ mock. |

Thử một lần phát hiện: ngưỡng accuracy 100 m lúc đầu gần như vô nghĩa, vì luật
bán kính đã từ chối mọi accuracy lớn hơn bán kính; hạ xuống 50 m để vùng "GPS kém
nhưng vẫn trong bán kính" thật sự vào review. Thay đổi này cũng làm hai tài khoản
dùng chung thiết bị trong cùng một phiên tạm thời thành `REVIEW` thay vì
`DUPLICATE_DEVICE`; đã sửa lại (kiểm tra thiết bị trong phiên chạy trước).

## 3. Thử trên server thật (database và Redis tạm)

`INTEGRITY_MODE=off`:

| Tình huống | Kết quả |
|---|---|
| `/me` của participant | không có tọa độ; organizer vẫn thấy |
| `accuracy = 0` | `REVIEW [LOW_ACCURACY]` |
| `accuracy = 60` (phiên bán kính 100 m) | `REVIEW [LOW_ACCURACY]` |
| ngoài bán kính | `REJECTED [OUT_OF_RANGE]` |
| hợp lệ | `VALID` |
| tài khoản khác dùng thiết bị đó, phiên khác | `REVIEW [DEVICE_SHARED]` |
| tài khoản khác dùng thiết bị đó, cùng phiên | `REJECTED [DUPLICATE_DEVICE]` |

`INTEGRITY_MODE=mock`:

| Tình huống | Kết quả |
|---|---|
| không có nonce | `REJECTED [INVALID_CHALLENGE]` |
| có nonce, không có token (thiết bị không hỗ trợ) | `REVIEW [INTEGRITY_UNAVAILABLE]` |
| token mang nonce khác | `REJECTED [INTEGRITY_FAILED]` |
| `mock:invalid` (giả lập app bị sửa) | `REJECTED [INTEGRITY_FAILED]` |
| hợp lệ đầy đủ | `VALID` |
| dùng lại gói đó ở phiên khác | `REJECTED [INVALID_CHALLENGE]` |
| người khác dùng gói đó | `REJECTED [INVALID_CHALLENGE]` |
| challenge cho phiên không tồn tại | 404 |

## 4. Ảnh hưởng tới đường check-in nóng

Thêm tối đa 3 lệnh Redis mỗi check-in (thiết bị đã dùng trong phiên, chủ thiết bị,
ghi nhớ thiết bị). Đo burst 1000 check-in đồng thời (`LOAD_MODE=burst`), stack
perf: API 2 CPU, PostgreSQL 2 CPU, Redis 1 CPU, 1 instance sau nginx, Docker
Desktop 4 CPU, k6 v2.3.0, mỗi lần một phiên mới (`prepare`), `INTEGRITY_MODE=off`.

| Bản | Lần | avg | p95 | max |
|---|---|---|---|---|
| `main` (`bad96de`) | 1 | 301 ms | 563 ms | 594 ms |
| | 2 | 372 ms | 571 ms | 599 ms |
| | 3 | 285 ms | 521 ms | 549 ms |
| Nhánh này, lần đầu sau khi tạo container (nguội) | 1 | 621 ms | **992 ms** | 1,02 s |
| Nhánh này, các lần sau | 2 | 347 ms | 645 ms | 671 ms |
| | 3 | 315 ms | 597 ms | 619 ms |
| | 4 | 346 ms | 614 ms | 642 ms |
| | 5 | 335 ms | 603 ms | 640 ms |
| | 6 | 303 ms | 570 ms | 603 ms |

Cả 1000/1000 check-in thành công ở mọi lần. Sau khi khởi động, p95 trung bình của
nhánh này là ~606 ms so với ~551 ms của `main` (khoảng +10%), avg ~329 ms so với
~319 ms; chênh lệch nằm trong cùng thang dao động giữa các lần chạy của `main`
(521–571 ms). Lần đầu sau khi tạo container chạm 992 ms, sát ngưỡng 1000 ms của
`check-in.js`: `main` không được đo ở trạng thái nguội tương đương nên chưa biết
đây là do code mới hay do khởi động nguội nói chung.

## 5. Kiểm thử đơn vị

`pnpm test` (attendance): 22 suite pass, 138 test pass, 3 bỏ qua (trước đó 108).
Thêm test cho bộ luật (ma trận tín hiệu), verifier giả, challenge dùng một lần và
sai chủ, lịch sử thiết bị, từ chối `mock` ở production, và việc không lộ tọa độ
cho participant. `attendance-client`: 4 test (thêm 2 cho luồng challenge).
Dashboard 125 test (cập nhật danh sách lý do).

## Phạm vi và giới hạn

- Những tín hiệu này chỉ **nâng chi phí**, không chặn tuyệt đối. Sinh viên biết
  phòng học vẫn đoán được vị trí; `deviceId` do app tự sinh nên đổi cài đặt là
  có thiết bị mới; nhờ bạn đang ở lớp điểm danh hộ không phát hiện được.
- Chưa có Play Integrity/App Attest thật; `mock` chỉ để kiểm thử luồng. Khi bật
  xác minh thật phải thêm một verifier và kiểm tra credential.
- `LOW_ACCURACY` mặc định 50 m có thể tạo thêm việc duyệt cho organizer ở nơi GPS
  kém trong nhà; chưa có dữ liệu thực tế để chọn ngưỡng, cần theo dõi tỉ lệ review.
- Endpoint challenge chưa có giới hạn tốc độ riêng (nonce hết hạn sau 120 s nên
  kho Redis tự dọn); giới hạn tốc độ chung nằm ở nhánh bảo mật.
- Mobile chỉ đổi phần client chung; chưa chạy trên thiết bị thật.
- Một máy, k6/API/PostgreSQL chung CPU của Docker; mỗi cấu hình 3–5 lần.
