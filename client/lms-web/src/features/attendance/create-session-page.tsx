import { useEffect, useState, type FormEvent } from 'react';
import { FiArrowLeft, FiClock, FiMapPin } from 'react-icons/fi';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import { PageBreadcrumb } from '../../components/ui/page-breadcrumb';
import type { Building, CourseDetail } from '../../types';

function toLocalInput(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function CreateSessionPage() {
  const classId = Number(useParams().classId);
  const [searchParams] = useSearchParams();
  const preferredBuildingId = Number(searchParams.get('buildingId') ?? 0);
  const navigate = useNavigate();
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [buildingId, setBuildingId] = useState(0);
  const [title, setTitle] = useState('');
  const [radius, setRadius] = useState(100);
  const [periods, setPeriods] = useState(3);
  const [openAt, setOpenAt] = useState(() =>
    toLocalInput(new Date(Date.now() + 60_000)),
  );
  const [closeAt, setCloseAt] = useState(() =>
    toLocalInput(new Date(Date.now() + 46 * 60_000)),
  );
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  function load() {
    setLoading(true);
    setError('');
    Promise.all([lmsApi.course(classId), lmsApi.buildings()])
      .then(([course, nextBuildings]) => {
        setDetail(course);
        setTitle(`${course.course.code} — buổi học`);
        setPeriods(course.course.sessionPeriods ?? 3);
        setBuildings(nextBuildings);
        const defaultBuilding =
          nextBuildings.find((item) => item.id === preferredBuildingId) ??
          nextBuildings.find((item) => item.id === course.course.buildingId) ??
          nextBuildings[0];
        setBuildingId(defaultBuilding?.id ?? 0);
        setRadius(defaultBuilding?.radius ?? 100);
      })
      .catch((reason) =>
        setError(
          reason instanceof Error ? reason.message : 'Không thể chuẩn bị phiên',
        ),
      )
      .finally(() => setLoading(false));
  }
  useEffect(load, [classId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const result = await lmsApi.createSession(classId, {
        title,
        buildingId,
        radius,
        periods,
        openAt: new Date(openAt).toISOString(),
        closeAt: new Date(closeAt).toISOString(),
      });
      navigate(`/attendance/${encodeURIComponent(result.session.externalId)}`);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Không thể tạo phiên điểm danh',
      );
    } finally {
      setSubmitting(false);
    }
  }

  function selectBuilding(id: number) {
    setBuildingId(id);
    setRadius(buildings.find((item) => item.id === id)?.radius ?? 100);
  }

  if (loading)
    return (
      <AsyncState kind="loading" message="Đang chuẩn bị form tạo phiên…" />
    );
  if (!detail)
    return (
      <AsyncState
        kind="error"
        message={error || 'Không tìm thấy lớp học'}
        onRetry={load}
      />
    );

  const building = buildings.find((item) => item.id === buildingId);

  return (
    <div className="space-y-6">
      <PageBreadcrumb
        pageTitle="Tạo phiên điểm danh"
        crumbs={[
          { label: 'Tổng quan', to: '/' },
          { label: 'Lớp học phần', to: '/courses' },
          { label: detail.course.code, to: `/courses/${classId}` },
          { label: 'Tạo phiên' },
        ]}
      />

      <Link className="back-link" to={`/courses/${classId}`}>
        <FiArrowLeft className="h-4 w-4" /> Quay lại chi tiết lớp
      </Link>

      <form
        className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start"
        onSubmit={(event) => void submit(event)}
      >
        <section className="form-panel lg:col-span-8">
          <header>
            <FiClock />
            <div>
              <h2>Thông tin phiên điểm danh</h2>
              <span>
                {detail.course.name} · {detail.students.length} sinh viên
              </span>
            </div>
          </header>

          <label className="field field--full">
            Tên phiên
            <input
              required
              maxLength={255}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="field">
            Mở lúc
            <input
              required
              type="datetime-local"
              value={openAt}
              onChange={(event) => setOpenAt(event.target.value)}
            />
          </label>
          <label className="field">
            Đóng lúc
            <input
              required
              type="datetime-local"
              min={openAt}
              value={closeAt}
              onChange={(event) => setCloseAt(event.target.value)}
            />
          </label>
          <label className="field">
            Tòa nhà
            <select
              required
              value={buildingId}
              onChange={(event) => selectBuilding(Number(event.target.value))}
            >
              {buildings.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.campus} · {item.code} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Bán kính (m)
            <input
              required
              type="number"
              min={1}
              max={1000}
              value={radius}
              onChange={(event) => setRadius(Number(event.target.value))}
            />
          </label>
          <label className="field field--full">
            Số tiết của buổi học
            <input
              required
              type="number"
              min={1}
              max={10}
              value={periods}
              onChange={(event) => setPeriods(Number(event.target.value))}
            />
          </label>

          {error && (
            <div className="alert alert--error field--full" role="alert">
              {error}
            </div>
          )}

          <div className="form-actions field--full pt-2">
            <Link
              className="button button--secondary"
              to={`/courses/${classId}`}
            >
              Hủy
            </Link>
            <button
              type="submit"
              className="button button--primary"
              disabled={submitting || !building}
            >
              {submitting ? 'Đang tạo phiên…' : 'Xác nhận tạo phiên'}
            </button>
          </div>
        </section>

        <aside className="location-panel overflow-hidden lg:col-span-4">
          <div className="flex items-center gap-3 bg-gradient-to-br from-brand-600 to-brand-800 px-5 py-6 text-white">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15">
              <FiMapPin className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-brand-200">
                GPS Anchor
              </p>
              <h3 className="text-base font-semibold">
                {building ? building.name : 'Chưa chọn tòa nhà'}
              </h3>
            </div>
          </div>

          <div className="p-5">
            {building ? (
              <div className="space-y-4">
                <dl className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-gray-500 dark:text-gray-400">Cơ sở</dt>
                    <dd className="font-medium text-gray-800 dark:text-white/90">
                      {building.campus}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-gray-500 dark:text-gray-400">Mã tòa</dt>
                    <dd className="font-medium text-gray-800 dark:text-white/90">
                      {building.code}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-gray-500 dark:text-gray-400">Tọa độ</dt>
                    <dd className="font-mono text-xs font-medium text-gray-800 dark:text-white/90">
                      {building.latitude}, {building.longitude}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-gray-500 dark:text-gray-400">Bán kính</dt>
                    <dd className="font-semibold text-brand-600 dark:text-brand-400">
                      {radius} m
                    </dd>
                  </div>
                </dl>
                <p className="rounded-xl bg-gray-50 p-3 text-xs text-gray-500 dark:bg-white/[0.03] dark:text-gray-400">
                  Tọa độ tòa nhà được chụp vào phiên tại thời điểm tạo để đảm bảo nhất quán khi đối soát điểm danh.
                </p>
              </div>
            ) : (
              <AsyncState kind="empty" message="Chưa có tòa nhà để chọn." />
            )}
          </div>
        </aside>
      </form>
    </div>
  );
}
