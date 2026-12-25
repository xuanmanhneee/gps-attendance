# Presentation — GPS Attendance System

Workspace Slidev độc lập chứa slide trình bày đồ án hệ thống điểm danh GPS. Nội dung và giao diện slide nằm trong workspace `presentation/`; workspace này **không** nằm trong pnpm workspace ở thư mục gốc.

## Nội dung trình bày

Slide deck tại [`slides.md`](./slides.md) được giới hạn 20 slide, gồm:

1. Bài toán, mục tiêu, phạm vi, vai trò và kiến trúc.
2. Dữ liệu phiên, vòng đời và quy tắc đánh giá check-in.
3. Hai thông báo trọng tâm: phiên mới được phân bổ và phiên đến hạn/mở.
4. Kết quả unit test bảo mật, benchmark check-in và mô phỏng mạng.
5. Giới hạn bằng chứng, hướng hoàn thiện và kết luận.

Số liệu hiệu năng được ghi rõ cấu hình, thời lượng và giới hạn suy rộng; số liệu
kiểm thử bảo mật phân biệt unit test với kiểm thử E2E/thiết bị thật. Chi tiết
nguồn nằm trong `docs/security-test-results.md` và
`server/attendance/perf/README.md`.

Danh tính nhóm, ngày trình bày và nội dung demo được khai báo trực tiếp trong `slides.md`.

## Công nghệ và cấu trúc

- Slide framework: Slidev (`@slidev/cli`), Vue 3.
- Theme dependencies: `@slidev/theme-default`, `@slidev/theme-seriph`.
- Entry deck: `slides.md`.
- Tài nguyên tĩnh: `public/` (đường dẫn sử dụng trong slide bắt đầu bằng `/`).
- Style dùng chung: `style.css`; component bổ trợ: `components/`; trang hỗ trợ: `pages/`; nội dung mẫu: `snippets/`.
- Workspace riêng có `pnpm-lock.yaml`, `pnpm-workspace.yaml` và cấu hình hosting riêng.

## Yêu cầu

- Node.js tương thích với phiên bản pnpm được cài tại máy.
- pnpm.
- Với xuất PDF/ảnh/PPTX, cài đặt trình duyệt Chromium mà Slidev export yêu cầu; workspace đã cho phép build script `playwright-chromium`.

## Cài đặt và chạy

Chạy các lệnh trong thư mục `presentation/`, không chạy từ workspace root:

```bash
cd presentation
pnpm install
pnpm dev
```

Mở URL Slidev in ra trong terminal (mặc định `http://localhost:3030`). Sửa `slides.md`; Slidev tự reload khi lưu.

## Build và export

```bash
pnpm build       # build bản tĩnh vào dist/
pnpm export      # export slide (mặc định PDF; xem tùy chọn Slidev để chọn định dạng)
```

Không commit thư mục build hoặc file export nếu quy trình nộp bài không yêu cầu. Cấu hình Netlify/Vercel nằm tại `netlify.toml` và `vercel.json`.

## Liên kết

- Slidev: <https://sli.dev/>
- README monorepo: [../README.md](../README.md)
- Tài liệu sản phẩm và kiến trúc: [../docs/SYSTEM.md](../docs/SYSTEM.md)
