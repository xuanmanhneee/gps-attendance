import { useEffect, useState } from 'react';
import { FiCalendar, FiMapPin, FiPlus } from 'react-icons/fi';
import { Link } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import type { TimetableSlot } from '../../types';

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

export function TimetablePage() {
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  function load() {
    setLoading(true);
    setError('');
    lmsApi
      .timetable()
      .then(setSlots)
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

  if (loading)
    return <AsyncState kind="loading" message="Đang tải thời khóa biểu…" />;
  if (error)
    return <AsyncState kind="error" message={error} onRetry={load} />;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">Lịch giảng dạy & học tập</p>
          <h1>Thời khóa biểu</h1>
          <span>
            Mỗi ca học gắn với phòng học thuộc tòa nhà có tọa độ GPS mặc định.
          </span>
        </div>
        <Link className="button button--secondary" to="/courses">
          Quản lý theo lớp học phần
        </Link>
      </header>

      <section className="table-panel">
        <header className="section-header">
          <div>
            <p className="eyebrow">Danh sách ca học</p>
            <h2>Lịch học hiện hành</h2>
          </div>
          <span className="count-badge">{slots.length} ca học</span>
        </header>
        {slots.length ? (
          <div
            className="data-table"
            role="table"
            aria-label="Thời khóa biểu lớp học phần"
          >
            <div className="data-table__head" role="row">
              <span>Thời gian</span>
              <span>Lớp học phần</span>
              <span>Phòng / Tòa nhà</span>
              <span>Thao tác</span>
            </div>
            {slots.map((slot) => {
              const sessionLink = slot.buildingId
                ? `/courses/${slot.classId}/create-session?buildingId=${slot.buildingId}`
                : `/courses/${slot.classId}/create-session`;
              return (
                <div className="data-table__row" role="row" key={slot.id}>
                  <span>
                    <b>
                      <FiCalendar aria-hidden="true" />{' '}
                      {slot.scheduledDate
                        ? `${slot.scheduledDate} (${DAY_LABELS[slot.dayOfWeek] ?? `T${slot.dayOfWeek}`})`
                        : DAY_LABELS[slot.dayOfWeek] ?? `Thứ ${slot.dayOfWeek}`}
                    </b>
                    <small>
                      {formatMinute(slot.startMinute)} –{' '}
                      {formatMinute(slot.endMinute)}
                    </small>
                  </span>
                  <span>
                    <Link to={`/courses/${slot.classId}`}>
                      <b>{slot.className}</b>
                    </Link>
                    <small>
                      {slot.classCode} · GV {slot.lecturerCode}
                    </small>
                  </span>
                  <span>
                    <FiMapPin aria-hidden="true" />{' '}
                    {slot.roomName
                      ? `${slot.roomName} (${slot.roomCode})`
                      : 'Chưa xếp phòng'}
                    {slot.buildingName && <small>{slot.buildingName}</small>}
                  </span>
                  <span>
                    <Link className="button button--primary" to={sessionLink}>
                      <FiPlus /> Tạo phiên
                    </Link>
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <AsyncState
            kind="empty"
            message="Chưa có ca học nào trong thời khóa biểu."
          />
        )}
      </section>
    </>
  );
}
