import { request } from '../../api/http-client';
import { useEffect, useState, type FormEvent } from 'react';
import {
  FiArrowLeft,
  FiBarChart2,
  FiCalendar,
  FiClock,
  FiExternalLink,
  FiMapPin,
  FiTrash2,
  FiUserPlus,
  FiUsers,
} from 'react-icons/fi';
import { Link, useParams } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { useAuth } from '../../app/auth-provider';
import { AsyncState } from '../../components/async-state';
import { Badge } from '../../components/ui/badge';
import { ComponentCard } from '../../components/ui/component-card';
import { PageBreadcrumb } from '../../components/ui/page-breadcrumb';
import type {
  Building,
  CourseDetail,
  LmsScheduledSession,
  Room,
  RosterImportReport,
  TimetableSlot,
} from '../../types';
import { ScheduleAttendanceModal } from '../timetable/schedule-attendance-modal';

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

function parseTimeToMinute(value: string) {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
}

export function CourseDetailPage() {
  const classId = Number(useParams().classId);
  const { user } = useAuth();
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [sessions, setSessions] = useState<LmsScheduledSession[]>([]);
  const [schedulingSlot, setSchedulingSlot] = useState<TimetableSlot | null>(
    null,
  );
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const [replace, setReplace] = useState(false);
  const [history, setHistory] = useState<
    { at: string; action: string; code: string }[]
  >([]);
  const rosterUrl = '/api/admin/classes/' + classId + '/roster/';
  const [rosterInput, setRosterInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState<RosterImportReport | null>(
    null,
  );
  const [rosterError, setRosterError] = useState('');

  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [scheduledDate, setScheduledDate] = useState('');
  const [startTime, setStartTime] = useState('07:30');
  const [endTime, setEndTime] = useState('10:00');
  const [periods, setPeriods] = useState(3);
  const [roomId, setRoomId] = useState('');
  const [slotSaving, setSlotSaving] = useState(false);
  const [slotError, setSlotError] = useState('');

  function load() {
    setLoading(true);
    setError('');
    Promise.all([
      lmsApi.course(classId),
      lmsApi.rooms(),
      lmsApi.buildings(),
      lmsApi.classSessions(classId),
    ])
      .then(([courseDetail, roomList, buildingList, sessionList]) => {
        setDetail(courseDetail);
        setRooms(roomList);
        setBuildings(buildingList);
        setSessions(sessionList);
        if (!roomId && courseDetail.course.roomId) {
          setRoomId(String(courseDetail.course.roomId));
        }
      })
      .catch((reason) =>
        setError(
          reason instanceof Error ? reason.message : 'Không thể tải lớp học',
        ),
      )
      .finally(() => setLoading(false));
  }

  useEffect(load, [classId]);

  async function handleImportRoster(event: FormEvent) {
    event.preventDefault();
    const codes = rosterInput
      .split(/[\s,;]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (!codes.length) {
      setRosterError(
        'Nhập ít nhất một mã sinh viên (cách nhau bởi dấu phẩy hoặc xuống dòng).',
      );
      return;
    }
    setImporting(true);
    setRosterError('');
    setImportReport(null);
    try {
      const p = await request<RosterImportReport & { removed: string[] }>(
        rosterUrl + 'preview',
        {
          method: 'POST',
          body: JSON.stringify({ studentCodes: codes, replace }),
        },
      );
      const preview = [
        'Thêm ' + p.importedCodes.join(', '),
        'Rút ' + p.removed.join(', '),
        'Đã có ' + p.alreadyEnrolledCodes.join(', '),
        'Trùng ' + p.duplicateCodes.join(', '),
        'Mã sai ' + p.unknownCodes.join(', '),
        'Quá sức chứa ' + p.capacityExceededCodes.join(', '),
      ].join('\n');
      if (replace && (p.unknownCodes.length || p.capacityExceededCodes.length))
        throw new Error(preview);
      if (!confirm(preview + '\nXác nhận cập nhật?')) return;
      if (replace) {
        await lmsApi.replaceRoster(classId, codes);
        setImportReport(p);
      } else
        setImportReport((await lmsApi.importRoster(classId, codes)).report);
      setHistory([]);
      setReplace(false);
      setRosterInput('');
      load();
    } catch (reason) {
      setRosterError(
        reason instanceof Error
          ? reason.message
          : 'Không thể cập nhật danh sách đăng ký học phần.',
      );
    } finally {
      setImporting(false);
    }
  }

  async function handleAddSlot(event: FormEvent) {
    event.preventDefault();
    setSlotSaving(true);
    setSlotError('');
    try {
      await lmsApi.createTimetableSlot(classId, {
        dayOfWeek,
        scheduledDate: scheduledDate || null,
        startMinute: parseTimeToMinute(startTime),
        endMinute: parseTimeToMinute(endTime),
        periods,
        roomId: roomId ? Number(roomId) : null,
      });
      setScheduledDate('');
      load();
    } catch (reason) {
      setSlotError(
        reason instanceof Error ? reason.message : 'Không thể thêm lịch học.',
      );
    } finally {
      setSlotSaving(false);
    }
  }

  async function handleDeleteSlot(slotId: number) {
    try {
      await lmsApi.deleteTimetableSlot(classId, slotId);
      load();
    } catch (reason) {
      setSlotError(
        reason instanceof Error ? reason.message : 'Không thể xóa ca học.',
      );
    }
  }

  if (loading) return <AsyncState kind="loading" message="Đang tải lớp học…" />;
  if (error || !detail)
    return (
      <AsyncState
        kind="error"
        message={error || 'Không tìm thấy lớp học'}
        onRetry={load}
      />
    );

  const canManageTimetable =
    user?.role === 'admin' || user?.code === detail.course.lecturerCode;
  const timetable = detail.timetable ?? [];
  const createSessionUrl = detail.course.buildingId
    ? `/courses/${classId}/create-session?buildingId=${detail.course.buildingId}`
    : `/courses/${classId}/create-session`;

  return (
    <div className="space-y-6">
      <PageBreadcrumb
        pageTitle={detail.course.name}
        crumbs={[
          { label: 'Tổng quan', to: '/' },
          { label: 'Lớp học phần', to: '/courses' },
          { label: detail.course.code },
        ]}
      />

      <Link className="back-link" to="/courses">
        <FiArrowLeft className="h-4 w-4" /> Danh sách lớp học phần
      </Link>

      {/* Course Hero Banner (TailAdmin Brand Card) */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-600 via-brand-700 to-brand-900 p-6 sm:p-7 text-white shadow-theme-sm">
        <div className="relative z-10 flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-brand-100">
              <span className="rounded-full bg-white/15 px-2.5 py-0.5 font-semibold text-white">
                {detail.course.code}
              </span>
              {detail.course.termName && <span>{detail.course.termName}</span>}
              {detail.course.credits && (
                <span>· {detail.course.credits} tín chỉ</span>
              )}
              {detail.course.totalPeriods && (
                <span>· {detail.course.totalPeriods} tiết</span>
              )}
            </div>
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight sm:text-3xl">
              {detail.course.name}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-brand-100">
              <span className="inline-flex items-center gap-1.5">
                <FiUsers className="h-4 w-4" />
                {detail.students.length}
                {detail.course.capacity
                  ? `/${detail.course.capacity}`
                  : ''}{' '}
                sinh viên · GV {detail.course.lecturerCode}
              </span>
              {detail.course.roomName && (
                <span className="inline-flex items-center gap-1.5">
                  <FiMapPin className="h-4 w-4" />
                  {detail.course.roomName}
                  {detail.course.buildingName
                    ? ` (${detail.course.buildingName})`
                    : ''}
                </span>
              )}
            </div>
          </div>

          <div className="action-cluster">
            <Link
              className="button button--light"
              to={`/courses/${classId}/report`}
            >
              <FiBarChart2 className="h-4 w-4" /> Điểm chuyên cần & cảnh báo
            </Link>
            {user?.role === 'lecturer' && (
              <Link
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-white/15 px-4 py-2.5 text-sm font-medium text-white backdrop-blur-xs hover:bg-white/25 transition-colors border border-white/20"
                to={createSessionUrl}
              >
                <FiCalendar className="h-4 w-4" /> Tạo phiên điểm danh
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* Roster Section */}
      <ComponentCard
        title="Danh sách sinh viên"
        desc="Đăng ký học phần (tự động đồng bộ Tag sang Attendance)."
        action={
          <Badge color="primary">{detail.students.length} thành viên</Badge>
        }
      >
        {user?.role === 'admin' && (
          <form
            className="mb-5 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-white/[0.02] space-y-3"
            onSubmit={(event) => void handleImportRoster(event)}
          >
            <label className="field">
              Danh sách sinh viên (mã SV cách nhau bằng dấu phẩy hoặc xuống
              dòng)
              <input
                value={rosterInput}
                onChange={(event) => setRosterInput(event.target.value)}
                placeholder="VD: SV013, SV014, SV015"
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => setReplace(e.target.checked)}
              />{' '}
              Thay toàn bộ danh sách, rút các mã không có trong danh sách mới
            </label>
            <button
              type="button"
              className="button button--secondary"
              onClick={async () => {
                try {
                  setHistory(await request(rosterUrl + 'history'));
                } catch (e) {
                  setRosterError(String(e));
                }
              }}
            >
              Lịch sử
            </button>
            {history.map((h, i) => (
              <p key={i}>
                {h.at} · {h.action} · {h.code}
              </p>
            ))}
            <button
              type="button"
              className="button button--secondary"
              onClick={async () => {
                const code = prompt('Mã sinh viên cần chuyển')
                  ?.trim()
                  .toUpperCase();
                if (!code) return;
                try {
                  const options = (await lmsApi.courses()).filter(
                    (c) => c.id !== classId,
                  );
                  const target = prompt(
                    'Mã lớp đích\n' + options.map((c) => c.code).join(', '),
                  );
                  if (!target) return;
                  const to = options.find(
                    (c) => c.code === target.trim().toUpperCase(),
                  );
                  if (!to) throw new Error('Không tìm thấy lớp đích');
                  if (!confirm('Chuyển ' + code + ' sang ' + to.code + '?'))
                    return;
                  await request(rosterUrl + 'transfer', {
                    method: 'POST',
                    body: JSON.stringify({ code, to: to.id }),
                  });
                  setHistory([]);
                  load();
                } catch (e) {
                  setRosterError(String(e));
                }
              }}
            >
              Chuyển lớp
            </button>
            {rosterError && (
              <div className="alert alert--error" role="alert">
                {rosterError}
              </div>
            )}
            {importReport && (
              <div className="alert alert--success" role="status">
                Đã thêm: {importReport.importedCodes.length} · Đã có trong lớp:{' '}
                {importReport.alreadyEnrolledCodes.length} · Không hợp lệ:{' '}
                {importReport.unknownCodes.length} · Vượt sĩ số:{' '}
                {importReport.capacityExceededCodes.length}
              </div>
            )}
            <div>
              <button
                type="submit"
                className="button button--primary"
                disabled={importing}
              >
                <FiUserPlus className="h-4 w-4" />
                {importing
                  ? 'Đang nhập & đồng bộ Tag…'
                  : 'Nhập danh sách đăng ký'}
              </button>
            </div>
          </form>
        )}

        {detail.students.length ? (
          <div
            className="data-table"
            role="table"
            aria-label="Danh sách sinh viên"
          >
            <div className="data-table__head" role="row">
              <span>Mã sinh viên</span>
              <span>Họ và tên</span>
              <span>Đơn vị</span>
              <span>Trạng thái</span>
            </div>
            {detail.students.map((student) => (
              <div className="data-table__row" role="row" key={student.code}>
                <b>{student.code}</b>
                <span>
                  <span className="font-medium text-gray-800 dark:text-white/90">
                    {student.fullname}
                  </span>
                  {student.email && <small>{student.email}</small>}
                </span>
                <span>{student.unitCode}</span>
                <span>
                  <Badge color="success">Đã ghi danh</Badge>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <AsyncState
            kind="empty"
            message="Lớp chưa có sinh viên trong danh sách đăng ký học phần."
          />
        )}
      </ComponentCard>

      {/* Timetable Section */}
      <ComponentCard
        title="Lịch học của lớp học phần"
        desc="Các ca học trong tuần gắn với phòng học & tòa nhà GPS."
        action={<Badge color="info">{timetable.length} ca học</Badge>}
      >
        {canManageTimetable && (
          <form
            className="mb-5 grid grid-cols-1 gap-4 rounded-xl border border-gray-200 bg-gray-50 p-4 sm:grid-cols-2 lg:grid-cols-3 dark:border-gray-800 dark:bg-white/[0.02]"
            onSubmit={(event) => void handleAddSlot(event)}
          >
            <label className="field">
              Thứ trong tuần
              <select
                value={dayOfWeek}
                onChange={(event) => setDayOfWeek(Number(event.target.value))}
              >
                {Object.entries(DAY_LABELS).map(([day, label]) => (
                  <option key={day} value={day}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Hoặc ngày cụ thể (tùy chọn)
              <input
                type="date"
                value={scheduledDate}
                onChange={(event) => setScheduledDate(event.target.value)}
              />
            </label>
            <label className="field">
              Số tiết / buổi
              <input
                type="number"
                min={1}
                max={10}
                required
                value={periods}
                onChange={(event) => setPeriods(Number(event.target.value))}
              />
            </label>
            <label className="field">
              Giờ bắt đầu
              <input
                type="time"
                required
                value={startTime}
                onChange={(event) => setStartTime(event.target.value)}
              />
            </label>
            <label className="field">
              Giờ kết thúc
              <input
                type="time"
                required
                value={endTime}
                onChange={(event) => setEndTime(event.target.value)}
              />
            </label>
            <label className="field">
              Phòng học (tự kế thừa GPS tòa nhà)
              <select
                value={roomId}
                onChange={(event) => setRoomId(event.target.value)}
              >
                <option value="">Chưa chọn phòng</option>
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name} ({room.code})
                    {room.floor ? ` · ${room.floor}` : ''}
                  </option>
                ))}
              </select>
            </label>
            {slotError && (
              <div className="alert alert--error col-span-full" role="alert">
                {slotError}
              </div>
            )}
            <div className="col-span-full flex justify-end">
              <button
                type="submit"
                className="button button--primary"
                disabled={slotSaving}
              >
                {slotSaving ? 'Đang thêm…' : 'Thêm ca học'}
              </button>
            </div>
          </form>
        )}

        {timetable.length ? (
          <div
            className="data-table"
            role="table"
            aria-label="Lịch học của lớp"
          >
            <div className="data-table__head" role="row">
              <span>Thứ / Ngày</span>
              <span>Khung giờ</span>
              <span>Phòng / Tòa nhà</span>
              <span>Thao tác</span>
            </div>
            {timetable.map((slot) => (
              <div className="data-table__row" role="row" key={slot.id}>
                <b>
                  {slot.scheduledDate
                    ? `${slot.scheduledDate} (${DAY_LABELS[slot.dayOfWeek] ?? `T${slot.dayOfWeek}`})`
                    : (DAY_LABELS[slot.dayOfWeek] ?? `Thứ ${slot.dayOfWeek}`)}
                </b>
                <span>
                  {formatMinute(slot.startMinute)} –{' '}
                  {formatMinute(slot.endMinute)}
                  <small>{slot.periods} tiết</small>
                </span>
                <span>
                  {slot.roomName
                    ? `${slot.roomName} (${slot.roomCode})`
                    : 'Chưa xếp phòng'}
                  {slot.buildingName && <small>{slot.buildingName}</small>}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  {user?.role === 'lecturer' && (
                    <>
                      <button
                        type="button"
                        className="button button--primary whitespace-nowrap !py-1.5 !px-3 text-xs"
                        onClick={() => setSchedulingSlot(slot)}
                      >
                        <FiClock className="h-3.5 w-3.5" /> Hẹn giờ
                      </button>
                      <Link
                        className="button button--secondary whitespace-nowrap !py-1.5 !px-3 text-xs"
                        to={
                          slot.buildingId
                            ? `/courses/${classId}/create-session?buildingId=${slot.buildingId}`
                            : `/courses/${classId}/create-session`
                        }
                      >
                        Tạo 1 phiên
                      </Link>
                    </>
                  )}
                  {canManageTimetable && (
                    <button
                      type="button"
                      className="icon-button !h-8 !w-8 text-error-600 hover:bg-error-50 dark:text-error-500 dark:hover:bg-error-500/15"
                      title="Xóa ca học"
                      onClick={() => void handleDeleteSlot(slot.id)}
                    >
                      <FiTrash2 className="h-4 w-4" />
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <AsyncState kind="empty" message="Lớp chưa có lịch học." />
        )}
      </ComponentCard>

      {/* Pre-scheduled & Created Sessions */}
      <ComponentCard
        title="Phiên điểm danh đã đặt lịch"
        desc="Các phiên đã tạo hoặc hẹn giờ định kỳ và đồng bộ sang hệ thống Attendance."
        action={<Badge color="primary">{sessions.length} phiên</Badge>}
      >
        {sessions.length ? (
          <div
            className="data-table"
            role="table"
            aria-label="Danh sách phiên điểm danh"
          >
            <div className="data-table__head" role="row">
              <span>Tiêu đề phiên</span>
              <span>Thời gian mở – đóng</span>
              <span>Bán kính / GPS tòa nhà</span>
              <span>Chi tiết</span>
            </div>
            {sessions.map((session) => (
              <div
                className="data-table__row"
                role="row"
                key={session.externalId}
              >
                <span>
                  <b>{session.title}</b>
                  <small className="font-mono">
                    {session.externalId} · {session.syncState}
                  </small>
                </span>
                <span>
                  {new Date(session.openAt).toLocaleString('vi-VN')}
                  <small>
                    Đóng:{' '}
                    {new Date(session.closeAt).toLocaleTimeString('vi-VN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </small>
                </span>
                <span>
                  <b>{session.radius} m</b>
                  <small className="font-mono">
                    {session.latitude}, {session.longitude}
                  </small>
                </span>
                <span>
                  <Link
                    to={`/attendance/${encodeURIComponent(session.externalId)}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
                  >
                    Xem trên Attendance{' '}
                    <FiExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <AsyncState
            kind="empty"
            message="Chưa có phiên điểm danh nào được đặt lịch cho lớp này. Nhấn “Hẹn giờ” ở ca học bên trên."
          />
        )}
      </ComponentCard>

      {schedulingSlot && (
        <ScheduleAttendanceModal
          slot={schedulingSlot}
          buildings={buildings}
          onClose={() => setSchedulingSlot(null)}
          onScheduled={(res) => setSessions(res.sessions)}
        />
      )}
    </div>
  );
}
