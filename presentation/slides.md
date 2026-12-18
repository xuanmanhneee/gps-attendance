---
theme: default
title: Hệ thống điểm danh cho giảng viên, sinh viên dựa trên tín hiệu GPS
colorSchema: light
fonts:
  sans: 'Be Vietnam Pro'
  mono: 'Fira Code'
transition: fade
class: cover-clean
mermaid:
  theme: base
  themeVariables:
    primaryColor: '#eaf4ea'
    primaryTextColor: '#26332a'
    primaryBorderColor: '#7bae7f'
    lineColor: '#5f9465'
    secondaryColor: '#f6f9f5'
    tertiaryColor: '#ffffff'
    actorBkg: '#eaf4ea'
    actorBorder: '#7bae7f'
    actorTextColor: '#26332a'
    noteBkgColor: '#f6f9f5'
    noteBorderColor: '#7bae7f'

---

<header>
  <img src="/logos/logo-dlu.png" alt="Logo Đại học Đà Lạt" class="dlu-logo" />
  <h2>Trường Đại học Đà Lạt<br>Khoa Công nghệ Thông tin</h2>
  <img src="/logos/it-dlu.png" alt="Logo IT DLU" />
</header>

<div class="project-type">Đồ án chuyên ngành</div>

# Hệ thống điểm danh cho giảng viên, sinh viên<br>dựa trên tín hiệu GPS

<div class="cover-credits">
  <strong>Giảng viên hướng dẫn</strong>
  <div>TS. Trần Nhật Quang</div>
  <strong>Thành viên nhóm</strong>
  <div>
    <div>Phan Lê Xuân Mạnh <span>2312686</span></div>
    <div>Mai Quý Phước <span>2312716</span></div>
    <div>Phạm Nguyễn Ngọc Phước <span>2312718</span></div>
  </div>
</div>

<!--
**Ghi chú**

- Kính thưa hội đồng, nhóm em xin trình bày bài toán điểm danh trong lớp đông. Nếu một sinh viên ngồi trong phòng nhưng điện thoại báo vị trí ngoài cửa, hệ thống nên xử lý thế nào?
- Nhóm sẽ giải thích cách ra quyết định rồi trình bày kết quả thử tải và giới hạn của phép thử.

**Nguồn**

