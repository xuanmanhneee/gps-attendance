/**
 * Dictionary tiếng Việt — nguồn sự thật cho danh sách translation key.
 *
 * Mọi key dùng ở component phải tồn tại ở đây; `TranslationKey` được suy ra
 * trực tiếp từ object này nên thêm key mới sẽ bắt `en.ts` bổ sung theo.
 */
export const vi = {
  // ---- App shell ----
  'app.brandPrimary': 'GPS',
  'app.brandSecondary': 'Attendance',
  'app.sidebarAria': 'Thanh điều hướng',
  'app.primaryNavAria': 'Điều hướng chính',
  'app.sidebarExpandAria': 'Mở rộng thanh điều hướng',
  'app.sidebarCollapseAria': 'Thu gọn thanh điều hướng',
  'app.breadcrumbAria': 'Vị trí trang hiện tại',
  'app.pageActionsAria': 'Thao tác trên trang',

  // ---- Navigation ----
  'navigation.group.admin': 'Admin',
  'navigation.group.organizer': 'Người tổ chức',
  'navigation.overview': 'Tổng quan',
  'navigation.adminManagement': 'Quản trị hệ thống',
  'navigation.users': 'Người dùng',
  'navigation.units': 'Đơn vị',
  'navigation.tags': 'Thẻ tag',
  'navigation.attendanceSessions': 'Phiên điểm danh',
  'navigation.attendanceRecords': 'Bản ghi điểm danh',
  'navigation.statistics': 'Thống kê',

  // ---- Vai trò tài khoản (read-only) ----
  'roles.fieldLabel': 'Vai trò hiện tại',
  'roles.statusAria': 'Vai trò xác thực: {role}',
  'roles.admin': 'Quản trị viên',
  'roles.organizer': 'Người tổ chức',
  'roles.pill.admin': 'Admin',
  'roles.pill.organizer': 'Người tổ chức',
  'roles.participant': 'Người tham gia',
  'roles.adminProfile': 'Admin hệ thống',
  'roles.organizerProfile': 'Người tổ chức phụ trách',

  // ---- Trạng thái chung ----
  'common.loading': 'Đang tải dữ liệu...',
  'common.emptyTitle': 'Chưa có dữ liệu',
  'common.errorTitle': 'Không thể tải dữ liệu',
  'common.retry': 'Thử lại',
  'common.refresh': 'Làm mới',
  'common.dataUnavailable': 'Chưa có nguồn dữ liệu',
  'common.dataUnavailableHint':
    'API cho chỉ số này chưa có trong dashboard nên hệ thống không hiển thị số liệu ước lượng.',
  'common.viewAll': 'Xem tất cả',
  'common.details': 'Xem chi tiết',
  'common.logout': 'Đăng xuất',
  'common.logoutAria': 'Đăng xuất khỏi hệ thống',
  'common.backToDashboard': 'Quay lại tổng quan',
  'common.comingSoonTitle': 'Chức năng đang được phát triển',
  'common.comingSoonBody':
    'Trang này chưa có nghiệp vụ hoàn chỉnh. Mục menu đã sẵn sàng để nối API khi backend bổ sung.',
  'common.notFoundTitle': 'Không tìm thấy trang',
  'common.notFoundBody': 'Đường dẫn này không tồn tại trong dashboard.',
  'common.localeToggleAria': 'Đổi ngôn ngữ giao diện',
  'common.themeToggleAria': 'Đổi chế độ hiển thị',
  'common.theme.light': 'Sáng',
  'common.theme.dark': 'Tối',
  'common.theme.system': 'Theo hệ thống',
  'common.locale.vi': 'Tiếng Việt',
  'common.locale.en': 'Tiếng Anh',
  'common.cancel': 'Hủy',

  // ---- Topbar ----
  'topbar.context.admin': 'Trung tâm điều hành',
  'topbar.context.organizer': 'Quản lý phiên điểm danh',

  // ---- Thẻ trợ giúp trong sidebar (theo prototype `help-card`) ----
  'help.title': 'Cần hỗ trợ?',
  'help.body': 'Xem hướng dẫn sử dụng GPS Attendance.',
  'help.action': 'Mở trung tâm trợ giúp →',

  // ---- Lời chào ----
  'greeting.morning': 'Chào buổi sáng, {name}',
  'greeting.afternoon': 'Chào buổi chiều, {name}',
  'greeting.evening': 'Chào buổi tối, {name}',
  'greeting.anonymous': 'Xin chào',

  // ---- Dashboard ----
  'dashboard.admin.eyebrow': 'Tổng quan hệ thống',
  'dashboard.admin.description':
    'Theo dõi phiên điểm danh và tình hình vận hành của hệ thống.',
  'dashboard.organizer.eyebrow': 'Tổng quan điểm danh',
  'dashboard.organizer.description':
    'Theo dõi các phiên điểm danh bạn phụ trách.',
  'dashboard.createSession': 'Tạo phiên điểm danh',
  'dashboard.sessionsByStatusTitle': 'Phân bố trạng thái phiên',
  'dashboard.sessionsByStatusSubtitle': 'Tổng hợp từ các phiên hiện có',
  'dashboard.recentSessionsTitle': 'Phiên điểm danh gần đây',
  'dashboard.recentSessionsSubtitle.admin':
    'Các phiên mới nhất đang có trên hệ thống',
  'dashboard.recentSessionsSubtitle.organizer':
    'Các phiên bạn tạo gần đây nhất',
  'dashboard.mySessionsTitle': 'Phiên điểm danh của tôi',
  'dashboard.attendanceRateTitle': 'Tỷ lệ có mặt',
  'dashboard.attendanceRateSubtitle': '7 ngày gần nhất',
  'dashboard.unavailableTitle': 'Chỉ số chưa có nguồn dữ liệu',
  'dashboard.unavailableSubtitle': 'Không hiển thị số liệu ước lượng',

  // ---- Summary cards ----
  'summary.totalSessions': 'Tổng phiên điểm danh',
  'summary.todaySessions': 'Phiên hôm nay',
  'summary.openSessions': 'Phiên đang mở',
  'summary.pendingSessions': 'Phiên sắp diễn ra',
  'summary.closedSessions': 'Phiên đã kết thúc',
  'summary.totalUsers': 'Tổng người dùng',
  'summary.units': 'Đơn vị',
  'summary.tags': 'Thẻ tag',
  'summary.attendanceRate': 'Tỷ lệ có mặt',
  'summary.attendanceRecords': 'Bản ghi điểm danh',
  'summary.totalSessionsNote': 'trên toàn hệ thống',
  'summary.todaySessionsNote': 'trong ngày hôm nay',
  'summary.statusNote': 'theo trạng thái hiện tại',

  // ---- Mô tả các page theo role ----
  'pages.users.description': 'Quản lý tài khoản và vai trò người dùng.',
  'pages.adminManagement.description': 'Quản lý người dùng, tài khoản và cấu trúc đơn vị.',
  'pages.units.description': 'Cấu trúc các đơn vị trong hệ thống.',
  'pages.tags.description': 'Gán thẻ tag để lọc và gom nhóm người dùng.',
  'pages.attendanceRecords.description':
    'Tra cứu chi tiết từng lượt điểm danh của người tham gia.',
  'pages.statistics.description':
    'Báo cáo tỷ lệ có mặt và xu hướng điểm danh theo thời gian.',
  'adminManagement.title': 'Quản trị hệ thống',
  'adminManagement.description': 'Quản lý người dùng, tài khoản và cấu trúc đơn vị.',
  'adminManagement.usersTab': 'Người dùng',
  'adminManagement.unitsTab': 'Đơn vị',
  // ---- Bản ghi điểm danh ----
  'attendanceRecords.title': 'Tra cứu bản ghi điểm danh',
  'attendanceRecords.description':
    'Chọn một phiên để xem trạng thái điểm danh của từng người tham gia.',
  'attendanceRecords.selectedSession': 'Đang xem: {title}',
  'attendanceRecords.loadingSessions': 'Đang tải danh sách phiên điểm danh...',
  'attendanceRecords.emptySessions': 'Chưa có phiên điểm danh nào để tra cứu.',
  'attendanceRecords.session': 'Phiên điểm danh',
  'attendanceRecords.search': 'Tìm người tham gia',
  'attendanceRecords.searchPlaceholder': 'Nhập tên hoặc mã người tham gia',
  'attendanceRecords.status': 'Trạng thái',
  'attendanceRecords.allStatuses': 'Tất cả trạng thái',
  'attendanceRecords.loading': 'Đang tải bản ghi điểm danh...',
  'attendanceRecords.rosterPending':
    'Danh sách điểm danh chưa được khởi tạo. Dữ liệu sẽ xuất hiện khi phiên sắp mở.',
  'attendanceRecords.total': 'Tổng số',
  'attendanceRecords.empty': 'Phiên này chưa có bản ghi điểm danh.',
  'attendanceRecords.noMatches':
    'Không có bản ghi nào khớp với bộ lọc hiện tại.',
  'attendanceRecords.code': 'Mã',
  'attendanceRecords.participant': 'Người tham gia',
  'attendanceRecords.checkedInAt': 'Thời gian điểm danh',
  'attendanceRecords.updatedAt': 'Cập nhật gần nhất',

  // ---- Hàng chờ duyệt điểm danh ----
  'attendanceReview.queueTitle': 'Hàng chờ duyệt',
  'attendanceReview.queueDescription':
    'Rà soát các tín hiệu do hệ thống ghi nhận trước khi chốt kết quả điểm danh.',
  'attendanceReview.pendingCount': '{count} yêu cầu',
  'attendanceReview.loading': 'Đang tải các yêu cầu chờ duyệt...',
  'attendanceReview.refreshing': 'Đang cập nhật...',
  'attendanceReview.emptyTitle': 'Không còn yêu cầu chờ duyệt',
  'attendanceReview.emptyDescription':
    'Các lượt điểm danh của phiên này không cần organizer xử lý thêm.',
  'attendanceReview.participantCode': 'Mã người tham gia',
  'attendanceReview.flaggedSignals': 'Tín hiệu cần kiểm tra',
  'attendanceReview.approve': 'Duyệt có mặt',
  'attendanceReview.reject': 'Từ chối',
  'attendanceReview.resolving': 'Đang chốt...',
  'attendanceReview.approveSuccess': 'Đã duyệt có mặt cho {name}.',
  'attendanceReview.rejectSuccess': 'Đã từ chối yêu cầu của {name}.',
  'attendanceReview.window.notOpen': 'Chưa đến thời gian duyệt',
  'attendanceReview.window.open': 'Đang trong thời gian duyệt',
  'attendanceReview.window.closed': 'Đã hết thời gian duyệt',
  'attendanceReview.window.notOpenHint':
    'Có thể xem hàng chờ ngay bây giờ; thao tác chốt chỉ mở từ thời điểm bắt đầu phiên.',
  'attendanceReview.window.closedHint':
    'Cửa sổ chốt đã đóng sau 10 phút kể từ giờ kết thúc phiên. Các thao tác duyệt đã bị khóa.',
  'attendanceReview.reason.lowConfidence': 'Độ tin cậy thấp',
  'attendanceReview.reason.mockLocation': 'Nghi ngờ vị trí giả lập',
  'attendanceReview.reason.outOfRange': 'Ngoài phạm vi cho phép',
  'attendanceReview.reason.invalidTimestamp':
    'Thời điểm lấy vị trí không hợp lệ',
  'attendanceReview.reason.lowAccuracy': 'Độ chính xác GPS thấp hoặc bất thường',
  'attendanceReview.reason.deviceShared':
    'Thiết bị từng được tài khoản khác dùng để điểm danh',
  'attendanceReview.reason.integrityUnavailable':
    'Thiết bị không cung cấp được bằng chứng toàn vẹn',
  'attendanceReview.reason.integrityFailed':
    'Kiểm tra toàn vẹn thiết bị không đạt',
  'attendanceReview.dialog.approveTitle': 'Xác nhận duyệt có mặt',
  'attendanceReview.dialog.rejectTitle': 'Xác nhận từ chối yêu cầu',
  'attendanceReview.dialog.approveDescription':
    'Kết quả của {name} sẽ chuyển thành có mặt và được khóa khỏi các lần xử lý tiếp theo.',
  'attendanceReview.dialog.rejectDescription':
    'Kết quả của {name} sẽ giữ là vắng và được khóa khỏi các lần xử lý tiếp theo.',
  'attendanceReview.dialog.note': 'Ghi chú quyết định (không bắt buộc)',
  'attendanceReview.dialog.notePlaceholder':
    'Ví dụ: Đã xác nhận trực tiếp với người tham gia',
  'attendanceReview.dialog.close': 'Đóng hộp thoại',
  'attendanceReview.dialog.cancel': 'Quay lại',
  'attendanceReview.dialog.confirmApprove': 'Xác nhận duyệt',
  'attendanceReview.dialog.confirmReject': 'Xác nhận từ chối',
  'attendanceReview.error.load': 'Không thể tải hàng chờ duyệt.',
  'attendanceReview.error.resolve':
    'Không thể chốt yêu cầu. Vui lòng tải lại và thử lại.',
  'attendanceReview.error.unauthorized': 'Phiên đăng nhập đã hết hạn.',
  'attendanceReview.error.forbidden':
    'Chỉ organizer tạo phiên mới được xử lý hàng chờ này.',
  'attendanceReview.error.notFound':
    'Không tìm thấy phiên hoặc bản ghi cần xử lý.',
  'attendanceReview.error.alreadyResolved':
    'Yêu cầu này đã được xử lý ở nơi khác. Hàng chờ đang được cập nhật.',
  'attendanceReview.error.windowClosed':
    'Đã ngoài thời gian chốt yêu cầu của phiên này.',
  'attendanceReview.error.tooManyRequests':
    'Bạn thao tác quá nhanh, vui lòng thử lại sau.',
  'attendanceReview.error.internal':
    'Máy chủ đang gặp sự cố, vui lòng thử lại sau.',
  // ---- Phiên điểm danh ----
  'sessions.page.description':
    'Quản lý các phiên điểm danh GPS do bạn tạo và theo dõi trạng thái.',
  'sessions.total': '{count} phiên điểm danh',
  'sessions.filter.label': 'Lọc theo người tổ chức',
  'sessions.filter.allOrganizers': 'Tất cả người tổ chức',
  'sessions.filter.loading': 'Đang tải danh sách người tổ chức...',
  'sessions.filter.loadError': 'Không thể tải danh sách người tổ chức.',
  'sessions.filter.invalidOrganizer': 'Người tổ chức được chọn không hợp lệ.',
  'sessions.filter.statusLabel': 'Trạng thái',
  'sessions.filter.allStatuses': 'Tất cả trạng thái',
  'sessions.emptyFiltered': 'Không có phiên điểm danh nào khớp bộ lọc.',
  'sessions.filter.includeCancelled': 'Hiện phiên đã huỷ',
  'sessions.emptyMaybeHiddenCancelled':
    'Không có phiên nào khớp bộ lọc. Có thể có phiên đã huỷ đang bị ẩn — bật "Hiện phiên đã huỷ" để xem.',
  'sessions.table.name': 'Phiên điểm danh',
  'sessions.table.time': 'Thời gian',
  'sessions.table.radius': 'Bán kính',
  'sessions.table.status': 'Trạng thái',
  'sessions.table.actions': 'Thao tác',
  'sessions.radiusValue': '{value} m',
  'sessions.empty': 'Chưa có phiên điểm danh nào.',
  'sessions.loadError': 'Không thể tải danh sách phiên điểm danh.',
  'sessions.status.open': 'Đang mở',
  'sessions.status.pending': 'Sắp diễn ra',
  'sessions.status.closed': 'Đã kết thúc',
  'sessions.status.cancelled': 'Đã huỷ',
  'sessions.reloading': 'Đang tải lại danh sách phiên...',
  'sessions.staleDataWarning':
    'Danh sách phiên có thể chưa được cập nhật do lỗi tải.',
  'sessions.createError': 'Không thể tạo phiên điểm danh.',
  'sessions.createSuccess': 'Tạo phiên điểm danh thành công.',
  'sessions.error.validation': 'Dữ liệu gửi lên không hợp lệ.',
  'sessions.error.unauthorized': 'Phiên đăng nhập đã hết hạn.',
  'sessions.error.forbidden': 'Bạn không có quyền thực hiện thao tác này.',
  'sessions.error.notFound': 'Không tìm thấy phiên điểm danh.',
  'sessions.error.conflict': 'Thao tác xung đột với dữ liệu hiện tại.',
  'sessions.error.tooManyRequests':
    'Bạn thao tác quá nhanh, vui lòng thử lại sau.',
  'sessions.error.internal': 'Máy chủ đang gặp sự cố, vui lòng thử lại sau.',
  'sessions.error.unknown': 'Đã có lỗi xảy ra, vui lòng thử lại.',
  'sessions.error.invalidTimeRange': 'Khoảng thời gian phiên không hợp lệ.',
  'sessions.error.invalidRadius': 'Bán kính điểm danh không hợp lệ.',
  'sessions.error.creationForbidden': 'Bạn không có quyền tạo phiên điểm danh.',
  'sessions.error.invalidCriteria': 'Tiêu chí người tham gia không hợp lệ.',
  'sessions.error.cancelInvalidStatus':
    'Không thể huỷ phiên đã đóng hoặc đã huỷ.',
  'sessions.error.updateInvalidStatus':
    'Không thể sửa phiên đã đóng hoặc đã huỷ.',
  'sessions.error.updateFieldLocked':
    'Phiên đang mở chỉ được sửa thời gian đóng.',
  'sessions.error.criteriaLocked':
    'Danh sách người tham gia đã được khởi tạo, không thể sửa tiêu chí.',
  'sessions.updateError': 'Không thể cập nhật phiên điểm danh.',
  'sessions.updateSuccess': 'Đã cập nhật phiên điểm danh.',
  'sessions.cancelError': 'Không thể huỷ phiên điểm danh.',

  'sessions.card.edit': 'Sửa',
  'sessions.card.cancel': 'Huỷ phiên',
  'sessions.card.cancelling': 'Đang huỷ...',
  'sessions.card.cancelConfirm': 'Huỷ phiên này? Phiên sẽ không thể mở lại.',
  'sessions.cancelSuccess': 'Đã huỷ phiên',

  // ---- Sửa phiên ----
  'sessions.edit.heading': 'Sửa phiên điểm danh',
  'sessions.edit.description':
    'Cập nhật thông tin phiên trong phạm vi trạng thái hiện tại cho phép',
  'sessions.edit.loading': 'Đang tải dữ liệu phiên để chỉnh sửa...',
  'sessions.edit.submit': 'Lưu thay đổi',
  'sessions.edit.submitting': 'Đang lưu...',
  'sessions.edit.timeHelp':
    'Thời gian đóng phải sau thời gian mở và chưa xảy ra.',
  'sessions.edit.openLockedTitle': 'Phiên đang mở',
  'sessions.edit.openLockedDescription':
    'Tên, giờ mở và vị trí đã được khóa. Bạn chỉ có thể điều chỉnh giờ đóng.',
  'sessions.edit.participantsUnchanged':
    'Tiêu chí và danh sách người tham gia được giữ nguyên trong lần cập nhật này.',
  'sessions.edit.unavailableTitle': 'Không thể sửa phiên này',
  'sessions.edit.backToDetail': 'Quay lại chi tiết phiên',

  // ---- Form tạo phiên ----
  'sessions.form.title': 'Tên phiên',
  'sessions.form.heading': 'Tạo phiên điểm danh mới',
  'sessions.form.description':
    'Cấu hình phạm vi GPS, thời gian và danh sách người tham gia',
  'sessions.form.close': 'Đóng cửa sổ tạo phiên',
  'sessions.form.locationSection': 'Toạ độ GPS & bán kính',
  'sessions.form.locationHelp':
    'Nhập trực tiếp hoặc dùng vị trí hiện tại, sau đó tinh chỉnh trên bản đồ.',
  'sessions.form.locationReady': 'Đã có vị trí',
  'sessions.form.openDate': 'Ngày mở',
  'sessions.form.openClock': 'Giờ mở',
  'sessions.form.closeDate': 'Ngày đóng',
  'sessions.form.closeClock': 'Giờ đóng',
  'sessions.form.titlePlaceholder': 'Ví dụ: Điểm danh ca sáng',
  'sessions.form.titleRequired': 'Vui lòng nhập tên phiên.',
  'sessions.form.latitude': 'Vĩ độ',
  'sessions.form.latitudeRequired':
    'Vui lòng nhập vĩ độ hoặc bấm lấy vị trí hiện tại.',
  'sessions.form.latitudeInvalid': 'Vĩ độ phải nằm trong khoảng -90 đến 90.',
  'sessions.form.longitude': 'Kinh độ',
  'sessions.form.longitudeRequired':
    'Vui lòng nhập kinh độ hoặc bấm lấy vị trí hiện tại.',
  'sessions.form.longitudeInvalid':
    'Kinh độ phải nằm trong khoảng -180 đến 180.',
  'sessions.form.radius': 'Bán kính (m)',
  'sessions.form.radiusRequired': 'Vui lòng nhập bán kính.',
  'sessions.form.radiusInvalid': 'Bán kính phải là số dương.',
  'sessions.form.openTime': 'Thời gian mở phiên',
  'sessions.form.timeSection': 'Thời gian phiên',
  'sessions.form.closeTime': 'Thời gian đóng phiên',
  'sessions.form.openTimeRequired': 'Vui lòng chọn thời gian mở phiên.',
  'sessions.form.closeTimeRequired': 'Vui lòng chọn thời gian đóng phiên.',
  'sessions.form.timeRangeInvalid':
    'Thời gian kết thúc phải sau thời gian bắt đầu.',
  'sessions.form.participantCodes': 'Mã người được phép tham gia',
  'sessions.form.participantCodesHint': 'Phân cách các mã bằng dấu phẩy',
  'sessions.form.participantCodesRequired':
    'Vui lòng chọn ít nhất một điều kiện người tham gia.',
  'sessions.form.participantCodesValid': '{count} mã hợp lệ',
  'sessions.form.useCurrentLocation': 'Lấy vị trí hiện tại',
  'sessions.form.locationSuccess': 'Đã lấy toạ độ hiện tại thành công.',
  'sessions.form.locationError': 'Không thể lấy vị trí hiện tại.',
  'sessions.form.locationPermissionDenied':
    'Bạn chưa cho phép trình duyệt truy cập vị trí.',
  'sessions.form.locationUnavailable':
    'Thiết bị hiện không xác định được vị trí.',
  'sessions.form.locationTimeout':
    'Lấy vị trí mất quá nhiều thời gian, vui lòng thử lại.',
  'sessions.form.submit': 'Tạo phiên điểm danh',
  'sessions.form.submitting': 'Đang tạo...',
  'sessions.form.cancel': 'Hủy',

  // ---- Wizard tạo phiên (trang `/sessions/new`) ----
  'sessions.form.step.details.title': 'Thông tin phiên',
  'sessions.form.step.details.description': 'Tên, vị trí và thời gian',
  'sessions.form.step.participants.title': 'Người tham gia',
  'sessions.form.step.participants.description':
    'Danh sách mã người tham gia được điểm danh',
  'sessions.form.next': 'Tiếp tục',
  'sessions.form.back': 'Quay lại',
  'sessions.form.locationModeLabel': 'Cách chọn vị trí',
  'sessions.form.locationMode.map': 'Chọn trên bản đồ',
  'sessions.form.locationMode.manual': 'Nhập toạ độ',
  'sessions.form.locating': 'Đang xác định vị trí hiện tại...',
  'sessions.form.mapNeedsCoordinates':
    'Hãy nhập toạ độ và bán kính hợp lệ hoặc bấm "Lấy vị trí hiện tại" trước khi mở bản đồ.',
  'sessions.form.mapHint':
    'Kéo điểm xanh để đổi tâm, kéo điểm ở rìa vòng tròn để đổi bán kính.',
  'sessions.form.participantsStepNote':
    'Chọn theo đơn vị, tag hoặc mã. Có thể kết hợp điều kiện bao gồm và loại trừ.',
  'sessions.form.participantHeading': 'Ai được phép điểm danh?',
  'sessions.form.editDetails': 'Sửa thông tin phiên',
  'sessions.form.draftSummary': 'Tóm tắt phiên',
  'sessions.form.draftSummaryHint': 'Cập nhật theo dữ liệu đang nhập',
  'sessions.form.participantsNextHint':
    'Ở bước tiếp theo, bạn sẽ chọn người tham gia theo đơn vị, tag hoặc mã.',
  'sessions.form.notSet': 'Chưa thiết lập',
  'sessions.form.untitled': 'Phiên chưa đặt tên',

  'sessions.form.pickLocationTitle': 'Chọn vị trí trên bản đồ',
  'sessions.form.confirmLocation': 'Xác nhận',
  'sessions.form.openMap': 'Chọn trên bản đồ',
  'sessions.form.geolocationPermissionDenied':
    'Bạn chưa cấp quyền truy cập vị trí',
  'sessions.form.geolocationUnavailable': 'Không thể xác định vị trí hiện tại',
  'sessions.form.geolocationTimeout': 'Hết thời gian chờ xác định vị trí',
  'sessions.form.unitInclude': 'Đơn vị (bao gồm)',
  'sessions.form.unitIncludeHint':
    'Nhập ID đơn vị, cách nhau dấu phẩy. VD: 1, 2, 3',
  'sessions.form.unitExclude': 'Đơn vị (loại trừ)',
  'sessions.form.unitExcludeHint': 'Nhập ID đơn vị cần loại trừ',
  'sessions.form.tagInclude': 'Tag (bao gồm)',
  'sessions.form.tagIncludeHint': 'Nhập ID tag, cách nhau dấu phẩy',
  'sessions.form.tagExclude': 'Tag (loại trừ)',
  'sessions.form.tagExcludeHint': 'Nhập ID tag cần loại trừ',
  'sessions.form.codeInclude': 'Mã người tham gia (bao gồm)',
  'sessions.form.codeIncludeHint': 'Mỗi dòng 1 mã, VD: 20210001, 20210002',
  'sessions.form.codeExclude': 'Mã người tham gia (loại trừ)',
  'sessions.form.codeExcludeHint': 'Mỗi dòng 1 mã cần loại trừ',
  // ---- Chi tiết phiên ----
  'sessionDetail.loading': 'Đang tải thông tin phiên điểm danh...',
  'sessionDetail.invalidId': 'Mã phiên điểm danh không hợp lệ.',
  'sessionDetail.loadError': 'Không thể tải thông tin phiên điểm danh.',
  'sessionDetail.backToList': 'Quay lại danh sách phiên',
  'sessionDetail.openTime': 'Thời gian mở',
  'sessionDetail.closeTime': 'Thời gian đóng',
  'sessionDetail.radius': 'Bán kính điểm danh',
  'sessionDetail.coordinates': 'Toạ độ',
  'sessionDetail.openMaps': 'Mở vị trí trên Google Maps',
  'sessionDetail.participants': 'Người tham gia',
  'sessionDetail.participantCount': '{count} người',
  'sessionDetail.refreshAria': 'Tải lại danh sách người tham gia',
  'sessionDetail.autoRefresh': 'Tự làm mới',
  'sessionDetail.autoRefreshAria': 'Bật hoặc tắt tự động làm mới',
  'sessionDetail.autoRefreshIntervalAria':
    'Số phút giữa mỗi lần tự động làm mới',
  'sessionDetail.minutes': 'phút',
  'sessionDetail.refreshError':
    'Không thể tải lại danh sách người tham gia. Vui lòng thử lại.',
  'sessionDetail.emptyParticipants':
    'Chưa có người tham gia trong phiên điểm danh này.',
  'sessionDetail.plannedParticipantsNote':
    'Danh sách dự kiến theo điều kiện hiện tại; có thể thay đổi trước khi roster được khởi tạo.',
  'sessionDetail.emptyPlannedParticipants':
    'Chưa có người tham gia phù hợp với điều kiện hiện tại.',
  'sessionDetail.participantCode': 'Mã người tham gia',
  'sessionDetail.present': 'Đã điểm danh',
  'sessionDetail.absent': 'Chưa điểm danh',
  'sessionDetail.late': 'Đi muộn',
  'sessionDetail.excused': 'Có phép',
  'users.title': 'Người dùng',
  'users.description': 'Tạo tài khoản và quản lý danh sách người dùng.',
  'users.listTitle': 'Danh sách người dùng',
  'users.listSubtitle': 'Tài khoản và vai trò hiện có trên hệ thống',
  'users.create': 'Tạo người dùng',
  'users.createHint': 'Tạo tài khoản đăng nhập cho người dùng mới.',
  'users.code': 'Mã người dùng',
  'users.fullname': 'Họ và tên',
  'users.role': 'Vai trò',
  'users.unit': 'Đơn vị',
  'users.id': 'ID',
  'users.username': 'Tên đăng nhập',
  'users.password': 'Mật khẩu',
  'users.selectUnit': 'Chọn đơn vị',
  'users.required': 'Vui lòng nhập đủ mã, họ tên và tên đăng nhập.',
  'users.unitRequired': 'Vui lòng chọn đơn vị.',
  'users.passwordMinLength': 'Mật khẩu phải có ít nhất 6 ký tự.',
  'users.cancel': 'Hủy',
  'users.save': 'Tạo tài khoản',
  'users.creating': 'Đang tạo...',
  'users.createSuccess': 'Đã tạo người dùng và tài khoản.',
  'users.createError': 'Không thể tạo người dùng và tài khoản.',
  'users.loadError': 'Không thể tải danh sách người dùng.',
  'users.empty': 'Chưa có người dùng nào.',
  'users.searchPlaceholder': 'Tìm theo mã hoặc họ tên...',
  'users.searchEmpty': 'Không tìm thấy người dùng phù hợp.',
  'users.total': 'Tổng người dùng',
  'users.organizers': 'Người tổ chức',
  'users.participants': 'Người tham gia',
  'users.filterAllRoles': 'Tất cả vai trò',
  'users.filterAllUnits': 'Tất cả đơn vị',

  // ---- Units (vi) ----
  'units.title': 'Đơn vị',
  'units.description':
    'Quản lý cây đơn vị: xem danh sách, cây, tạo và cập nhật đơn vị.',
  'units.treeTitle': 'Cây đơn vị',
  'units.treeSubtitle': 'Cấu trúc phân cấp từ API backend',
  'units.listTitle': 'Danh sách đơn vị',
  'units.listSubtitle': 'Tất cả đơn vị hiện có trên hệ thống',
  'units.create': 'Tạo đơn vị',
  'units.edit': 'Sửa đơn vị',
  'units.name': 'Tên đơn vị',
  'units.namePlaceholder': 'Ví dụ: Bộ phận vận hành',
  'units.nameRequired': 'Vui lòng nhập tên đơn vị',
  'units.parent': 'Đơn vị cha',
  'units.root': 'Đơn vị gốc (không có cha)',
  'units.children': 'đơn vị con',
  'units.empty': 'Chưa có đơn vị nào.',
  'units.treeEmpty': 'Cây đơn vị đang trống.',
  'units.loadError': 'Không thể tải danh sách đơn vị.',
  'units.treeLoadError': 'Không thể tải cây đơn vị.',
  'units.searchPlaceholder': 'Tìm kiếm theo tên đơn vị...',
  'units.searchEmpty': 'Không tìm thấy đơn vị nào khớp với từ khóa.',
  'units.cancel': 'Hủy',
  'units.save': 'Lưu thay đổi',
  'units.creating': 'Đang tạo...',
  'units.saving': 'Đang lưu...',
  'units.createSuccess': 'Tạo đơn vị thành công.',
  'units.updateSuccess': 'Cập nhật đơn vị thành công.',
  'units.createError': 'Không thể tạo đơn vị.',
  'units.updateError': 'Không thể cập nhật đơn vị.',
  'units.collapse': 'Thu gọn',
  'units.expand': 'Mở rộng',
  'units.level': 'Cấp {level}',
  'units.editUnit': 'Sửa đơn vị {name}',
  'units.nameTooLong': 'Tên đơn vị tối đa {max} ký tự',
  'units.nameLength': '{current}/{max} ký tự',
  'units.noChanges': 'Chưa có thay đổi',
  'units.error.notFound': 'Không tìm thấy đơn vị.',
  'units.error.parentNotFound': 'Đơn vị cha không tồn tại.',
  'units.error.selfReference': 'Đơn vị không thể là cha của chính nó.',
  'units.error.cycleDetected':
    'Không thể chuyển đơn vị xuống dưới đơn vị con của nó.',
  'units.error.hierarchyCorrupted': 'Cây đơn vị hiện tại bị lỗi vòng lặp.',
  'units.error.hasChildren': 'Đơn vị còn đơn vị con nên chưa thể xử lý.',
  // ---- Tags (vi) ----
  'tags.title': 'Thẻ tag',
  'tags.create': 'Tạo tag',
  'tags.name': 'Tên tag',
  'tags.namePlaceholder': 'Ví dụ: K16-CNTT',
  'tags.nameRequired': 'Vui lòng nhập tên tag',
  'tags.nameTooLong': 'Tên tag tối đa {max} ký tự',
  'tags.nameLength': '{current}/{max} ký tự',
  'tags.empty': 'Chưa có thẻ tag nào.',
  'tags.loadError': 'Không thể tải danh sách thẻ tag.',
  'tags.createError': 'Không thể tạo thẻ tag.',
  'tags.createSuccess': 'Tạo thẻ tag thành công.',
  'tags.delete': 'Xóa',
  'tags.deleteTitle': 'Xóa thẻ tag',
  'tags.deleteConfirm':
    'Xóa thẻ “{name}”? Các lượt gán của tag này sẽ bị xóa theo.',
  'tags.deleteError': 'Không thể xóa thẻ tag.',
  'tags.deleteSuccess': 'Đã xóa thẻ tag.',
  'tags.manageUsers': 'Quản lý user',
  'tags.users': 'User trong tag',
  'tags.usersEmpty': 'Tag này chưa được gán cho user nào.',
  'tags.userIdFallback': 'ID {id}',
  'tags.assignUser': 'Gán user',
  'tags.unassignUser': 'Gỡ khỏi tag',
  'tags.userIdLabel': 'ID người dùng',
  'tags.userIdPlaceholder': 'Nhập ID người dùng, ví dụ: 12',
  'tags.userIdInvalid': 'Vui lòng nhập ID người dùng là số nguyên dương',
  'tags.assignmentLoadError': 'Không thể tải danh sách user của tag.',
  'tags.assignmentError': 'Không thể cập nhật lượt gán của tag.',
  'tags.directoryLoadError': 'Không thể tải danh sách người dùng.',
  'tags.retry': 'Thử lại',
  'tags.cancel': 'Hủy',
  'tags.confirmDelete': 'Xóa tag',
  'tags.creating': 'Đang tạo...',
  'tags.deleting': 'Đang xóa...',
  'tags.loading': 'Đang tải thẻ tag...',
  'tags.closePanel': 'Đóng panel quản lý user',
  'tags.refreshError':
    'Tạo/xóa đã xong nhưng chưa tải lại được danh sách thẻ tag.',
  'tags.error.validation': 'Dữ liệu gửi lên không hợp lệ.',
  'tags.error.unauthorized': 'Phiên đăng nhập đã hết hạn.',
  'tags.error.forbidden': 'Bạn không có quyền với thẻ tag này.',
  'tags.error.notFound': 'Không tìm thấy thẻ tag.',
  'tags.error.conflict': 'Thao tác xung đột với dữ liệu hiện tại.',
  'tags.error.tooManyRequests': 'Bạn thao tác quá nhanh, vui lòng thử lại sau.',
  'tags.error.internal': 'Máy chủ đang gặp sự cố, vui lòng thử lại sau.',
  'tags.error.unknown': 'Đã có lỗi xảy ra, vui lòng thử lại.',
  'navigation.attendanceReviews': 'Kiểm duyệt điểm danh',
  'pages.attendanceReviews.description':
    'Rà soát và chốt các lượt điểm danh cần xác minh.',
  'attendanceReview.pageTitle': 'Kiểm duyệt điểm danh',
  'attendanceReview.pageDescription':
    'Rà soát các tín hiệu bất thường trước khi chốt kết quả điểm danh.',
  'attendanceReview.selectedSession': 'Đang kiểm duyệt: {title}',
  'attendanceReview.session': 'Phiên cần kiểm duyệt',
  'attendanceReview.loadingSessions': 'Đang tải các phiên cần kiểm duyệt...',
  'attendanceReview.emptySessions':
    'Chưa có phiên điểm danh nào để kiểm duyệt.',
  'attendanceReview.tabs.label': 'Chế độ kiểm duyệt',
  'attendanceReview.tabs.current': 'Phiên hiện tại',
  'attendanceReview.tabs.history': 'Lịch sử của tôi',
  'attendanceReview.current.emptyTitle': 'Không có phiên hiện tại',
  'attendanceReview.current.emptyDescription':
    'Không có phiên sắp diễn ra hoặc đang trong thời gian kiểm duyệt.',
  'attendanceReview.history.description':
    'Các quyết định kiểm duyệt do chính bạn đã thực hiện.',
  'attendanceReview.history.loading': 'Đang tải lịch sử kiểm duyệt...',
  'attendanceReview.history.loadError':
    'Không thể tải lịch sử kiểm duyệt của bạn.',
  'attendanceReview.history.emptyTitle': 'Chưa có lịch sử kiểm duyệt',
  'attendanceReview.history.emptyDescription':
    'Các quyết định bạn thực hiện sẽ xuất hiện tại đây.',
  'attendanceReview.history.participant': 'Người tham gia',
  'attendanceReview.history.session': 'Phiên điểm danh',
  'attendanceReview.history.decision': 'Quyết định',
  'attendanceReview.history.signals': 'Tín hiệu',
  'attendanceReview.history.note': 'Ghi chú',
  'attendanceReview.history.resolvedAt': 'Thời gian xử lý',
  'attendanceReview.history.approved': 'Đã duyệt',
  'attendanceReview.history.rejected': 'Đã từ chối',
} as const;
