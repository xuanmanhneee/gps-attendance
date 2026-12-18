import { useAuth } from '../../app/auth-provider';
import { useEffect, useMemo, useState } from 'react';
import {
  FiBookOpen,
  FiCalendar,
  FiClock,
  FiGrid,
  FiList,
  FiMapPin,
  FiPlus,
} from 'react-icons/fi';
import { Link } from 'react-router-dom';
import '../admin/admin-page.css';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import { Badge } from '../../components/ui/badge';
import { ComponentCard } from '../../components/ui/component-card';
import { PageBreadcrumb } from '../../components/ui/page-breadcrumb';
import type { Building, TimetableSlot } from '../../types';
import { ScheduleAttendanceModal } from './schedule-attendance-modal';

const DAY_LABELS: Record<number, string> = {
  1: 'Thứ 2',
  2: 'Thứ 3',
  3: 'Thứ 4',
  4: 'Thứ 5',
  5: 'Thứ 6',
  6: 'Thứ 7',
  7: 'Chủ nhật',
};

const EVENT_COLORS = [
  'border-l-brand-500 bg-brand-50/80 dark:bg-brand-500/15',
  'border-l-success-500 bg-success-50/80 dark:bg-success-500/15',
  'border-l-blue-light-500 bg-blue-light-50/80 dark:bg-blue-light-500/15',
  'border-l-warning-500 bg-warning-50/80 dark:bg-warning-500/15',
];

