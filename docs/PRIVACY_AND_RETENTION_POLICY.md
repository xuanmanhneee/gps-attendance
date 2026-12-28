# Chính sách Quyền riêng tư & Lưu trữ Dữ liệu (Data Privacy & Retention)

> Áp dụng cho hệ thống **GPS Smart Attendance DLU** (Backend NestJS, Admin Dashboard, Mobile Client iOS/Android). Phù hợp yêu cầu minh bạch của **Apple App Store**, **Google Play Data Safety** và định hướng bảo vệ dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP).

## 1. Danh mục dữ liệu thu thập & Mục đích sử dụng
| Loại dữ liệu | Nơi lưu | Mục đích duy nhất | Có bán / chia sẻ quảng cáo? |
|---|---|---|---|
| **Tọa độ GPS (`latitude`, `longitude`, `accuracy`)** | `attendance_records`, `attendance_attempts` | Đối chiếu bán kính phòng học tại thời điểm sinh viên chủ động bấm điểm danh (chỉ *When In Use*, không theo dõi nền) | Không |
| **Bluetooth / BLE (RSSI, token beacon)** | `attendance_attempts.metadata` | Xác nhận tầng/phòng học trong nhà | Không |
| **Camera (quét QR động)** | Xử lý trên thiết bị (không lưu ảnh/video lên server) | Đọc token QR phiên điểm danh | Không |
| **Định danh thiết bị (`deviceId`, attestation verdict)** | `registered_devices`, `device_integrity_checks` | Chống điểm danh hộ, phát hiện giả lập/root | Không |
| **Địa chỉ IP & User-Agent** | Log Nginx / `rate_limit` Redis (TTL ngắn) | Chống brute-force, DDoS và kiểm toán sự cố | Không |
| **Kết quả & lịch sử điểm danh (`status`, `checked_in_at`)** | `attendance_records`, `attendance_history_events`, `audit_logs` | Ghi nhận chuyên cần học vụ | Không |

## 2. Lịch lưu trữ & Ẩn danh hóa (Retention Schedule)
| Nhóm dữ liệu | Thời hạn lưu chi tiết | Hành động sau thời hạn |
|---|---|---|
| **Tọa độ GPS chính xác (`latitude`, `longitude`, `accuracy`)** | Tối đa **180 ngày** (hoặc ngay sau khi chốt điểm học kỳ) | Chạy `infra/scripts/privacy/anonymize-expired-gps.sql`: xóa về `NULL` ở `attendance_records`, ẩn danh về `0` ở `attendance_attempts` (`NOT NULL`). **Giữ nguyên** `status` (`present`/`absent`), `checked_in_at`, `distance_meters` để tra cứu học vụ. |
| **Redis rate-limit / `last-location` / nonce** | TTL `60s` – `24h` | Tự hết hạn trong Redis, không lưu lâu dài. |
| **Polling Outbox (`processed`)** | `60 phút` | Worker `pruneProcessedOutbox()` tự dọn. |
| **Kafka event topic (`attendance.events`)** | `7 ngày` (`168h`) | Tự xóa theo `KAFKA_LOG_RETENTION_HOURS`. |
| **Kết quả điểm danh học vụ & Audit Log** | Theo quy chế lưu trữ của nhà trường | Chỉ `INSERT` (append-only), không cho phép app `UPDATE`/`DELETE`. |

## 3. Minh bạch quyền trên ứng dụng di động
- **Hiển thị giải thích trước khi xin quyền OS:** dùng component [privacy-disclosure-modal.tsx](file:///d:/Do-An-Chuyen-Nganh/gps-attendance-main/client/mobile-client/src/components/privacy-disclosure-modal.tsx) trước khi gọi hộp thoại hệ thống lần đầu cho **Vị trí (GPS)**, **Bluetooth (BLE)** và **Camera (QR)**.
- **Mục đích trên iOS (`app.json`):** `NSLocationWhenInUseUsageDescription`, `NSCameraUsageDescription`, `NSBluetoothAlwaysUsageDescription` giải thích rõ mục đích điểm danh, không theo dõi nền.
- **Quyền của sinh viên:** xem lại lịch sử điểm danh cá nhân (`/v0/attendance/records/mine`), thu hồi quyền trực tiếp trong Cài đặt hệ điều hành, gửi yêu cầu điều chỉnh/đặt lại thiết bị hoặc thắc mắc dữ liệu qua phòng đào tạo/quản trị viên nhà trường.

## 4. Khai báo cửa hàng ứng dụng (App Store / Google Play)
- **Location (Precise Location):** *App Functionality — Fraud Prevention*, *Linked to User*, **No Tracking**, chỉ *While Using the App*.
- **Device ID:** *App Functionality — Fraud Prevention*, *Linked to User*, **No Tracking**.
- **Camera:** *App Functionality* (chỉ quét QR tại chỗ, **không** upload hình ảnh/video).
- **Bluetooth:** *App Functionality — Fraud Prevention* (chỉ đọc beacon của lớp học).
- **Encryption:** HTTPS/TLS 1.2+ bắt buộc khi truyền dữ liệu giữa app và API.
