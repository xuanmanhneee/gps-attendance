import { useMemo, useState, type FormEvent } from 'react';
import {
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiExternalLink,
  FiMapPin,
  FiX,
} from 'react-icons/fi';
import { Link } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { Badge } from '../../components/ui/badge';
import type {
  Building,
  ScheduleTimetableSessionsResult,
  TimetableSlot,
} from '../../types';

const DAY_LABELS: Record<number, string> = {
  1: 'Thứ 2',
  2: 'Thứ 3',
  3: 'Thứ 4',
  4: 'Thứ 5',
  5: 'Thứ 6',
  6: 'Thứ 7',
  7: 'Chủ nhật',
};

function formatMinute(total: number) {
  const h = String(Math.floor(total / 60)).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function todayYmd() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function previewDates(
  slot: TimetableSlot,
  startYmd: string,
  weeks: number,
): string[] {
  if (slot.scheduledDate) return [slot.scheduledDate];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startYmd) || weeks < 1) return [];
  const start = new Date(`${startYmd}T00:00:00Z`);
  const jsDay = start.getUTCDay();
  const isoDay = jsDay === 0 ? 7 : jsDay;
  const delta = (slot.dayOfWeek - isoDay + 7) % 7;
  const result: string[] = [];
  for (let i = 0; i < Math.min(weeks, 20); i++) {
    const dt = new Date(start.getTime() + (delta + i * 7) * 86_400_000);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    result.push(`${y}-${m}-${d}`);
  }
  return result;
}

