import type { PermissionGrant } from "./attendance-grants.ts";

export const permissionGroups: {
  name: string;
  items: (PermissionGrant & { title: string; description: string })[];
}[] = [
  {
    name: "Thành viên",
    items: [
      {
        permission: "user.read",
        scope: "own",
        title: "Xem hồ sơ cá nhân",
        description: "Xem thông tin của mình.",
      },
      {
        permission: "session.mine",
        scope: "own",
        title: "Xem lịch điểm danh",
        description: "Xem lịch và lịch sử tham gia.",
      },
      {
        permission: "attendance.checkin",
        scope: "own",
        title: "Tự điểm danh",
        description: "Xác nhận mình có mặt.",
      },
    ],
  },
  {
    name: "Người tổ chức",
    items: [
      {
        permission: "session.create",
        scope: "own",
        title: "Mở buổi điểm danh",
        description: "Chọn giờ, vị trí và thành viên.",
      },
      {
        permission: "session.read",
        scope: "own",
        title: "Xem buổi đã tạo",
        description: "Xem trạng thái buổi mình tạo.",
      },
      {
        permission: "record.read",
        scope: "own",
        title: "Xem kết quả điểm danh",
        description: "Xem ai có mặt trong buổi mình tạo.",
      },
      {
        permission: "session.cancel",
        scope: "own",
        title: "Hủy buổi điểm danh",
        description: "Hủy buổi do mình tạo.",
      },
      {
        permission: "analytics.read",
        scope: "own",
        title: "Xem thống kê buổi điểm danh",
        description: "Tổng hợp các buổi mình tạo.",
      },
    ],
  },
  {
    name: "Quản trị viên",
    items: [
      {
        permission: "session.read",
        scope: "all",
        title: "Xem mọi buổi điểm danh",
        description: "Xem mọi buổi trong LMS.",
      },
      {
        permission: "record.read",
        scope: "all",
        title: "Xem toàn bộ kết quả",
        description: "Xem kết quả của mọi thành viên.",
      },
      {
        permission: "analytics.read",
        scope: "all",
        title: "Xem thống kê toàn LMS",
        description: "Tổng hợp điểm danh mọi lớp.",
      },
    ],
  },
];
