import type { PermissionGrant } from "./attendance-grants.ts";

export const permissionGroups: {
  name: string;
  items: (PermissionGrant & { title: string; description: string })[];
}[] = [
  {
    name: "Cá nhân",
    items: [
      {
        permission: "user.read",
        scope: "own",
        title: "Xem hồ sơ cá nhân",
        description: "Xem thông tin của mình trên hệ thống điểm danh.",
      },
      {
        permission: "session.mine",
        scope: "own",
        title: "Xem lịch điểm danh",
        description: "Xem các buổi mình cần tham gia và lịch sử điểm danh.",
      },
      {
        permission: "attendance.checkin",
        scope: "own",
        title: "Tự điểm danh",
        description: "Gửi xác nhận có mặt trong buổi được đăng ký.",
      },
    ],
  },
  {
    name: "Buổi phụ trách",
    items: [
      {
        permission: "session.create",
        scope: "own",
        title: "Mở buổi điểm danh",
        description:
          "Tạo buổi mới với thời gian, vị trí và danh sách người tham gia.",
      },
      {
        permission: "session.read",
        scope: "own",
        title: "Xem buổi đã tạo",
        description: "Xem thông tin và trạng thái các buổi do mình tạo.",
      },
      {
        permission: "record.read",
        scope: "own",
        title: "Xem kết quả điểm danh",
        description: "Xem kết quả của từng người trong buổi do mình tạo.",
      },
      {
        permission: "session.cancel",
        scope: "own",
        title: "Hủy buổi điểm danh",
        description: "Hủy buổi do mình tạo khi trạng thái buổi cho phép.",
      },
      {
        permission: "analytics.read",
        scope: "own",
        title: "Xem thống kê cá nhân",
        description:
          "Tổng hợp số lượt có mặt, đi muộn và vắng trong các buổi mình tạo.",
      },
    ],
  },
  {
    name: "Toàn hệ thống LMS",
    items: [
      {
        permission: "session.read",
        scope: "all",
        title: "Xem mọi buổi điểm danh",
        description:
          "Xem thông tin của cả các buổi do người khác tạo trong LMS này.",
      },
      {
        permission: "record.read",
        scope: "all",
        title: "Xem toàn bộ kết quả",
        description:
          "Xem kết quả từng người trong mọi buổi do LMS này đồng bộ.",
      },
      {
        permission: "analytics.read",
        scope: "all",
        title: "Xem thống kê toàn LMS",
        description:
          "Tổng hợp tình hình điểm danh của tất cả các lớp trong LMS này.",
      },
    ],
  },
];
