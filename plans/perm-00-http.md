# PERM-00 · Ma trận HTTP và ca kiểm thử

[Mốc kiểm thử và quyết định](perm-00.md) · [Kế hoạch](phan-quyen-sdk.md)

Mỗi dòng là một ca dương và ít nhất một ca âm **dự kiến**. Cột guard và lời gọi phản ánh code ở hai SHA. Cột quyền là đề xuất cho PERM-01. Số dòng là ID ca kiểm thử, không phải số dòng source. Dòng 00–71 có trên cả hai nhánh, 72–83 chỉ có trên nhánh tích hợp.

- Guard ghi theo thứ tự **class / method**. J = JwtAuthGuard, R = RolesGuard, B = CheckInLoadGuard, L = LocalAuthGuard, K = IntegrationApiKeyGuard. A/O/P là metadata admin, organizer, participant. Dấu gạch ngang là vắng mặt. Metadata method thay thế class theo getAllAndOverride, guard ở class vẫn chạy. J đơn lẻ nhận mọi JWT hợp lệ. K hiện chỉ kiểm tra khóa chung, bốn route mobile còn tra mã người dùng P.
- Caller D là dashboard, M là mobile Standalone, SDK là packages/attendance-client/src/index.ts. D.sessions gồm cả analytics. D.detail, D.overview, D.places, D.import lần lượt là SessionDetailPage, AdminOverview, Places, RosterImport. M.proof là device-proof.ts. L là demo/lms/src/integration (gateway, report, đồng bộ và proxy mobile). API nghĩa là chưa thấy lời gọi trực tiếp trong API client chính, Probe là kiểm tra dịch vụ.
- Redis ghi phụ thuộc nghiệp vụ có thể chạm tới, gồm cả đường gọi gián tiếp. L là giới hạn đăng nhập theo username, N là challenge/nonce và tín hiệu thiết bị, B là buffer record, đánh dấu đóng và claim thiết bị, V là hàng chờ duyệt, C là criteria và cờ khởi tạo, Q là scheduler, F là snapshot live cho analytics, H là ping. Dấu gạch ngang không loại trừ middleware, cache hoặc rate limit chung.
- Quyền tiền tố a: thuộc Standalone Adapter. Scope own gắn quan hệ trong ca thử, all chỉ trong nguồn hiện hành. R ở dòng 31 tách thành các quyền riêng trong [bảng hành động](perm-00.md). Với 72–83, đồng bộ chỉ dùng máy chủ, các thao tác nghiệp vụ thay mặt người dùng cần danh tính do backend xác thực. Ca khác nguồn là điều kiện mới cho mọi dòng có dữ liệu.

