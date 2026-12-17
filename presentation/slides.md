---
theme: default
title: Hệ thống Điểm danh dựa trên tín hiệu GPS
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
 
<img src="/logos/logo-dlu.png" alt="Logo Đại học Đà Lạt" class="dlu-logo" />
 
## Trường Đại học Đà Lạt · Khoa Công nghệ Thông tin
 
# Hệ thống Điểm danh<br>dựa trên tín hiệu GPS
 
<p class="subtitle">Kiến trúc cốt lõi · Quyết định & Đánh đổi · Tích hợp Nghiệp vụ Học tập</p>
 
<p class="meta">Đồ án chuyên ngành</p>
 
---
 
## Bài toán & Mục tiêu
 
# Lõi điểm danh độc lập, dễ tích hợp
 
- **Bài toán:** điểm danh thủ công tốn thời gian, dễ điểm danh hộ, dữ liệu rời rạc; hệ thống dễ quá tải đầu giờ.
- **Hướng tiếp cận:** mô hình trung tính (`admin`, `organizer`, `participant`), không gắn cứng *học kỳ*, *học phần*, *thời khóa biểu* vào dữ liệu lõi.
- **Giá trị:** dùng độc lập cho lớp học, sự kiện; tích hợp với hệ thống học vụ (LMS) về sau.
 
---
 
## Thành phần cốt lõi
 
# Kiến trúc tổng quan
 
```mermaid {scale: 0.75}
flowchart LR
    W[Admin Web<br/>React] --> API[Backend API<br/>Auth · Sessions · Check-in · Review]
    M[Mobile App<br/>Expo Android] --> API
    M -.-> PI[Play Integrity<br/>& Device Key]
    API --> R[(Redis<br/>Buffer · Device Lock · Jobs)]
    API --> DB[(PostgreSQL<br/>Roster · Records · AuditLog)]
```
 
- **Giao diện:** Web cho người tổ chức, Mobile cho người tham gia; dùng chung kiểu dữ liệu và API client.
- **Máy chủ chia theo miền:** xác thực & phân quyền, phiên & địa điểm, GPS/QR, thiết bị, duyệt ngoại lệ, lập lịch.
 
---
 
## Thành phần cốt lõi
 
# Luồng điểm danh & xử lý tải đầu giờ
 
```mermaid {scale: 0.8}
flowchart LR
    A["Trước mở 5 phút<br/>Chốt danh sách"] --> B["Trong phiên<br/>Điểm danh GPS / QR"]
    B --> C["Sau đóng 10 phút<br/>Chốt kết quả vào DB"]
```
 
1. **Chốt danh sách:** lọc theo `Unit` / `Tag` / `Code`, lưu vào PostgreSQL và nạp vào Redis Hash.
2. **Điểm danh nguyên tử:** kiểm tra GPS, QR, thiết bị; Lua script ghi kết quả và khóa `1 thiết bị / 1 phiên` để hạn chế điểm danh hộ.
3. **Chốt bền vững:** hết hạn duyệt thì khóa buffer, đối soát, ghi cả phiên trong 1 transaction rồi dọn Redis.
 
> Redis hấp thụ đột biến ghi; PostgreSQL giữ danh sách và kết quả chính thức.
 
---
class: text-sm
---
 
## Quyết định thiết kế
 
# 4 quyết định kiến trúc chính
 
- **Luật rõ ràng, không chấm điểm trọng số:** kết quả là `VALID`, `REVIEW` hoặc `REJECTED`.
  - Từ chối ngay: mock location, tọa độ cũ, ngoài vùng.
  - GPS yếu (sai số ≤ 75 m) hoặc sát biên: bù bằng QR động hoặc duyệt thủ công.
- **Đệm trên Redis, chốt 1 lần vào PostgreSQL:** tránh nghẽn kết nối DB khi hàng trăm sinh viên điểm danh cùng lúc.
- **Tách `Account` và `User`:** `Account` giữ thông tin đăng nhập nội bộ; `User` giữ `code`, vai trò, đơn vị. LMS chỉ cần đồng bộ `User`.
- **Tin cậy thiết bị nhiều lớp:** khóa theo phiên, chữ ký khóa thiết bị, Play Integrity, duyệt đổi máy, cờ rủi ro.
 
---
class: text-sm
---
 
## Đánh đổi thiết kế
 
# Được gì và chấp nhận gì?
 
| Quyết định | Lợi ích | Đánh đổi / Rủi ro |
|---|---|---|
| **Đệm Redis trước khi chốt DB** | Chịu tải đầu giờ, check-in nguyên tử | Sập máy có thể mất khoảng 1 giây ghi cuối (AOF `everysec`); hỏng ổ đĩa có thể mất cả buffer chưa chốt |
| **Mô hình trung tính** | Gọn, dùng được cho nhiều tổ chức | Thời khóa biểu, chuyên cần, cấm thi cần LMS hoặc lớp ánh xạ |
| **GPS + QR động + duyệt 10 phút** | Giảm từ chối nhầm trong phòng, vùng biên | Không chặn được 100% gian lận; hạn duyệt phải hợp với giảng viên |
| **Giai đoạn 1: Android, trực tuyến** | Hoàn thiện luồng cốt lõi, dễ kiểm thử | Chưa có iOS App Attest, BLE, điểm danh offline |
 
