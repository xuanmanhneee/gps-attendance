# Nghiệm thu standalone trên Android ngày 16/12/2026

Mã nguồn nghiệp vụ `856fb86`. Một điện thoại Android thật kết nối qua USB tới NestJS cục bộ, PostgreSQL 16 và Redis 7.4 riêng. Một tài khoản sinh viên thử và một tài khoản giảng viên thử. Tạo phiên qua API, dùng dashboard để trình chiếu QR, duyệt, xem lịch sử, đóng phiên và tải Excel. Đã mô phỏng thao tác xác nhận gặp trực tiếp trên dữ liệu thử.

## Phạm vi xác minh

- Google Play Integrity thật, chế độ `play`, chính sách `sideload`, APK thử riêng `com.nhom09.gpsattendance.verify856`. Cả 8 lần gửi đều có kết quả `valid`, đạt `MEETS_DEVICE_INTEGRITY` và khớp challenge, tên gói, chứng thư. Xác thực thiết bị thành công vẫn có thể bị từ chối vì vị trí.
- Google trả `UNRECOGNIZED_VERSION` và `UNEVALUATED` cho giấy phép. Chưa xác minh bản phân phối Google Play với chính sách `strict`. APK chính build lại có đúng tên gói, URL HTTPS và chứng thư đã cấu hình. Thử nghiệm trên điện thoại dùng APK riêng.
- Hai phiên đầu dùng ngưỡng mặc định 50 m. Ba phiên sau dùng ngưỡng 1 m trên tiến trình thử để tái hiện GPS yếu. Giữ nguyên mẫu vị trí điện thoại và ngưỡng QR tối đa 75 m. Không lưu tọa độ hoặc định danh thiết bị trong báo cáo.

## Tình huống

| Phiên | Quan sát |
|---|---|
| 1. GPS | Đăng nhập, cấp quyền vị trí và điểm danh trực tiếp thành công. Sai số lưu trong bản ghi là 14,13 m. |
| 2. QR và đo lại | Quét QR thật, lần đầu cần xác minh thêm vì GPS yếu. Khi bấm gửi yêu cầu, vị trí mới đạt 12,89 m nên được ghi nhận tự động. |
| 3. Duyệt | Chọn không quét QR, gửi yêu cầu. Dashboard hiện 1 yêu cầu, 0 có mặt. Sau khi duyệt, hàng chờ về 0, điện thoại làm mới hiển thị đã điểm danh. Lịch sử có đủ ba bước. |
| 4. QR bù sai số | Lần quét đầu bị từ chối vì ngoài phạm vi. Lần quét lại thành công khi ứng dụng hiển thị sai số khoảng 12 m. Chưa xác định được nguyên nhân chênh lệch vì không có tọa độ của lần bị từ chối. |
| 5. Ngoài phạm vi | Đặt tâm phiên cách vị trí tham chiếu khoảng 1,5 km, bán kính 100 m. Máy chủ trả OUT_OF_RANGE. |

## Kết quả sau 10 phút duyệt của từng phiên

Cả 5 phiên tự ghi vào PostgreSQL, mỗi phiên có đúng một bản ghi. Phiên 4 lưu sai số 13,17 m ở lượt được chấp nhận. Điện thoại, dashboard và PostgreSQL cùng ghi nhận 4 có mặt, 1 vắng, 0 chờ duyệt, tỷ lệ tham dự 80%. App hiện 5 phiên đã chốt, 0 tạm tính. Đã tải và đọc lại Excel của phiên 1, 3 và 5, kết quả lần lượt là Có mặt, Có mặt và Vắng.

## Sửa trong đợt nghiệm thu

Tạo khóa QR riêng trong cấu hình local được Git bỏ qua. Tách khóa React của mã QR và lịch sử trên trang chi tiết. Sửa nhãn Vắng và Absent để phân biệt với Chưa điểm danh. Dashboard build thành công, 126/126 test đạt.
