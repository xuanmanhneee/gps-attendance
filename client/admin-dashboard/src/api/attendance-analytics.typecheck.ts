import type { attendanceSessionsApi } from './attendance-sessions.api';

// Chỉ biên dịch với tsc, không gửi request khi chạy ứng dụng.
export async function checkQueryTypes(
  analytics: typeof attendanceSessionsApi.analytics,
) {
  const openAt = { gte: '2026-01-01T00:00:00Z', lt: '2027-01-01T00:00:00Z' };
  const where = { openAt };
  const select = { total: true } as const;
  const { rows } = await analytics({
    select: { absent: true, attendanceRate: true },
    groupBy: { userCode: true, openAt: 'month', currentUnitId: true },
    where: { openAt, sessionId: { in: [1, 2] }, userCode: { equals: 'A' } },
    having: { absent: { gte: 3 }, attendanceRate: { lt: 0.8 } },
    orderBy: { absent: 'desc', openAt: 'asc' },
  });
  const row: {
    absent: number;
    attendanceRate: number | null;
    userCode: string;
    openAt: string;
    currentUnitId: number;
  } = rows[0];
  // @ts-expect-error Chưa chọn late.
  rows[0].late;
  // @ts-expect-error Lọc theo phiên không tự thêm sessionId vào kết quả.
  rows[0].sessionId;
  const totals = await analytics({ select, where });
  // @ts-expect-error Không nhóm theo người.
  totals.rows[0].userCode;
  // @ts-expect-error Chỉ số không tồn tại.
  await analytics({ select: { total: true, typo: true }, where });
  // @ts-expect-error Cần chọn ít nhất một chỉ số.
  await analytics({ select: {}, where });
  // @ts-expect-error ID phiên phải là số.
  await analytics({ select, where: { openAt, sessionId: { in: [1, '2'] } } });
  // @ts-expect-error Mã người dùng phải là chuỗi.
  await analytics({ select, where: { openAt, userCode: { equals: 1 } } });
  // @ts-expect-error Không hỗ trợ so sánh lớn hơn cho mã.
  await analytics({ select, where: { openAt, userCode: { gt: 'A' } } });
  // @ts-expect-error Không lọc trên chỉ số chưa chọn.
  await analytics({ select, where, having: { absent: { gte: 1 } } });
  // @ts-expect-error Không so sánh số lượt với chuỗi.
  await analytics({ select, where, having: { total: { gt: '2' } } });
  // @ts-expect-error Mỗi điều kiện cần ít nhất một toán tử.
  await analytics({ select, where, having: { total: {} } });
  // @ts-expect-error Chỉ hỗ trợ nhóm ngày hoặc tháng.
  await analytics({ select, where, groupBy: { openAt: 'year' } });
  // @ts-expect-error Không dùng in sau tổng hợp.
  await analytics({ select, where, having: { total: { in: [1] } } });
  // @ts-expect-error Không lọc chỉ số trong where.
  await analytics({ select, where: { openAt, total: { equals: 1 } } });
  // @ts-expect-error Không sắp xếp theo cột chưa chọn.
  await analytics({ select, where, orderBy: { sessionId: 'asc' } });
  const live = await analytics({
    scope: 'all',
    where: { sessionId: { equals: 1 } },
    select: { absentSessionIds: true, pending: true },
  });
  const ids: number[] = live.rows[0].absentSessionIds;
  await analytics({
    select: { absentSessionIds: true },
    where,
    // @ts-expect-error Mảng ID không phải chỉ số số học.
    having: { absentSessionIds: { gte: 1 } },
  });
  await analytics({
    select: { absentSessionIds: true },
    where,
    // @ts-expect-error Không sắp xếp theo mảng.
    orderBy: { absentSessionIds: 'asc' },
  });
  return { row, ids };
}