---
class: text-sm
---
 
## Thiết kế dữ liệu linh hoạt
 
# Ánh xạ Lớp, Học phần sang `Unit`, `Tag`, `Code`
 
| Nghiệp vụ học tập | Trong hệ thống | Cách hoạt động |
|---|---|---|
| **Trường, Khoa, Lớp hành chính** | **`Unit`** (cây phân cấp) | `parentId`, `level`; chọn 1 Unit kéo theo Unit con |
| **Lớp học phần, Nhóm, Ca thực hành** | **`Tag`** (GV quản lý) | Nhiều–nhiều, cắt ngang cây đơn vị |
| **Thêm / bớt từng sinh viên** | **`Code`** (mã SV) | `include` hoặc `exclude` cho buổi học |
 
**Công thức danh sách phiên** (`exclude` theo mã được áp dụng sau cùng):
 
`((Unit_in − Unit_ex) ∪ (Tag_in − Tag_ex) ∪ Code_in) − Code_ex`
 
> Danh sách được chốt trước giờ mở 5 phút, nên đổi lớp hoặc nhãn về sau không làm sai lịch sử.
 
---
layout: two-cols
class: text-sm
---
 
## Mô phỏng ánh xạ
 
# Buổi học Lập trình Web
 
- Lớp `CTK47A`: 40 SV (chọn bằng **Unit**)
- 5 SV `CTK47B` học ghép (gắn **Tag** `LTW-N01`)
- Thêm SV khóa cũ `2212001` (**Code**)
- Trừ SV bảo lưu `2312099` thuộc `CTK47A` (**Code**)
 
```json
{
  "unitFilter": { "include": ["CTK47A"], "exclude": [] },
  "tagFilter":  { "include": ["LTW-N01"], "exclude": [] },
  "codeFilter": { "include": ["2212001"],
                  "exclude": ["2312099"] }
}
```
 
::right::
 
<div class="pl-6 pt-12">
 
```mermaid {scale: 0.75}
flowchart TD
    U["Unit CTK47A<br/>40 SV"] --> S["Hợp các nguồn<br/>40 + 5 + 1 = 46"]
    T["Tag LTW-N01<br/>5 SV học ghép"] --> S
    C["Code include<br/>2212001"] --> S
    S --> R["Danh sách chốt<br/>45 sinh viên"]
    E["Code exclude<br/>2312099"] -. trừ 1 .-> R
```
 
</div>
 
---
 
## Mô phỏng tích hợp
 
# Kết nối với hệ thống Học vụ (LMS)
 
Hai hệ thống **độc lập DB & Redis**, trao đổi qua **REST API (`/v1/integration`)** và **Webhook**:
 
```mermaid {scale: 0.65}
sequenceDiagram
    participant LMS as Hệ thống Học vụ (LMS)
    participant ATT as Hệ thống Điểm danh
    participant SV as Sinh viên (Mobile)
 
    LMS->>ATT: 1. PUT /units, PUT /users
    LMS->>ATT: 2. POST /sessions (externalId, vị trí, giờ, studentCodes)
    SV->>ATT: 3. Check-in GPS/QR (định danh LMS đã ký)
    ATT-->>SV: VALID / REVIEW / REJECTED
    Note over ATT: Hết hạn duyệt, chốt DB (finalized = true)
    ATT->>LMS: 4. Webhook session.finalized (HMAC-SHA256, retry 8 lần)
    LMS-->>ATT: 200 OK
    opt Không nhận được webhook
        LMS->>ATT: GET /sessions/{externalId}/records
        ATT-->>LMS: Kết quả điểm danh
    end
```
 
---
class: text-sm
---
 
## Ranh giới trách nhiệm
 
# Khi tích hợp, ai làm chủ phần nào?
 
| Hệ thống Học vụ (LMS) | Hệ thống Điểm danh |
|---|---|
| Sinh viên, giảng viên, cây Trường / Khoa / Lớp | Phiên, tọa độ, bán kính, QR động |
| Học phần, lớp tín chỉ, thời khóa biểu | Kiểm tra GPS, chống giả mạo, tin cậy thiết bị |
| Đăng nhập SSO, ánh xạ vai trò (`GV` ↔ `organizer`) | Duyệt ngoại lệ (`REVIEW`), nhật ký (`AuditLog`) |
| Điểm chuyên cần, cảnh báo vắng, cấm thi | Kết quả chính thức (`finalized = true`) |
 
> Ranh giới rõ ràng giúp tích hợp với hệ thống học vụ mà hạn chế phải sửa lõi.
 
---
 
## Tổng kết
 
# Kết luận & Hướng phát triển
 
- **Lõi trung tính:** chạy độc lập, tích hợp qua API và Webhook.
- **Chịu tải đầu giờ:** đệm Redis, chốt bền vững vào PostgreSQL.
- **Chống gian lận nhiều lớp:** GPS, QR động, thiết bị, duyệt thủ công.
- **Hướng phát triển:** iOS App Attest, BLE, điểm danh offline.
 