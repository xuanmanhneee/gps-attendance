import { useEffect, useState, type FormEvent } from 'react';
import {
  FiArrowLeft,
  FiBarChart2,
  FiCalendar,
  FiTrash2,
  FiUserPlus,
} from 'react-icons/fi';
import { Link, useParams } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { useAuth } from '../../app/auth-provider';
import { AsyncState } from '../../components/async-state';
import type { CourseDetail, Room, RosterImportReport } from '../../types';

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
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // Roster import state (admin)
  const [rosterInput, setRosterInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState<RosterImportReport | null>(
    null,
  );
  const [rosterError, setRosterError] = useState('');

  // Timetable creation state (admin or assigned lecturer)
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [scheduledDate, setScheduledDate] = useState('');
  const [startTime, setStartTime] = useState('07:30');
  const [endTime, setEndTime] = useState('10:00');
  const [roomId, setRoomId] = useState('');
  const [slotSaving, setSlotSaving] = useState(false);
  const [slotError, setSlotError] = useState('');

  function load() {
    setLoading(true);
    setError('');
    Promise.all([lmsApi.course(classId), lmsApi.rooms()])
      .then(([courseDetail, roomList]) => {
        setDetail(courseDetail);
        setRooms(roomList);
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
      setRosterError('Nhập ít nhất một mã sinh viên (cách nhau bởi dấu phẩy hoặc xuống dòng).');
      return;
    }
    setImporting(true);
    setRosterError('');
    setImportReport(null);
    try {
      const result = await lmsApi.importRoster(classId, codes);
      setImportReport(result.report);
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

  if (loading)
    return <AsyncState kind="loading" message="Đang tải lớp học…" />;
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
    <>
      <Link className="back-link" to="/courses">
        <FiArrowLeft /> Danh sách lớp học phần
      </Link>
      <section className="detail-hero">
        <div>
          <p className="eyebrow">
            {detail.course.code}
            {detail.course.termName ? ` · ${detail.course.termName}` : ''}
            {detail.course.credits ? ` · ${detail.course.credits} tín chỉ` : ''}
          </p>
          <h1>{detail.course.name}</h1>
          <span>
            {detail.students.length}
            {detail.course.capacity ? `/${detail.course.capacity}` : ''} sinh viên
            {' · '}Giảng viên {detail.course.lecturerCode}
            {detail.course.roomName
              ? ` · Phòng ${detail.course.roomName}${detail.course.buildingName ? ` (${detail.course.buildingName})` : ''}`
              : ''}
          </span>
        </div>
        <div className="action-cluster">
          <Link
            className="button button--secondary"
            to={`/courses/${classId}/report`}
          >
            <FiBarChart2 /> Điểm chuyên cần & tổng kết
          </Link>
          <Link className="button button--primary" to={createSessionUrl}>
            <FiCalendar /> Tạo phiên điểm danh
          </Link>
        </div>
      </section>

      <section className="table-panel">
        <header className="section-header">
          <div>
            <p className="eyebrow">Đăng ký học phần (đồng bộ Tag)</p>
            <h2>Danh sách sinh viên</h2>
          </div>
          <span className="count-badge">{detail.students.length} thành viên</span>
        </header>

        {user?.role === 'admin' && (
          <form
            className="form-panel"
            style={{ marginBottom: '1rem' }}
            onSubmit={(event) => void handleImportRoster(event)}
          >
            <label className="field field--full">
              Thêm nhanh sinh viên vào lớp học phần (mã SV cách nhau bằng dấu phẩy hoặc xuống dòng)
              <input
                value={rosterInput}
                onChange={(event) => setRosterInput(event.target.value)}
                placeholder="VD: SV013, SV014, SV015"
              />
            </label>
            {rosterError && (
              <div className="alert alert--error field--full" role="alert">
                {rosterError}
              </div>
            )}
            {importReport && (
              <div className="alert alert--success field--full" role="status">
                Đã thêm: {importReport.importedCodes.length} · Đã có trong lớp:{' '}
                {importReport.alreadyEnrolledCodes.length} · Không hợp lệ:{' '}
                {importReport.unknownCodes.length} · Vượt sĩ số:{' '}
                {importReport.capacityExceededCodes.length}
              </div>
            )}
            <div className="field--full">
              <button
                className="button button--primary"
                disabled={importing}
              >
                <FiUserPlus />{' '}
                {importing ? 'Đang nhập & đồng bộ Tag…' : 'Nhập danh sách đăng ký'}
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
                  {student.fullname}
                  {student.email && <small>{student.email}</small>}
                </span>
                <span>{student.unitCode}</span>
                <span>
                  <i className="status status--success">Đã ghi danh</i>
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
      </section>

      <section className="table-panel" style={{ marginTop: '1.5rem' }}>
        <header className="section-header">
          <div>
            <p className="eyebrow">Thời khóa biểu lớp học phần</p>
            <h2>Lịch học</h2>
          </div>
          <span className="count-badge">{timetable.length} ca học</span>
        </header>

        {canManageTimetable && (
          <form
            className="form-panel"
            style={{ marginBottom: '1rem' }}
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
            <label className="field field--full">
              Phòng học (tự kế thừa GPS của tòa nhà)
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
              <div className="alert alert--error field--full" role="alert">
                {slotError}
              </div>
            )}
            <div className="field--full">
              <button
                className="button button--primary"
                disabled={slotSaving}
              >
                {slotSaving ? 'Đang thêm…' : 'Thêm ca học'}
              </button>
            </div>
          </form>
        )}

        {timetable.length ? (
          <div className="data-table" role="table" aria-label="Lịch học của lớp">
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
                    : DAY_LABELS[slot.dayOfWeek] ?? `Thứ ${slot.dayOfWeek}`}
                </b>
                <span>
                  {formatMinute(slot.startMinute)} –{' '}
                  {formatMinute(slot.endMinute)}
                </span>
                <span>
                  {slot.roomName
                    ? `${slot.roomName} (${slot.roomCode})`
                    : 'Chưa xếp phòng'}
                  {slot.buildingName && <small>{slot.buildingName}</small>}
                </span>
                <span style={{ display: 'flex', gap: '0.5rem' }}>
                  <Link
                    className="button button--secondary"
                    to={
                      slot.buildingId
                        ? `/courses/${classId}/create-session?buildingId=${slot.buildingId}`
                        : `/courses/${classId}/create-session`
                    }
                  >
                    Tạo phiên
                  </Link>
                  {canManageTimetable && (
                    <button
                      type="button"
                      className="icon-button"
                      title="Xóa ca học"
                      onClick={() => void handleDeleteSlot(slot.id)}
                    >
                      <FiTrash2 />
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <AsyncState kind="empty" message="Lớp chưa có lịch học." />
        )}
      </section>
    </>
  );
}
