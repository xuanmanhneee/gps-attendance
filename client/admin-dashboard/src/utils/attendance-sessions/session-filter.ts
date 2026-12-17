/**
 * Logic thuần cho bộ lọc organizer trên trang danh sách phiên (role admin).
 *
 * Tách khỏi component/hook để có thể kiểm tra bằng `node:test` mà không cần
 * DOM, và để quy tắc "không gọi API khi dữ liệu lọc không hợp lệ" được kiểm
 * chứng độc lập với React.
 */

/** Kết quả chọn organizer trên UI: null id nghĩa là "Tất cả organizer". */
export type SessionListScopeSelection =
  | { scope: 'all' }
  | { scope: 'created-by'; createdByUserId: number };

/** id organizer hợp lệ: số nguyên dương (khớp guard ở API client). */
export const isValidOrganizerUserId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

/**
 * Quyết định phạm vi tải danh sách phiên theo lựa chọn trên UI.
 *
 * - `null` (Tất cả organizer) → dùng `GET /v0/attendance-sessions` (toàn bộ).
 * - id hợp lệ → dùng `GET /v0/attendance-sessions/created-by?userId=...`.
 * - id không hợp lệ → trả `null`: caller KHÔNG được gọi API nào cả.
 */
export const resolveSessionListScope = (
  selectedOrganizerUserId: number | null,
): SessionListScopeSelection | null => {
  if (selectedOrganizerUserId === null) {
    return { scope: 'all' };
  }

  if (!isValidOrganizerUserId(selectedOrganizerUserId)) {
    return null;
  }

  return { scope: 'created-by', createdByUserId: selectedOrganizerUserId };
};

export type LoadTracker = {
  /** Mở một request mới, trả về id của request đó. */
  begin: () => number;
  /** `true` khi request vẫn là request mới nhất, được phép ghi state. */
  isActive: (requestId: number) => boolean;
};

/**
 * Theo dõi request mới nhất để chặn stale response.
 *
 * Khi đổi organizer, request của organizer trước có thể hoàn thành sau request
 * mới; response cũ phải bị bỏ qua thay vì ghi đè dữ liệu của organizer hiện
 * tại. Không dùng state React để tránh phụ thuộc vào thứ tự render.
 */
export const createLoadTracker = (): LoadTracker => {
  let latestRequestId = 0;

  return {
    begin: () => {
      latestRequestId += 1;

      return latestRequestId;
    },
    isActive: (requestId: number) => latestRequestId === requestId,
  };
};