- [Logo IT DLU](https://cntt.dlu.edu.vn/wp-content/uploads/2025/07/logo-full.png)
-->

---

## Mục tiêu đồ án

# Hệ thống cần giải quyết điều gì?

| Yêu cầu | Cách thực hiện |
|---|---|
| Điểm danh đúng người | Chỉ người thuộc danh sách phiên mới được gửi lượt điểm danh. |
| Xác nhận có mặt tại địa điểm | Kiểm tra GPS cùng sai số, kết hợp xác minh thiết bị. |
| Tránh từ chối nhầm | Cho phép bổ sung bằng chứng khi vị trí sát biên hoặc GPS yếu. |
| Chịu tải đầu giờ | Tiếp nhận nhiều lượt đồng thời và đối chiếu trước khi lưu kết quả chính thức. |

---

## Giải pháp đề xuất

# Giải pháp cho hai cách điểm danh hiện có

| Cách cũ | Hạn chế | Cách đồ án xử lý |
|---|---|---|
| Wi-Fi trường | Theo trải nghiệm của nhóm, Wi-Fi quá tải khi nhiều sinh viên kết nối đầu giờ. | Sinh viên có thể dùng dữ liệu di động. Redis tiếp nhận nhiều lượt đồng thời trước khi chốt vào PostgreSQL. |
| GPS trên trình duyệt | Trang web có thể lấy GPS và quét QR. Sandbox giới hạn quyền truy cập tín hiệu Android để xác minh ứng dụng và thiết bị. | Máy chủ tạo mã định danh từ khóa công khai của thiết bị. Ứng dụng ký từng lượt với mã dùng một lần. Máy chủ giới hạn một thiết bị cho một người trong phiên và có thể kiểm tra ứng dụng, thiết bị qua Google Play Integrity khi bật. |

---

## Kiến trúc hệ thống

# Hai giao diện dùng chung một máy chủ

```mermaid {scale: 0.74}
flowchart LR
    W["Web React<br/>Giảng viên"] --> API["Máy chủ NestJS<br/>Kiểm tra quyền và GPS"]
    M["Android<br/>React Native"] --> API
    API --> R[("Redis<br/>Kết quả tạm thời")]
    API --> DB[("PostgreSQL<br/>Danh sách và kết quả")]
```

- **React và React Native** cho phép hai ứng dụng dùng chung kiểu dữ liệu và mã gọi API.
- **NestJS** tập trung các quy tắc xác thực và điểm danh để hai giao diện trả cùng kết quả.
- **Redis** tiếp nhận cập nhật trong phiên. **PostgreSQL** lưu danh sách gốc và kết quả chính thức.

<!--
**Ghi chú**

- Giảng viên cấu hình phiên trên web. Ứng dụng Android dùng Expo để lấy thông tin vị trí. Máy chủ quyết định quyền truy cập và kết quả điểm danh.
- Việc tách nơi ghi tạm và nơi lưu chính thức tạo ra một yêu cầu quan trọng là phải đối chiếu dữ liệu trước khi chốt.


**Nguồn**

- docs/architecture.md
- server/src/records/infra/redis/prisma-attendance-record.repository.ts
-->

---

## Bảo mật điểm danh

# Lớp 1. Danh tính và phiên

```mermaid {scale: 1.1}
flowchart LR
    A["JWT hợp lệ"] --- B["Role participant"] --- C["Có tên trong phiên"] --- D["Phiên đang mở"]
```

- Máy chủ lấy **User ID từ JWT**, kiểm tra quyền participant và tìm bản ghi của người đó trong phiên.
- Người ngoài danh sách hoặc gửi sau khi phiên đóng không được ghi nhận có mặt.
- Trước khi lưu kết quả, máy chủ kiểm tra lại trạng thái phiên để tránh trường hợp phiên vừa đóng trong lúc xác minh thiết bị.

---

## Bảo mật điểm danh

# Lớp 2. Chữ ký và định danh thiết bị

```mermaid {scale: 1.1}
flowchart LR
    A["Cấp mã dùng một lần"] --- B["Thiết bị ký yêu cầu"] --- C["Máy chủ kiểm chữ ký"] --- D["Khóa thiết bị trong phiên"]
```

- Ứng dụng ký nội dung điểm danh bằng **khóa riêng trên thiết bị**. Máy chủ nhận diện thiết bị qua dấu vân tay của khóa công khai.
- Mã dùng một lần gắn với người và phiên, hết hạn sau **120 giây** và bị tiêu thụ khi kiểm tra.
- Khi ghi nhận có mặt, một thiết bị chỉ được dùng cho một người trong phiên.

---

## Bảo mật điểm danh

# Lớp 3. App Integrity

```mermaid {scale: 1.1}
flowchart LR
    A["Ứng dụng Android"] --- B["Google Play Integrity"] --- C["Máy chủ xác minh"] --- D["Kết quả tin cậy"]
```

- Khi bật chế độ Play Integrity, ứng dụng lấy bằng chứng từ Google. Máy chủ kiểm tra bằng chứng gắn với mã dùng một lần.
- Máy chủ xem kết quả về **ứng dụng** và **thiết bị**. Kết quả không hợp lệ bị từ chối.
- Nếu dịch vụ không trả được bằng chứng, lượt điểm danh chuyển sang diện cần xác minh.

---

## Bảo mật điểm danh

# Lớp 4. Tính hợp lệ của vị trí

```mermaid {scale: 1.1}
flowchart LR
    A["Tọa độ GPS"] --- B["Thời điểm đo"] --- C["Cờ vị trí giả lập"] --- D["Khoảng cách và sai số"]
```

- Máy chủ từ chối vị trí giả lập hoặc mẫu đo cũ hơn **2 phút**.
- Haversine tính khoảng cách đến tâm phiên. Máy chủ xét thêm sai số GPS trước khi quyết định có mặt, xác minh thêm hoặc từ chối.
- Mã QR chỉ bổ sung bằng chứng ở những trường hợp vị trí còn có thể phù hợp với phạm vi phiên.

---

## Thuật toán định vị

# Công thức Haversine tính khoảng cách GPS

Với vĩ độ **φ**, kinh độ **λ** (radian), đặt **Δφ = φ₂ − φ₁** và **Δλ = λ₂ − λ₁**

$$
h = \sin^2\!\left(\frac{\Delta\varphi}{2}\right)
+ \cos\varphi_1\cos\varphi_2\sin^2\!\left(\frac{\Delta\lambda}{2}\right)
$$

$$
d = 2R_{\oplus}\operatorname{atan2}\!\left(\sqrt{h},\sqrt{1-h}\right),
\qquad R_{\oplus}=6\,371\,000\text{ m}
$$

<img src="/diagrams/haversine.svg" alt="Hai tọa độ GPS trên cung tròn Trái Đất, khoảng cách d được tính dọc theo cung" class="h-[205px] mx-auto" />

---

## Xác minh bổ sung

# Xác minh bằng mã QR có hiệu lực 30 giây

<p class="text-[#26332a]">GPS trong phòng có sai số và dễ dao động, nên cần thêm QR hoặc giảng viên xác minh.</p>

| Sai số GPS theo cấu hình mặc định | Cách xử lý khi thiết bị hợp lệ |
|---|---|
| Đến 50 m | Vùng đo cắt biên thì cần quét QR. Nếu nằm hoàn toàn ngoài vùng, máy chủ từ chối. |
| Trên 50 m đến 75 m | Nếu vùng đo nằm trọn bên trong và chỉ GPS cần xác minh, có thể dùng QR. Nếu vượt biên, máy chủ từ chối. |
| Trên 75 m | Nếu vùng đo nằm trọn bên trong, sinh viên cần gặp giảng viên. Nếu vượt biên, máy chủ từ chối. |

<!--
**Ghi chú**

- Với bán kính 100 m và sai số 60 m, khoảng cách 20 m cho phép quét QR vì 20 + 60 = 80 m. Ở khoảng cách 50 m, tổng là 110 m nên máy chủ từ chối.\n- ACTION_REQUIRED hướng dẫn bước tiếp theo. REVIEW cho biết máy chủ đã tiếp nhận yêu cầu duyệt. VALID xác nhận có mặt và REJECTED cho biết lượt gửi không đạt điều kiện.
- Máy chủ kiểm tra chữ ký HMAC của mã QR theo mã phiên và thời điểm phát hành.


**Nguồn**

- server/src/check-in-validation/check-in-validation.service.ts
- server/src/check-in/check-in.service.ts
- server/src/sessions/dynamic-qr.service.ts
- packages/shared/src/types/attendance/attendance-record.types.ts
-->

---

## Kĩ thuật chịu tải

# Write-behind để Redis hứng tải đầu giờ

```mermaid {scale: 1.05}
flowchart LR
    A["Nhiều lượt<br/>cùng lúc"] --- B["API<br/>Xác minh"] --- C["Redis<br/>Buffer kết quả"] --- D["Trả kết quả<br/>cho sinh viên"]
```

- Trong phiên, kết quả điểm danh được ghi vào **Redis**. Máy chủ chưa ghi từng lượt có mặt vào bảng kết quả PostgreSQL.
- Đoạn mã **Lua** ghi kết quả và khóa thiết bị trong cùng một thao tác để các lượt đồng thời không tranh chấp cùng thiết bị.
- Sau khi Redis nhận lượt hợp lệ, API trả kết quả. Việc ghi kết quả chính thức được dời đến lúc chốt phiên.

---

## Kĩ thuật chịu tải

# Flush kết quả từ Redis vào PostgreSQL

```mermaid {scale: 0.95}
flowchart LR
    A["<span style='display:inline-block;width:150px'>Khóa dữ liệu<br/>tạm</span>"] --- B["<span style='display:inline-block;width:150px'>So từng người<br/>với danh sách gốc</span>"] --- C["<span style='display:inline-block;width:150px'>Ghi PostgreSQL<br/>trong một giao dịch</span>"] --- D["<span style='display:inline-block;width:150px'>Dọn Redis<br/>sau khi chốt</span>"]
```

- Sau giờ đóng và hạn duyệt, máy chủ khóa buffer, so **từng User ID** với danh sách gốc rồi ghi kết quả cả phiên vào PostgreSQL.
- Ghi theo một giao dịch và đánh dấu đã chốt. Gọi lại bước flush không tạo bản ghi trùng.
- Nếu buffer thiếu dữ liệu, máy chủ dừng chốt để đối soát. Trước khi flush, kết quả còn phụ thuộc vào Redis và AOF.

---

## Kết quả kiểm thử

# Thử tải mô phỏng với 300 tài khoản cùng IP

| Phép thử | Kết quả |
|---|---|
| 3 đợt, mỗi đợt 300 lượt đồng thời | **900/900 lượt thành công** |
| Đối chiếu dữ liệu Redis | Khớp toàn bộ 900 lượt thành công |
| Thời gian phản hồi p95 (trung vị 3 đợt) | **1,09 giây** |
| Chốt hai lần trên một phiên riêng | **2.550 người**, không trùng bản ghi |

<!--
**Ghi chú**

- Ngày 16/12/2026, nhóm thử bản độc lập trên Docker với 300 tài khoản gửi yêu cầu đồng thời mỗi đợt. Mỗi tài khoản có một thiết bị tin cậy riêng.
- Trong mỗi đợt, 95% lượt thành công hoàn tất trong thời gian không vượt quá p95. Nhóm lấy giá trị ở giữa của ba mốc p95.
- Bản standalone 7ac5d2b chạy một tiến trình NestJS giới hạn 2 CPU và 2 GiB RAM. Bài thử không gọi Google Play Integrity thật.
- Phép thử 2.550 người gọi trực tiếp dịch vụ chốt trên một phiên riêng, chưa kiểm tra lịch tự động.


**Nguồn**

- docs/benchmark-20261216/README.md, mục 1 và 3
- docs/benchmark-20261216/method.md, phần Kiểm soát biến
-->

---

## Khả năng mở rộng

# Tích hợp hệ thống ngoài qua adapter và plugin

```mermaid {scale: 1.35}
%%{init: {"flowchart":{"rankSpacing":110,"nodeSpacing":42,"wrappingWidth":260,"diagramPadding":2},"themeVariables":{"fontSize":"19px"}}}%%
flowchart LR
    A["Hệ thống điểm danh"] --- L["Adapter LMS"] --- M["<span style='display:inline-block;width:150px'>Mock LMS</span>"]
    A -.- P["Moodle Plugin"] -.- H["<span style='display:inline-block;width:150px'>LMS</span>"]
    A -.- Q["Plugin nhân sự"] -.- E["<span style='display:inline-block;width:150px'>Hệ thống nhân sự</span>"]
    linkStyle 0,1 stroke:#3b6e43,stroke-width:3px
    linkStyle 2,3,4,5 stroke:#416784,stroke-width:3px,stroke-dasharray:10 6
    classDef core fill:#3b6e43,color:#fff,stroke:#3b6e43
    classDef bridge fill:#eaf4ea,color:#26332a,stroke:#7bae7f
    classDef external fill:#fff,color:#26332a,stroke:#7bae7f
    class A core
    class L,P,Q bridge
    class M,H,E external
```

<!--
**Ghi chú**

- Nét liền minh họa kết nối với Mock LMS. Nét đứt thể hiện hai hướng mở rộng qua plugin.
- Mỗi adapter hoặc plugin chuyển đổi dữ liệu giữa hệ thống bên ngoài và API điểm danh.
- Mock LMS quản lý lớp và sinh viên. Adapter LMS là phần tích hợp của ứng dụng demo, chuyển lớp thành Tag và danh sách lớp thành các liên kết giữa người dùng và Tag.
- Theo phương án tích hợp, adapter nhận thông báo khi phiên kết thúc và lấy kết quả qua API nếu thiếu thông báo. LMS tự tính điểm chuyên cần.
- Hai plugin là phương án đề xuất. Moodle Plugin có thể đồng bộ danh sách học viên của khóa học trên LMS. Plugin nhân sự có thể chuyển phòng ban thành đơn vị. Cả hai cùng dùng quy tắc GPS và QR của hệ thống điểm danh.


**Nguồn**

- demo/lms/README.md trên nhánh integration/lms
- docs/integration/ke-hoach-tich-hop.md
- docs/integration/integration-openapi.yaml
-->

---

## Kết luận và hướng phát triển

# Kết quả đạt được và giới hạn của đồ án

### Quyết định điểm danh có căn cứ

Máy chủ xét khoảng cách cùng sai số GPS. Ở sát ranh giới, sinh viên có thể bổ sung bằng chứng bằng QR hoặc đề nghị giảng viên xác minh.

### Kết quả trong môi trường thử nghiệm

Hệ thống ghi nhận đủ 900 lượt mô phỏng. Phép thử chốt lặp cho thấy dữ liệu không trùng. Nhóm vẫn cần đo mức độ chính xác trong phòng học thực tế.

### Bước tiếp theo

Thử ở nhiều phòng học và đối chiếu với danh sách do giảng viên xác nhận. Dựa vào tỷ lệ từ chối nhầm và số lượt cần duyệt, nhóm sẽ điều chỉnh bán kính cho từng địa điểm.

<!--
**Ghi chú**

- Trở lại câu hỏi mở đầu. Nếu điện thoại báo vị trí hơi lệch ra ngoài nhưng vùng sai số vẫn giao với lớp và sai số đủ nhỏ, sinh viên có thể quét mã tại lớp để xác minh.
- Cần kiểm tra thêm trường hợp sinh viên ở phòng bên cạnh, mất kết nối hoặc Redis khởi động lại trước khi chốt phiên.
- Nhóm em xin cảm ơn hội đồng và sẵn sàng trả lời câu hỏi.


**Nguồn**

- docs/benchmark-20261216/README.md
- docs/standalone-recovery.md
-->
