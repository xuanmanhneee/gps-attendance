# Quy chuẩn Typography giao diện

Áp dụng cho dashboard web và mobile client. Ứng dụng Windows BLE Broadcaster
chạy trong terminal, nên kiểu chữ do terminal của hệ điều hành quyết định.

## Font và số liệu

- Font giao diện: `Be Vietnam Pro`, sau đó `Inter`, `system-ui`, `sans-serif`.
- Font monospace: `JetBrains Mono`, sau đó `ui-monospace`, `monospace`; dùng cho
  tọa độ GPS, Device ID và mã lỗi/trạng thái kỹ thuật.
- Dùng `font-variant-numeric: tabular-nums` cho KPI, thời gian, tỷ lệ và số
  trong bảng.
- Font native có thể dùng font hệ thống tương ứng làm fallback; không yêu cầu
  tải font bên ngoài khi font không có sẵn trên thiết bị.

## Thang chữ

| Thành phần | Cỡ chữ | Độ đậm | Line-height |
|---|---:|---:|---:|
| H1 | 24px | 700 | 1.25 |
| Số KPI | 28–32px | 700 | 1.1 |
| H2 | 16px | 600 | 1.4 |
| Body, label, nút | 14px | 400–600 | 1.4–1.5 |
| Ô dữ liệu bảng | 13–14px | 400 | 1.4 |
| Tiêu đề cột, eyebrow, nhãn KPI | 11–12px | 600 | 1.3 |
| Helper text, badge | 11–12px | 400–600 | 1.2–1.4 |

Không dùng cỡ chữ dưới 11px trên giao diện web desktop hoặc độ đậm trên 700.
Các mức độ đậm được dùng là 400, 500, 600 và 700.

## Chữ in hoa và nhấn mạnh

- Chỉ dùng chữ in hoa cho eyebrow, nhãn KPI và tiêu đề cột; giữ tiêu đề trang,
  nội dung, tên người dùng và nút ở sentence case.
- Nhãn in hoa phải có `letter-spacing` từ `0.04em` đến `0.06em`.
- Hạn chế chữ nghiêng; chỉ dùng cho ghi chú ngắn khi cần thiết.
- Chỉ gạch chân liên kết có thể bấm; ưu tiên hiện gạch chân khi hover.
- Không dùng chữ đậm cho cả đoạn văn; dành 600 cho tên/nhãn cần phân cấp và
  700 cho tiêu đề hoặc số KPI.

Dashboard khai báo token và utility trong `client/admin-dashboard/src/index.css`.
Mobile áp dụng quy tắc nền qua `AppText` và `AppTextInput` để chuẩn hóa font,
cỡ chữ tối thiểu, độ đậm và số liệu.