function formatMinute(total: number) {
  const h = String(Math.floor(total / 60)).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function TimetablePage() {
  const canSchedule = useAuth().user?.role === 'lecturer';
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [schedulingSlot, setSchedulingSlot] = useState<TimetableSlot | null>(
    null,
  );
  const [selectedDay, setSelectedDay] = useState<number>(0);
  const [viewMode, setViewMode] = useState<'week' | 'list'>('week');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  function load() {
    setLoading(true);
    setError('');
    Promise.all([lmsApi.timetable(), lmsApi.buildings()])
      .then(([slotList, buildingList]) => {
        setSlots(slotList);
        setBuildings(buildingList);
      })
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : 'Không thể tải thời khóa biểu',
        ),
      )
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  const visibleSlots = useMemo(
    () =>
      selectedDay === 0
        ? slots
        : slots.filter((slot) => slot.dayOfWeek === selectedDay),
    [slots, selectedDay],
  );

  const slotsByDay = useMemo(() => {
    const map = new Map<number, TimetableSlot[]>();
    for (let d = 1; d <= 7; d++) map.set(d, []);
    for (const slot of slots) {
      const list = map.get(slot.dayOfWeek) ?? [];
      list.push(slot);
      map.set(slot.dayOfWeek, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startMinute - b.startMinute);
    }
    return map;
  }, [slots]);

  const uniqueClasses = useMemo(
    () => new Set(slots.map((slot) => slot.classId)).size,
    [slots],
  );
  const uniqueRooms = useMemo(
    () => new Set(slots.map((slot) => slot.roomId).filter(Boolean)).size,
    [slots],
  );

  if (loading)
    return <AsyncState kind="loading" message="Đang tải thời khóa biểu…" />;
  if (error) return <AsyncState kind="error" message={error} onRetry={load} />;

  return (
    <div className="space-y-6">
      <PageBreadcrumb pageTitle="Thời khóa biểu" />

      {/* Metric Cards */}
      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-3"
        aria-label="Thống kê thời khóa biểu"
      >
        <div className="stat-card stat-card--lead">
          <FiCalendar />
          <div>
            <b>{slots.length}</b>
            <span>Tổng ca học trong tuần</span>
          </div>
        </div>
        <div className="stat-card">
          <FiBookOpen />
          <div>
            <b>{uniqueClasses}</b>
            <span>Lớp học phần đã xếp lịch</span>
          </div>
        </div>
        <div className="stat-card">
          <FiMapPin />
          <div>
            <b>{uniqueRooms}</b>
            <span>Phòng học đang sử dụng</span>
          </div>
        </div>
      </section>

      {/* Toolbar: View Switch + Day Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-gray-100 p-1 dark:bg-gray-800">
          <button
            type="button"
            onClick={() => setViewMode('week')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-all ${
              viewMode === 'week'
                ? 'bg-white text-gray-900 shadow-theme-xs dark:bg-gray-900 dark:text-white'
                : 'text-gray-500 hover:text-gray-800 dark:text-gray-400'
            }`}
          >
            <FiGrid className="h-4 w-4" /> Lịch tuần
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-all ${
              viewMode === 'list'
                ? 'bg-white text-gray-900 shadow-theme-xs dark:bg-gray-900 dark:text-white'
                : 'text-gray-500 hover:text-gray-800 dark:text-gray-400'
            }`}
          >
            <FiList className="h-4 w-4" /> Danh sách
          </button>
        </div>

        <Link className="button button--secondary" to="/courses">
          Quản lý theo lớp học phần
        </Link>
      </div>

      {viewMode === 'week' ? (
        <ComponentCard
          title="Lịch giảng dạy theo tuần"
          desc="Mỗi ca học gắn với phòng học thuộc tòa nhà có tọa độ GPS mặc định."
          action={<Badge color="primary">{slots.length} ca học</Badge>}
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-7">
            {[1, 2, 3, 4, 5, 6, 7].map((day) => {
              const daySlots = slotsByDay.get(day) ?? [];
              return (
                <div
                  key={day}
                  className="flex flex-col rounded-xl border border-gray-200 bg-gray-50/70 dark:border-gray-800 dark:bg-white/[0.02]"
                >
                  <div className="flex items-center justify-between border-b border-gray-200 px-3.5 py-2.5 dark:border-gray-800">
                    <span className="text-xs font-semibold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                      {DAY_LABELS[day]}
                    </span>
                    {daySlots.length > 0 && (
                      <Badge color="primary">{daySlots.length}</Badge>
                    )}
                  </div>
                  <div className="flex-1 space-y-2.5 p-2.5">
                    {daySlots.length ? (
                      daySlots.map((slot) => {
                        const sessionLink = slot.buildingId
                          ? `/courses/${slot.classId}/create-session?buildingId=${slot.buildingId}`
                          : `/courses/${slot.classId}/create-session`;
                        const colorCls =
                          EVENT_COLORS[slot.classId % EVENT_COLORS.length];
                        return (
                          <div
                            key={slot.id}
                            className={`rounded-lg border border-gray-200/80 border-l-4 p-2.5 dark:border-gray-800 ${colorCls}`}
                          >
                            <p className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                              {formatMinute(slot.startMinute)} –{' '}
                              {formatMinute(slot.endMinute)} ({slot.periods}t)
                            </p>
                            <Link
                              to={`/courses/${slot.classId}`}
                              className="mt-1 block text-xs font-semibold text-gray-900 hover:text-brand-600 dark:text-white dark:hover:text-brand-400"
                            >
                              {slot.className}
                            </Link>
                            <p className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                              {slot.classCode}
                              {slot.roomName ? ` · ${slot.roomName}` : ''}
                            </p>
                            {canSchedule && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSchedulingSlot(slot)}
                                  className="inline-flex items-center gap-1 rounded-md bg-brand-500 px-2 py-1 text-[11px] font-medium text-white shadow-theme-xs hover:bg-brand-600"
                                >
                                  <FiClock className="h-3 w-3" /> Hẹn giờ
                                </button>
                                <Link
                                  to={sessionLink}
                                  className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 text-[11px] font-medium text-brand-600 shadow-theme-xs hover:bg-brand-50 dark:bg-gray-900 dark:text-brand-400 dark:hover:bg-gray-800"
                                >
                                  <FiPlus className="h-3 w-3" /> 1 buổi
                                </Link>
                              </div>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <p className="py-6 text-center text-xs text-gray-400">
                        Trống
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </ComponentCard>
      ) : (
        <>
          <div
            className="day-filter-bar"
            role="tablist"
            aria-label="Lọc theo thứ"
          >
            <button
              type="button"
              className={`day-pill ${selectedDay === 0 ? 'day-pill--active' : ''}`}
              onClick={() => setSelectedDay(0)}
            >
              Tất cả ({slots.length})
            </button>
            {Object.entries(DAY_LABELS).map(([dayKey, label]) => {
              const day = Number(dayKey);
              const count = slots.filter(
                (slot) => slot.dayOfWeek === day,
              ).length;
              return (
                <button
                  key={day}
                  type="button"
                  className={`day-pill ${selectedDay === day ? 'day-pill--active' : ''}`}
                  onClick={() => setSelectedDay(day)}
                >
                  {label} {count > 0 ? `(${count})` : ''}
                </button>
              );
            })}
          </div>

          <ComponentCard
            title={
              selectedDay === 0
                ? 'Toàn bộ lịch học hiện hành'
                : `Lịch học ${DAY_LABELS[selectedDay]}`
            }
            desc="Danh sách chi tiết các ca học và vị trí phòng/tòa nhà."
            action={<Badge color="primary">{visibleSlots.length} ca học</Badge>}
          >
            {visibleSlots.length ? (
              <div className="admin-table-wrap">
                <table
                  className="admin-table"
                  aria-label="Thời khóa biểu lớp học phần"
                >
                  <thead>
                    <tr>
                      <th>Thời gian</th>
                      <th>Lớp học phần</th>
                      <th>Phòng / Tòa nhà (GPS)</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleSlots.map((slot) => {
                      const sessionLink = slot.buildingId
                        ? `/courses/${slot.classId}/create-session?buildingId=${slot.buildingId}`
                        : `/courses/${slot.classId}/create-session`;
                      return (
                        <tr key={slot.id}>
                          <td>
                            <b className="font-medium text-gray-800 dark:text-white/90">
                              {slot.scheduledDate
                                ? `${slot.scheduledDate} (${DAY_LABELS[slot.dayOfWeek] ?? `T${slot.dayOfWeek}`})`
                                : (DAY_LABELS[slot.dayOfWeek] ??
                                  `Thứ ${slot.dayOfWeek}`)}
                            </b>
                            <small>
                              {formatMinute(slot.startMinute)} –{' '}
                              {formatMinute(slot.endMinute)}
                            </small>
                          </td>
                          <td>
                            <Link
                              to={`/courses/${slot.classId}`}
                              className="font-medium text-brand-600 hover:underline dark:text-brand-400"
                            >
                              {slot.className}
                            </Link>
                            <small>
                              {slot.classCode} · GV {slot.lecturerCode}
                            </small>
                          </td>
                          <td>
                            <b className="font-medium text-gray-800 dark:text-white/90">
                              {slot.roomName
                                ? `${slot.roomName} (${slot.roomCode})`
                                : 'Chưa xếp phòng'}
                            </b>
                            {slot.buildingName && (
                              <small>{slot.buildingName}</small>
                            )}
                          </td>
                          <td>
                            {canSchedule && (
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  className="button button--primary !py-1.5 !px-3 text-xs"
                                  onClick={() => setSchedulingSlot(slot)}
                                >
                                  <FiClock className="h-3.5 w-3.5" /> Hẹn giờ
                                  định kỳ
                                </button>
                                <Link
                                  className="button button--secondary !py-1.5 !px-3 text-xs"
                                  to={sessionLink}
                                >
                                  <FiPlus className="h-3.5 w-3.5" /> Tạo 1 phiên
                                </Link>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <AsyncState
                kind="empty"
                message="Không có ca học nào trong ngày đã chọn."
              />
            )}
          </ComponentCard>
        </>
      )}

      {schedulingSlot && (
        <ScheduleAttendanceModal
          slot={schedulingSlot}
          buildings={buildings}
          onClose={() => setSchedulingSlot(null)}
        />
      )}
    </div>
  );
}
