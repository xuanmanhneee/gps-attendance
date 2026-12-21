# Quy ước Theme giao diện

## Màu chủ đạo

Web dashboard và mobile dùng chung bảng màu xanh lá/trắng:

| Vai trò | Màu |
|---|---|
| Nền trang | `#F6FAF7` |
| Bề mặt/thẻ | `#FFFFFF` |
| Bề mặt phụ | `#EDF4EF` |
| Viền | `#DDE9E0` |
| Chữ chính | `#18382A` |
| Chữ phụ | `#5D7063` |
| Xanh thương hiệu | `#176B45` |
| Xanh thương hiệu đậm | `#105236` |

Dashboard khai báo token trong `client/admin-dashboard/src/index.css`; mobile
đồng bộ các giá trị trong `client/mobile-client/src/constants/theme.ts`.
Các utility cũ thuộc nhóm xanh dương/tím được ánh xạ sang bảng xanh lá để giữ
nhất quán trong khi hạn chế sửa màu rải rác ở từng trang.

## Màu trạng thái và tương tác

- Giữ đỏ cho lỗi/nguy hiểm và cam/vàng cho cảnh báo; không đổi các màu này
  thành màu thương hiệu vì chúng mang ý nghĩa nghiệp vụ.
- Nút chính, liên kết, focus và trạng thái đang chọn dùng xanh thương hiệu.
- Bề mặt tương tác dùng trắng hoặc xanh nhạt; hover/focus có thể tăng sắc độ
  hoặc độ đậm thay vì thêm màu thương hiệu khác.
- Không thêm mã màu rải rác cho giao diện mới nếu đã có token tương ứng.