export function ScheduleAttendanceModal({
  slot,
  buildings,
  onClose,
  onScheduled,
}: {
  slot: TimetableSlot;
  buildings: Building[];
  onClose: () => void;
  onScheduled?: (result: ScheduleTimetableSessionsResult) => void;
}) {
  const resolvedBuilding = buildings.find((b) => b.id === slot.buildingId);
  const [startDate, setStartDate] = useState(todayYmd);
  const [weeks, setWeeks] = useState(5);
  const [openTime, setOpenTime] = useState(() => formatMinute(slot.startMinute));
  const [closeTime, setCloseTime] = useState(() =>
    formatMinute(Math.min(slot.startMinute + 30, slot.endMinute)),
  );
  const [buildingId, setBuildingId] = useState<number>(
    slot.buildingId ?? buildings[0]?.id ?? 0,
  );
  const [radius, setRadius] = useState<number>(
    resolvedBuilding?.radius ?? buildings[0]?.radius ?? 100,
  );
  const [titlePrefix, setTitlePrefix] = useState(
    `${slot.classCode} — Điểm danh ${DAY_LABELS[slot.dayOfWeek] ?? ''}`.trim(),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ScheduleTimetableSessionsResult | null>(
    null,
  );

  const activeBuilding = buildings.find((b) => b.id === buildingId);
  const upcomingDates = useMemo(
    () => previewDates(slot, startDate, weeks),
    [slot, startDate, weeks],
  );

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const data = await lmsApi.scheduleTimetableSessions(slot.classId, slot.id, {
        startDate,
        weeks,
        openTime,
        closeTime,
        radius,
        buildingId: slot.buildingId ? undefined : buildingId || null,
        titlePrefix,
        timezoneOffsetMinutes: new Date().getTimezoneOffset(),
      });
      setResult(data);
      onScheduled?.(data);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Không thể đặt lịch điểm danh sang Attendance.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Hẹn giờ điểm danh theo thời khóa biểu"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-gray-200 bg-white shadow-theme-lg dark:border-gray-800 dark:bg-gray-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-6 py-5 dark:border-gray-800">
          <div>
            <p className="eyebrow">Hẹn giờ cố định sang Attendance</p>
            <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">
              {slot.className} ({slot.classCode})
            </h2>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {slot.scheduledDate
                ? `${slot.scheduledDate} (${DAY_LABELS[slot.dayOfWeek]})`
                : `Hàng tuần vào ${DAY_LABELS[slot.dayOfWeek]}`}{' '}
              · {formatMinute(slot.startMinute)} – {formatMinute(slot.endMinute)} (
              {slot.periods} tiết)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="icon-button !h-9 !w-9"
          >
            <FiX className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6">
          {/* Room -> Building GPS Notice */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50/70 px-4 py-3 text-xs dark:border-brand-500/20 dark:bg-brand-500/10">
            <div className="flex items-center gap-2.5 text-brand-700 dark:text-brand-300">
              <FiMapPin className="h-4 w-4 shrink-0" />
              <div>
                <b className="font-semibold">
                  Phòng hiển thị:{' '}
                  {slot.roomName
                    ? `${slot.roomName} (${slot.roomCode})`
                    : 'Chưa gắn phòng học'}
                </b>
                <span className="block text-brand-600/80 dark:text-brand-300/80">
                  {activeBuilding
                    ? `GPS lấy từ tòa nhà ${activeBuilding.name} (${activeBuilding.latitude}, ${activeBuilding.longitude})`
                    : 'Chọn tòa nhà GPS để gửi sang Attendance'}
                </span>
              </div>
            </div>
            <Badge color="primary">Tọa độ theo Tòa nhà</Badge>
          </div>

          {result ? (
            <div className="space-y-4">
              <div className="alert alert--success flex items-start gap-2.5" role="status">
                <FiCheckCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <b>
                    Đã tự động tạo {result.created.length} phiên điểm danh hẹn giờ trước trên Attendance!
                  </b>
                  {result.skippedCount > 0 && (
                    <span className="block text-xs mt-0.5">
                      Bỏ qua {result.skippedCount} buổi đã được đặt lịch trùng giờ trước đó.
                    </span>
                  )}
                </div>
              </div>

              {result.created.length > 0 && (
                <div className="max-h-60 overflow-y-auto rounded-xl border border-gray-200 divide-y divide-gray-100 dark:border-gray-800 dark:divide-gray-800">
                  {result.created.map(({ session }) => (
                    <div
                      key={session.externalId}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <b className="block truncate font-medium text-gray-800 dark:text-white/90">
                          {session.title}
                        </b>
                        <span className="text-xs text-gray-500 dark:text-gray-400">
                          {new Date(session.openAt).toLocaleString('vi-VN')} →{' '}
                          {new Date(session.closeAt).toLocaleTimeString('vi-VN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          · {session.radius}m
                        </span>
                      </div>
                      <Link
                        to={`/attendance/${encodeURIComponent(session.externalId)}`}
                        onClick={onClose}
                        className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
                      >
                        Chi tiết <FiExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  ))}
                </div>
              )}

              <div className="form-actions pt-2">
                <button
                  type="button"
                  className="button button--primary"
                  onClick={onClose}
                >
                  Đóng
                </button>
              </div>
            </div>
          ) : (
            <form
              className="grid grid-cols-1 gap-4 sm:grid-cols-2"
              onSubmit={(event) => void handleSubmit(event)}
            >
              <label className="field field--full">
                Tiêu đề mẫu cho các buổi điểm danh
                <input
                  required
                  maxLength={180}
                  value={titlePrefix}
                  onChange={(event) => setTitlePrefix(event.target.value)}
                />
              </label>

              <label className="field">
                Giờ mở điểm danh cố định
                <input
                  required
                  type="time"
                  value={openTime}
                  onChange={(event) => setOpenTime(event.target.value)}
                />
              </label>

              <label className="field">
                Giờ đóng điểm danh cố định
                <input
                  required
                  type="time"
                  value={closeTime}
                  onChange={(event) => setCloseTime(event.target.value)}
                />
              </label>

              {!slot.scheduledDate && (
                <>
                  <label className="field">
                    Áp dụng từ ngày
                    <input
                      required
                      type="date"
                      value={startDate}
                      onChange={(event) => setStartDate(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    Số tuần lặp lại (1–20 tuần)
                    <input
                      required
                      type="number"
                      min={1}
                      max={20}
                      value={weeks}
                      onChange={(event) => setWeeks(Number(event.target.value))}
                    />
                  </label>
                </>
              )}

              {!slot.buildingId && (
                <label className="field">
                  Tòa nhà GPS (do ca chưa gắn phòng)
                  <select
                    required
                    value={buildingId}
                    onChange={(event) => {
                      const nextId = Number(event.target.value);
                      setBuildingId(nextId);
                      const b = buildings.find((item) => item.id === nextId);
                      if (b) setRadius(b.radius);
                    }}
                  >
                    {buildings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.campus} · {b.code} · {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="field">
                Bán kính GPS (mét)
                <input
                  required
                  type="number"
                  min={1}
                  max={1000}
                  value={radius}
                  onChange={(event) => setRadius(Number(event.target.value))}
                />
              </label>

              {/* Preview Dates */}
              <div className="field--full rounded-xl border border-gray-200 bg-gray-50 p-3.5 dark:border-gray-800 dark:bg-white/[0.02]">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-gray-300">
                  <span className="inline-flex items-center gap-1.5">
                    <FiCalendar className="h-3.5 w-3.5 text-brand-500" />
                    Các buổi sẽ tự động tạo phiên hẹn trước sang Attendance
                  </span>
                  <Badge color="info">{upcomingDates.length} buổi</Badge>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {upcomingDates.map((d) => (
                    <span
                      key={d}
                      className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
                    >
                      <FiClock className="h-3 w-3 text-brand-500" />
                      {d} ({openTime}–{closeTime})
                    </span>
                  ))}
                </div>
              </div>

              {error && (
                <div className="alert alert--error field--full" role="alert">
                  {error}
                </div>
              )}

              <div className="form-actions field--full pt-2">
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={onClose}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="button button--primary"
                  disabled={submitting || !activeBuilding}
                >
                  {submitting
                    ? 'Đang gửi sang Attendance…'
                    : `Đặt lịch ${upcomingDates.length} buổi sang Attendance`}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