| ID | Method và path | Class / method | Caller → service | Redis | Quyền / scope dự kiến | Cho phép hoặc kết quả đúng | Từ chối hoặc kết quả bị cấm |
|---|---|---|---|---|---|---|---|
| 00 | `POST /v0/accounts` | - / JRA | D.users → `accountService.findByUsername,accountService.createAccountWithUser` | - | a:account.create/all | Username mới, DTO chỉ O/P | tạo quản trị gốc |
| 01 | `GET /v0/accounts/:id` | - / JRA | API → `accountService.findById` | - | a:account.read/all | Account.id tồn tại, bỏ passwordHash | trả hash hoặc nhầm User.id |
| 02 | `POST /v0/attendance/analytics/query` | JRAO / - | D.sessions → `service.query` | F | analytics.read/A:all,O:own | Query hợp lệ, O lọc creator trước tổng hợp | cộng phiên người khác |
| 03 | `GET /` | - / - | Probe → `appService.getHello` | - | public | getHello | lộ cấu hình |
| 04 | `GET /v0/audit-logs` | JRAO / - | D.activity → `audit.list` | - | audit.read/A:all,O:own | O chỉ sự kiện thành viên, duyệt, hiệu chỉnh trong phiên mình, ẩn device/Play | xem log tài khoản |
| 05 | `POST /v0/admin/auth/login` | - / L | D.auth → `authService.login` | L | a:dashboard.login | Local hợp lệ A/O | P |
| 06 | `POST /v0/admin/auth/refresh` | - / - | D.http → `authService.refresh` | - | a:dashboard.login | Xoay refresh hợp lệ A/O | token cũ hoặc P |
| 07 | `POST /v0/admin/auth/logout` | - / - | D.auth → `authService.logout` | - | a:logout | Thu hồi theo hash, lặp vẫn thành công | thu hồi token khác |
| 08 | `POST /v0/user/auth/login` | - / L | M.auth → `authService.login` | L | a:mobile.login | Local hợp lệ P | A/O |
| 09 | `POST /v0/user/auth/refresh` | - / - | M.http → `authService.refresh` | - | a:mobile.login | Xoay refresh hợp lệ P | token cũ hoặc O |
| 10 | `POST /v0/user/auth/logout` | - / - | M.auth → `authService.logout` | - | a:logout | Thu hồi theo hash kể cả đã logout | dùng lại để refresh |
| 11 | `POST /v0/attendance/challenge` | - / BJRP | SDK → `checkInService.issueChallenge` | B,N | attendance.checkin/own | Đang mở, có record của mình | ngoài roster |
| 12 | `POST /v0/attendance/check-in` | - / BJRP | SDK → `checkInService.checkIn + audit.record (chỉ Standalone)` | N,B,V | attendance.checkin/own | Phiên mở, thành viên, kiểm tra nonce và tín hiệu | sai chủ thể hoặc ghi trùng |
| 13 | `GET /v0/attendance/reviews/history` | - / JRO | D.reviews → `checkInService.listReviewHistory` | - | review.history/own | Resolver và creator khớp, có người học | lịch sử của người khác |
| 14 | `GET /v0/attendance/sessions/:sessionId/reviews` | - / JRO | D.reviews → `checkInService.listReviewCandidates` | B,V | review.read/own | Chủ phiên, ứng viên đang chờ | phiên khác |
| 15 | `PATCH /v0/attendance/sessions/:sessionId/reviews/:userId` | - / JRO | D.reviews → `checkInService.resolveReview` | B,V | review.decide/own | Chủ phiên, còn hạn, có ứng viên | quá hạn hoặc tự duyệt (mới) |
| 16 | `POST /v0/devices/challenge` | JRP / - | M.proof → `challenges.issue` | N | device.register/own | Nonce đăng ký gắn user | dùng lại cho check-in |
| 17 | `GET /v0/devices/me` | JRP / - | M.proof → `devices.mine` | - | device.read/own | Tra thiết bị theo userId | thiết bị của người khác |
| 18 | `GET /v0/devices/requests` | JRP / - | M.proof → `devices.requests` | - | device.request.read/own | Tra yêu cầu theo userId | yêu cầu của người khác |
| 19 | `POST /v0/devices/requests` | JRP / - | M.proof → `proof,devices.submit` | N | device.request.create/own | Proof và khóa hợp lệ | nonce sai |
| 20 | `POST /v0/devices/requests/:id/cancel` | JRP / - | M.proof → `devices.decide` | - | device.request.cancel/own | Yêu cầu của mình đang chờ | hủy hộ |
| 21 | `POST /v0/devices/register` | JRP / - | M.proof → `proof,devices.register` | N | device.register/own | Xác minh nonce, chữ ký, khóa | thay khóa không được phép |
| 22 | `GET /v0/admin/devices` | JRAO / - | D.devices → `devices.listDevices` | - | device.read/all | Tra toàn danh sách theo query | lọc vượt nguồn (mới) |
| 23 | `GET /v0/admin/devices/requests` | JRAO / A | D.devices → `devices.requests` | - | device.request.read/all | Danh sách quản trị | O |
| 24 | `POST /v0/admin/devices/requests/:id/decision` | JRAO / A | D.devices → `devices.decide` | - | device.request.decide/all | Yêu cầu còn hiệu lực | quyết định lại |
| 25 | `PATCH /v0/admin/devices/:id/trust` | JRAO / - | D.devices → `devices.updateTrust` | - | device.trust/all | A/O thay trust, ghi actor | trạng thái không hợp lệ |
| 26 | `POST /v0/admin/devices/:id/replace` | JRAO / A | D.devices → `devices.replaceDevice` | - | device.replace/all | A thay thiết bị | O |
| 27 | `DELETE /v0/admin/devices/:id` | JRAO / - | D.devices → `devices.resetDevice` | - | device.reset/all | A/O xóa liên kết, ghi actor | thiết bị không tồn tại |
| 28 | `GET /health` | - / - | Probe → `healthService.check` | H | public | DB và Redis sẵn sàng | báo khỏe khi lỗi |
| 29 | `GET /v0/risk-flags/alerts` | JRAOP / AO | D.risk → `risk.alerts` | - | risk.alerts/A:all,O:own | O giới hạn theo creator | P |
| 30 | `GET /v0/risk-flags` | JRAOP / - | D.risk+M.risk → `risk.list` | - | risk.read/A:all,O:own,P:own | O theo creator, P theo user, ẩn trường theo đối tượng | lọc ID khác để mở rộng |
| 31 | `PATCH /v0/risk-flags/:id` | JRAOP / - | D.risk+M.risk → `risk.change` | - | theo R | Tác vụ theo R và giao dịch hợp lệ | sai action, sai chủ, LOCK dưới 100 |
| 32 | `GET /v0/attendance-sessions/operations` | - / JRA | D.overview → `sessionsService.operations` | Q | operations.read/all | Chỉ A xem overdue và scheduler | O |
| 33 | `GET /v0/attendance-sessions/places` | - / JRO | D.places → `sessionsService.places` | - | place.read/own | Lọc ownerId | địa điểm của O khác |
| 34 | `POST /v0/attendance-sessions/places` | - / JRO | D.places → `sessionsService.savePlace` | - | place.create/own | Lấy owner từ JWT | giả owner |
| 35 | `PATCH /v0/attendance-sessions/places/:id` | - / JRO | D.places → `sessionsService.savePlace` | - | place.update/own | ID và owner khớp | sửa hộ |
| 36 | `GET /v0/attendance-sessions/notices` | - / JRP | M.home → `sessionQueryService.notices` | C,B | notice.read/own | Phiên liên quan và trạng thái thông báo cá nhân | đọc hộ |
| 37 | `PATCH /v0/attendance-sessions/notices/:id` | - / JRP | M.home → `sessionsService.readNotice` | - | notice.ack/own | userId, id, version khớp | sai phiên bản |
| 38 | `POST /v0/attendance-sessions` | - / JRO | D.sessions → `sessionsService.create` | C,Q,B | session.create/own | Tiêu chí hợp lệ, tag thuộc chủ, chống trùng series | tag của người khác |
| 39 | `PATCH /v0/attendance-sessions/:id/cancel` | - / JRO | D.sessions → `sessionsService.cancel` | C,Q,B,V | session.cancel/own | Chủ phiên, chưa kết thúc, xét pendingOnly | phiên đã đóng |
| 40 | `GET /v0/attendance-sessions/:id/live` | - / JRO | D.detail → `sessionQueryService.getDetail` | C,B,V | session.live/own | Chủ phiên, trả theo version | phiên của O khác |
| 41 | `GET /v0/attendance-sessions/:id/qr` | - / JRO | D.sessions → `sessionsService.getQr` | - | session.qr/own | Chủ phiên đang mở | phiên chưa mở |
| 42 | `PATCH /v0/attendance-sessions/:id/close` | - / JRO | D.sessions → `sessionsService.closeNow` | B,Q,V | session.finalize/own | Chủ phiên đang mở | đóng hộ |
| 43 | `PATCH /v0/attendance-sessions/:id` | - / JRO | D.sessions → `sessionsService.update` | C,Q,V | session.update/own | Chủ phiên, xét pendingOnly, đang mở chỉ đổi closeAt | sửa trường khóa |
| 44 | `GET /v0/attendance-sessions` | - / JRAO | D.sessions → `sessionsService.findAll` | - | session.list/all | A/O xem danh sách toàn hệ thống | P |
| 45 | `GET /v0/attendance-sessions/created-by-me` | - / JRO | D.sessions → `sessionsService.findByCreator` | - | session.list/own | Lấy creator từ JWT | dùng query để đổi chủ |
| 46 | `GET /v0/attendance-sessions/created-by` | - / JRA | D.sessions → `sessionsService.findByCreator` | - | session.listByCreator/all | A chọn creator | O |
| 47 | `GET /v0/attendance-sessions/me` | - / J | SDK → `sessionQueryService.getMySessions` | C,B,V | session.mine/own | JWT bất kỳ, roster hoặc record hoặc tiêu chí pending | phiên không thuộc mình |
| 48 | `PATCH /v0/attendance-sessions/:id/records/:userId` | - / JRO | D.sessions → `sessionsService.correct` | B | record.correct/own | Chủ phiên đã đóng, record không chờ duyệt hoặc flush | đang khóa |
| 49 | `GET /v0/attendance-sessions/:id` | - / JRAO | D.sessions → `sessionQueryService.getDetail` | C,B,V | session.read/A:all,O:own | A xem mọi phiên, O theo creator, kiểm tra đủ roster | O xem phiên khác |
| 50 | `GET /v0/attendance-sessions/:id/criteria` | - / JRO | D.sessions → `sessionsService.getCriteria` | C | roster.criteria/own | Chủ phiên, null sau khởi tạo | đọc tiêu chí hộ |
| 51 | `POST /tags` | JRO / - | D.tags → `tagService.create` | - | tag.create/own | Lấy owner từ JWT | giả owner |
| 52 | `GET /tags` | JRO / - | D.tags → `tagService.findByOwner` | - | tag.read/own | Danh sách theo owner | thấy tag khác |
| 53 | `GET /tags/:id` | JRO / - | API → `tagService.getOwned` | - | tag.read/own | getOwned đúng owner | tag người khác |
| 54 | `GET /tags/:tagId/users` | JRO / - | D.tags → `tagService.getUserIdsByTag` | - | tag.members/own | Tag của người gọi | xem thành viên tag khác |
| 55 | `GET /tags/users/:userId/tags` | JRO / - | API → `tagService.findTagsByUserOwnedBy` | - | tag.read/own | Lọc tag của owner theo user đích | lộ tag chủ khác |
| 56 | `POST /tags/:tagId/users/:userId` | JRO / - | D.tags → `tagService.assignToUser` | - | tag.assign/own | Tag của mình, user tồn tại | gán tag khác |
| 57 | `DELETE /tags/:tagId/users/:userId` | JRO / - | D.tags → `tagService.unassignFromUser` | - | tag.unassign/own | Tag của mình | gỡ tag khác |
| 58 | `DELETE /tags/:id` | JRO / - | D.tags → `tagService.delete` | - | tag.delete/own | Tag của mình | xóa tag khác |
| 59 | `GET /units` | JR / AO | D.units → `unitService.findAll` | - | unit.read/all | Danh sách đơn vị | P |
| 60 | `GET /units/tree` | JR / AO | D.units → `unitService.getForest,serialize` | - | unit.read/all | Cây đơn vị | P |
| 61 | `GET /units/:id/delete-preview` | JR / A | D.units → `unitService.deletePreview` | - | unit.preview/all | Đếm thành viên, con và participant | O |
| 62 | `DELETE /units/:id` | JR / A | D.units → `unitService.delete` | - | unit.delete/all | Kiểm tra xác nhận và ràng buộc | xác nhận sai |
| 63 | `GET /units/:id` | JR / AO | D.units → `unitService.findById` | - | unit.read/all | Tra ID | P |
| 64 | `POST /units` | JR / A | D.units → `unitService.create` | - | unit.create/all | Parent hợp lệ | O |
| 65 | `PATCH /units/:id` | JR / A | D.units → `unitService.update` | - | unit.update/all | Sửa cây hợp lệ | tạo chu trình |
| 66 | `GET /v0/users` | - / JRAO | D.users → `usersService.findAll` | - | user.list/all | findAll không lọc theo creator | P |
| 67 | `PATCH /v0/users/me` | - / J | M.user → `usersService.updateName` | - | user.update/own | Chỉ tên của user trong JWT | đổi quyền |
| 68 | `GET /v0/users/me` | - / J | D.users+M.user → `usersService.findById` | - | user.read/own | Hồ sơ theo User.id | lấy theo Account.id |
| 69 | `PATCH /v0/users/:id/unit/:unitId` | - / JRA | D.import → `usersService.assignUnit` | - | user.assignUnit/all | A chuyển user vào đơn vị | O |
| 70 | `GET /v0/users/:id` | - / JRAO | API → `usersService.findById` | - | user.read/all | A/O tra ID bất kỳ | P |
| 71 | `POST /v0/users/test-filter` | - / JRAO | API → `userFilterService.resolveUserIds` | - | roster.preview/all | resolveUserIds trực tiếp | dùng tag người khác (mới) |
| 72 | `POST /v1/integration/analytics/query` | K / - | L.report → `reports.query` | F | analytics.read/assigned | Links đúng organizerCode và đủ externalIds | phiên ngoài phân công |
| 73 | `PUT /v1/integration/units` | K / - | L.sync → `integration.syncUnits` | - | integration.units.sync/all | Đồng bộ đơn vị theo mã | sai nguồn |
| 74 | `PUT /v1/integration/users` | K / - | L.sync → `integration.syncUsers` | - | integration.users.sync/all | Đồng bộ mã và role theo DTO cũ | cấp quyền qua role (mới) |
| 75 | `PUT /v1/integration/tags` | K / - | L.sync → `integration.syncTags` | - | integration.tags.sync/all | Chủ O và lọc thành viên P | thêm người sai nguồn |
| 76 | `POST /v1/integration/sessions` | K / - | L.gateway → `integration.createSession + getSession` | C,Q,B | session.create/assigned | Organizer và roster hợp lệ, cùng externalId cùng nội dung | payload khác |
| 77 | `GET /v1/integration/sessions/:externalId` | K / - | L.gateway → `integration.getSession` | C,B | session.read/assigned | Link externalId tồn tại, đếm roster | link khác nguồn |
| 78 | `GET /v1/integration/sessions/:externalId/records` | K / - | L.gateway → `integration.getRecords` | B | record.read/assigned | Link tồn tại, đối chiếu user | phiên chưa được giao |
| 79 | `POST /v1/integration/sessions/:externalId/cancel` | K / - | L.gateway → `integration.cancelSession` | C,Q,B,V | session.cancel/own | Theo link và creator, kiểm tra trạng thái | sai chủ thể (mới) |
| 80 | `GET /v1/integration/mobile/users/me` | K / - | L.mobile → `getParticipant` | - | user.read/own | Mã trỏ tới P, trả profile | mã O |
| 81 | `GET /v1/integration/mobile/attendance-sessions/me` | K / - | L.mobile → `sessions.getMySessions` | C,B,V | session.mine/own | Mã P, lọc phiên cá nhân | giả mã qua client |
| 82 | `POST /v1/integration/mobile/attendance/challenge` | K / - | L.mobile → `checkIns.issueChallenge` | B,N | attendance.checkin/own | Mã P, phiên mở và có record | ngoài roster |
| 83 | `POST /v1/integration/mobile/attendance/check-in` | K / - | L.mobile → `checkIns.checkIn` | B,N,V | attendance.checkin/own | Mã P, bằng chứng integration | sai nonce hoặc sai chế độ |
