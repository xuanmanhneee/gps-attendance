import { type PermissionGrant } from '../../../../src/integration/attendance-grants.ts';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { FiBookOpen, FiLayers, FiMapPin, FiUsers } from 'react-icons/fi';
import { AttendancePermissions, GrantPicker } from './attendance-permissions';
import { Link, useSearchParams } from 'react-router-dom';
import './admin-page.css';
import { ApiError, request } from '../../api/http-client';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import { PageBreadcrumb } from '../../components/ui/page-breadcrumb';
import type {
  AcademicTerm,
  Building,
  Campus,
  Course,
  LmsUnit,
  LmsUnitType,
  LmsUser,
  Room,
  SubjectCourse,
} from '../../types';

const UNIT_TYPE_LABELS: Record<LmsUnitType, string> = {
  school: 'Trường',
  faculty: 'Khoa',
  major: 'Ngành',
  cohort_class: 'Lớp hành chính',
};

function DirectorySection({
  title,
  subtitle,
  children,
  save,
  table,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  save: (data: FormData) => Promise<void | string>;
  table?: ReactNode;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setSaving(true);
    setError('');
    setSaved('');
    try {
      const confirmation = await save(data);
      const label = data.get('code') || data.get('name') || 'dữ liệu';
      setSaved(confirmation || `Đã lưu ${label}.`);
      form.reset();
    } catch (reason) {
      if (
        reason instanceof ApiError &&
        reason.code === 'LMS_ADMIN_SYNC_FAILED'
      ) {
        setError(
          'Đồng bộ sang Attendance thất bại. LMS có thể đã lưu dữ liệu. Khi kết nối phục hồi, hãy nhấn “Lưu” với cùng thông tin.',
        );
      } else {
        setError(
          reason instanceof Error ? reason.message : 'Không thể lưu dữ liệu.',
        );
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="admin-section"
      method="post"
      onSubmit={submit}
      onChange={() => {
        setError('');
        setSaved('');
      }}
    >
      <fieldset className="form-panel" disabled={saving}>
        <header>
          <div>
            <h2>{title}</h2>
            {subtitle && <span>{subtitle}</span>}
          </div>
        </header>
        {children}
        {error && (
          <div role="alert" className="field--full alert alert--error">
            {error}
          </div>
        )}
        {saved && (
          <div role="status" className="field--full alert alert--success">
            {saved}
          </div>
        )}
        <div className="field--full">
          <button className="button button--primary" disabled={saving}>
            {saving ? 'Đang lưu…' : 'Lưu'}
          </button>
        </div>
        {table && <div className="field--full">{table}</div>}
      </fieldset>
    </form>
  );
}

function addByCode<T extends { code: string }>(items: T[], item: T) {
  return [item, ...items.filter((existing) => existing.code !== item.code)];
}

function upsertById<T extends { id: number }>(items: T[], item: T) {
  return [item, ...items.filter((existing) => existing.id !== item.id)];
}

const menus = [
  {
    title: 'Nhân sự',
    icon: FiUsers,
    items: [
      ['users', 'Danh sách'],
      ['register', 'Tạo tài khoản'],
      ['permissions', 'Quyền điểm danh'],
      ['units', 'Đơn vị'],
    ],
  },
  {
    title: 'Đào tạo',
    icon: FiBookOpen,
    items: [['terms', 'Học kỳ']],
  },
  {
    title: 'Cơ sở vật chất',
    icon: FiLayers,
    items: [
      ['campuses', 'Cơ sở'],
      ['buildings', 'Tòa nhà'],
      ['rooms', 'Phòng học'],
    ],
  },
];
export function AdminPage() {
  const [params, setParams] = useSearchParams();
  const group =
    menus.find((g) => g.items.some(([id]) => id === params.get('section'))) ??
    menus[0];
  const tab =
    group.items.find(([id]) => id === params.get('section'))?.[0] ??
    group.items[0][0];
  const [selected, setSelected] = useState<PermissionGrant[]>([]);
  useEffect(() => {
    if (tab !== 'register') setSelected([]);
  }, [tab]);
  const [grantCounts, setGrantCounts] = useState(new Map<string, number | null>());
  useEffect(() => {
    if (tab !== 'users') return;
    let live = true;
    setGrantCounts(new Map());
    lmsApi.attendancePermissions().then(
      (rows) => {
        if (live) setGrantCounts(new Map(rows.map((r) => [r.code, r.userId ? r.grants.length : null])));
      },
      () => { if (live) setGrantCounts(new Map()); },
    );
    return () => { live = false; };
  }, [tab]);
  const [userQuery, setUserQuery] = useState('');
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [buildingId, setBuildingId] = useState(0);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [subjects, setSubjects] = useState<SubjectCourse[]>([]);
  const [units, setUnits] = useState<LmsUnit[]>([]);
  const [users, setUsers] = useState<LmsUser[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [editingClassId, setEditingClassId] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const building = buildings.find((item) => item.id === buildingId);
  const editingClass = courses.find((item) => item.id === editingClassId);

  useEffect(() => {
    if (!loading) return;
    let active = true;
    Promise.all([
      lmsApi.units(),
      lmsApi.userProfiles(),
      tab === 'classes' || tab === 'assign' ? lmsApi.courses() : [],
      lmsApi.campuses(),
      lmsApi.adminBuildings(),
      lmsApi.adminRooms(),
      lmsApi.adminTerms(),
      tab === 'subjects' || tab === 'classes' ? lmsApi.adminSubjects() : [],
    ])
      .then(
        ([
          unitsData,
          usersData,
          coursesData,
          campusesData,
          buildingsData,
          roomsData,
          termsData,
          subjectsData,
        ]) => {
          if (!active) return;
          setUnits(unitsData);
          setUsers(usersData);
          setCourses(coursesData);
          setCampuses(campusesData);
          setBuildings(buildingsData);
          setRooms(roomsData);
          setTerms(termsData);
          setSubjects(subjectsData);
          setError('');
        },
      )
      .catch((reason) => {
        if (active) {
          setError(
            reason instanceof Error ? reason.message : 'Không thể tải dữ liệu.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loading, tab]);

  if (loading)
    return <AsyncState kind="loading" message="Đang tải dữ liệu quản trị…" />;
  if (error)
    return (
      <AsyncState
        kind="error"
        message={error}
        onRetry={() => setLoading(true)}
      />
    );

  async function patch(path: string, body: object) {
    try {
      await request('/api/admin/' + path, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setLoading(true);
    } catch (e) {
      window.alert(String(e));
    }
  }
  const unitOptions = units.map(({ code, name, unitType, level }) => (
    <option key={code} value={code}>
      {name} ({code})
      {unitType ? ` · ${UNIT_TYPE_LABELS[unitType] ?? unitType}` : ''}
      {level !== undefined ? ` (Cấp ${level})` : ''}
    </option>
  ));
  const lecturers = users.filter((user) => user.role === 'lecturer');
  const students = users.filter((user) => user.role === 'student');
  const filteredUsers = userQuery.trim()
    ? users.filter((u) => {
        const q = userQuery.trim().toLowerCase();
        return (
          u.code.toLowerCase().includes(q) ||
          u.fullname.toLowerCase().includes(q) ||
          u.unitCode.toLowerCase().includes(q)
        );
      })
    : users;
  const buildingById = new Map(buildings.map((item) => [item.id, item]));

  async function saveUnit(data: FormData) {
    const { unit } = await lmsApi.createUnit({
      code: String(data.get('code')),
      name: String(data.get('name')),
      parentCode: String(data.get('parentCode')) || null,
      unitType: (String(data.get('unitType')) || 'cohort_class') as LmsUnitType,
    });
    setUnits((current) => addByCode(current, unit));
  }

  async function saveUser(data: FormData) {
    const { user, sync, attendance } = await lmsApi.createUser({
      grants: selected,
      code: String(data.get('code')),
      fullname: String(data.get('fullname')),
      username: String(data.get('username')),
      password: String(data.get('password')),
      role: data.get('role') === 'lecturer' ? 'lecturer' : 'student',
      unitCode: String(data.get('unitCode')),
      email: String(data.get('email')) || null,
      phone: String(data.get('phone')) || null,
      cohort: String(data.get('cohort')) || null,
      studyMode: String(data.get('studyMode')) || null,
    });
    setUsers((current) => addByCode(current, user));
    if (!attendance)
      throw new Error(
        'Đã tạo tài khoản LMS ' + user.code + ' (' + sync +
          '). Chưa xác nhận được quyền. Vào mục Quyền điểm danh để kiểm tra và cấp lại.',
      );
    setSelected([]);
    return (
      'Đã tạo tài khoản ' +
      user.code +
      ' · Attendance #' +
      attendance.userId +
      ' · ' +
      attendance.grants.length +
      ' quyền điểm danh.'
    );
  }

  async function saveTerm(data: FormData) {
    const saved = await lmsApi.saveTerm({
      code: String(data.get('code')),
      name: String(data.get('name')),
      academicYear: String(data.get('academicYear')),
      semester: Number(data.get('semester')),
      startDate: String(data.get('startDate')),
      endDate: String(data.get('endDate')),
    });
    setTerms((current) => upsertById(current, saved));
  }

  async function saveSubject(data: FormData) {
    const credits = Number(data.get('credits'));
    const totalPeriods = Number(data.get('totalPeriods')) || credits * 15;
    const saved = await lmsApi.saveSubject({
      code: String(data.get('code')),
      name: String(data.get('name')),
      credits,
      totalPeriods,
      unitCode: String(data.get('unitCode')) || null,
      active: 1,
    });
    setSubjects((current) => upsertById(current, saved));
  }

  async function saveClass(data: FormData) {
    const studentCodes = data.getAll('studentCodes').map(String);
    if (!studentCodes.length)
      throw new Error('Hãy chọn ít nhất một sinh viên.');
    const courseCode = String(data.get('courseCode')) || null;
    const termId = Number(data.get('termId')) || null;
    const roomId = Number(data.get('roomId')) || null;
    const capacity = Number(data.get('capacity')) || 60;
    const { class: created } = await lmsApi.createClass({
      code: String(data.get('code')),
      name: String(data.get('name')),
      lecturerCode: String(data.get('lecturerCode')),
      courseCode,
      termId,
      roomId,
      capacity,
      studentCodes,
    });
    setCourses((current) => addByCode(current, created));
  }

  async function assignClass(data: FormData) {
    if (!editingClass) throw new Error('Hãy chọn lớp học phần cần phân công.');
    const { class: updated } = await lmsApi.updateClass(editingClass.id, {
      lecturerCode: String(data.get('lecturerCode')),
      roomId: Number(data.get('roomId')) || null,
      termId: Number(data.get('termId')) || null,
      capacity: Number(data.get('capacity')) || undefined,
    });
    setCourses((current) =>
      upsertById(current, { ...editingClass, ...updated }),
    );
    setEditingClassId(0);
  }

  async function saveCampus(data: FormData) {
    const saved = await lmsApi.saveCampus({
      code: String(data.get('code')),
      name: String(data.get('name')),
    });
    setCampuses((current) => upsertById(current, saved));
  }

  async function saveBuilding(data: FormData) {
    const campusIdValue = Number(data.get('campusId')) || null;
    const selectedCampus = campuses.find((c) => c.id === campusIdValue);
    const saved = await lmsApi.saveBuilding({
      id: building?.id,
      campusId: campusIdValue,
      campus: selectedCampus?.name ?? String(data.get('campus')),
      code: String(data.get('code')),
      name: String(data.get('name')),
      latitude: Number(data.get('latitude')),
      longitude: Number(data.get('longitude')),
      radius: Number(data.get('radius')),
      active: Number(data.get('active')),
    });
    setBuildings((current) => upsertById(current, saved));
    setBuildingId(0);
  }

  async function saveRoom(data: FormData) {
    const saved = await lmsApi.saveRoom({
      code: String(data.get('code')),
      name: String(data.get('name')),
      buildingId: Number(data.get('buildingId')),
      floor: String(data.get('floor')) || null,
      capacity: Number(data.get('capacity')) || null,
      active: 1,
    });
    setRooms((current) => upsertById(current, saved));
  }

  return (
    <>
      <PageBreadcrumb pageTitle="Quản trị đào tạo" />
      <section className="stats-grid" aria-label="Tổng quan danh mục đào tạo">
        <div className="stat-card stat-card--lead">
          <FiUsers />
          <div>
            <b>{users.length}</b>
            <span>
              {lecturers.length} giảng viên · {students.length} sinh viên
            </span>
          </div>
        </div>
        <div className="stat-card">
          <FiBookOpen />
          <div>
            <b>{units.length}</b>
            <span>Đơn vị · {terms.length} học kỳ</span>
          </div>
        </div>
        <div className="stat-card">
          <FiMapPin />
          <div>
            <b>
              {buildings.length} / {rooms.length}
            </b>
            <span>Tòa nhà GPS / Phòng học ({campuses.length} cơ sở)</span>
          </div>
        </div>
      </section>

      <nav aria-label="Quản trị đào tạo">
        <div className="admin-tabs">
          {menus.map(({ title, icon: Icon, items }) => (
            <button
              type="button"
              key={title}
              className={group.title === title ? 'active' : ''}
              aria-pressed={group.title === title}
              onClick={() => setParams({ section: items[0][0] })}
            >
              <Icon />
              {title}
            </button>
          ))}
        </div>
        <div className="mb-5 flex flex-wrap gap-2">
          {group.items.map(([id, label]) => (
            <Link
              key={id}
              to={'?section=' + id}
              aria-current={tab === id ? 'page' : undefined}
              className={
                tab === id
                  ? 'button button--primary'
                  : 'button button--secondary'
              }
            >
              {label}
            </Link>
          ))}
        </div>
      </nav>
      {tab === 'permissions' && <AttendancePermissions />}
      {tab === 'units' && (
        <DirectorySection
          title="Khoa, ngành, lớp hành chính"
          subtitle="Quản lý cơ cấu tổ chức và đơn vị trực thuộc."
          save={saveUnit}
          table={
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Mã đơn vị</th>
                    <th>Tên đơn vị</th>
                    <th>Phân loại LMS</th>
                    <th>Cấp bậc</th>
                    <th>Đơn vị cha</th>
                  </tr>
                </thead>
                <tbody>
                  {units.map((unit) => (
                    <tr key={unit.code}>
                      <td>
                        <b>{unit.code}</b>
                      </td>
                      <td>
                        {unit.name}
                        <details>
                          <summary>Sửa đơn vị</summary>
                          <label>
                            Tên <input defaultValue={unit.name} />
                          </label>
                          <label>
                            Trực thuộc{' '}
                            <select defaultValue={unit.parentCode ?? ''}>
                              <option value="">Gốc</option>
                              {unitOptions}
                            </select>
                          </label>
                          <button
                            type="button"
                            className="button button--secondary"
                            onClick={(e) => {
                              const panel = e.currentTarget.closest('details')!;
                              void patch('units', {
                                code: unit.code,
                                unitType: unit.unitType,
                                name: panel.querySelector('input')!.value,
                                parentCode:
                                  panel.querySelector('select')!.value || null,
                              });
                            }}
                          >
                            Cập nhật
                          </button>
                        </details>
                      </td>
                      <td>
                        <span className="status status--info">
                          {unit.unitType
                            ? (UNIT_TYPE_LABELS[unit.unitType] ?? unit.unitType)
                            : 'Đơn vị'}
                        </span>
                      </td>
                      <td>Cấp {unit.level ?? 0}</td>
                      <td>{unit.parentCode ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          }
        >
          <label className="field">
            Mã đơn vị
            <input name="code" required maxLength={100} />
          </label>
          <label className="field">
            Tên đơn vị
            <input name="name" required maxLength={150} />
          </label>
          <label className="field">
            Phân loại LMS
            <select name="unitType" defaultValue="faculty">
              <option value="school">Trường</option>
              <option value="faculty">Khoa</option>
              <option value="major">Ngành</option>
              <option value="cohort_class">Lớp hành chính</option>
            </select>
          </label>
          <label className="field">
            Đơn vị cha (để trống nếu là cấp 0)
            <select name="parentCode">
              <option value="">Không có (Cấp 0)</option>
              {unitOptions}
            </select>
          </label>
        </DirectorySection>
      )}
      {tab === 'users' && (
        <section className="form-panel">
          <header>
            <h2>Sinh viên và giảng viên</h2>
          </header>
          <div className="field--full">
            <div className="admin-toolbar" style={{ marginBottom: 10 }}>
              <span className="count-badge">
                {filteredUsers.length} / {users.length} người dùng
              </span>
              <input
                type="search"
                className="admin-search"
                placeholder="Tìm theo mã, họ tên hoặc đơn vị…"
                value={userQuery}
                onChange={(event) => setUserQuery(event.target.value)}
              />
            </div>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Mã số</th>
                    <th>Họ và tên</th>
                    <th>Vai trò</th>
                    <th>Quyền điểm danh</th>
                    <th>Đơn vị</th>
                    <th>Liên hệ / Khóa</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((user) => (
                    <tr key={user.code}>
                      <td>
                        <b>{user.code}</b>
                      </td>
                      <td>
                        {user.fullname}
                        {user.role !== 'admin' && (
                          <details>
                            <summary>
                              {user.active === false ? 'Đã khóa' : 'Hoạt động'}
                            </summary>
                            <button
                              type="button"
                              className="button button--secondary"
                              onClick={() => {
                                if (
                                  confirm(
                                    'Đổi trạng thái tài khoản ' +
                                      user.code +
                                      '?',
                                  )
                                )
                                  void patch(
                                    'users/' +
                                      encodeURIComponent(user.code) +
                                      '/account',
                                    { active: user.active === false },
                                  );
                              }}
                            >
                              {user.active === false ? 'Mở khóa' : 'Khóa'}
                            </button>
                            <label>
                              Mật khẩu mới{' '}
                              <input
                                type="password"
                                autoComplete="new-password"
                              />
                            </label>
                            <button
                              type="button"
                              className="button button--secondary"
                              onClick={(e) => {
                                const field = e.currentTarget
                                  .closest('details')!
                                  .querySelector('input')!;
                                if (
                                  confirm('Đặt lại mật khẩu ' + user.code + '?')
                                ) {
                                  void patch(
                                    'users/' +
                                      encodeURIComponent(user.code) +
                                      '/account',
                                    { password: field.value },
                                  );
                                  field.value = '';
                                }
                              }}
                            >
                              Đặt lại mật khẩu
                            </button>
                          </details>
                        )}
                      </td>
                      <td>
                        <span
                          className={`status ${
                            user.role === 'lecturer'
                              ? 'status--info'
                              : 'status--success'
                          }`}
                        >
                          {user.role === 'lecturer'
                            ? 'Giảng viên'
                            : 'Sinh viên'}
                        </span>
                      </td>
                      <td>{grantCounts.get(user.code) === null ? 'Chưa đồng bộ' : grantCounts.get(user.code) ?? '—'}</td>
                      <td>{user.unitCode}</td>
                      <td>
                        {user.email || '—'}
                        {(user.cohort || user.studyMode) && (
                          <small>
                            {[user.cohort, user.studyMode]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
      {tab === 'register' && (
        <DirectorySection
          title="Tạo tài khoản"
          subtitle="Vai trò LMS chỉ dùng trong cổng học vụ. Quyền điểm danh được chọn riêng."
          save={saveUser}
        >
          <label className="field">
            Mã SV / GV
            <input name="code" required maxLength={50} />
          </label>
          <label className="field">
            Họ tên
            <input name="fullname" required maxLength={150} />
          </label>
          <label className="field">
            Tên đăng nhập (3–100 ký tự)
            <input
              name="username"
              required
              pattern="[a-zA-Z0-9._\-]{3,100}"
              title="Dùng chữ cái không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang"
              autoComplete="off"
            />
          </label>
          <label className="field">
            Mật khẩu (8–128 ký tự)
            <input
              type="password"
              name="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
            />
          </label>
          <label className="field">
            Đơn vị (Khoa / Ngành / Lớp)
            <select name="unitCode" required>
              <option value="">Chọn đơn vị</option>
              {unitOptions}
            </select>
          </label>
          <label className="field">
            Vai trò LMS
            <select name="role">
              <option value="student">Sinh viên</option>
              <option value="lecturer">Giảng viên</option>
            </select>
          </label>
          <label className="field">
            Email
            <input name="email" type="email" maxLength={254} />
          </label>
          <label className="field">
            Số điện thoại
            <input name="phone" maxLength={30} />
          </label>
          <label className="field">
            Khóa học (VD: K48)
            <input name="cohort" maxLength={50} />
          </label>
          <label className="field">
            Hệ đào tạo
            <input name="studyMode" placeholder="Chính quy" maxLength={50} />
          </label>
          <details className="field--full">
            <summary className="cursor-pointer font-medium">
              Cấp quyền điểm danh · {selected.length} quyền đã chọn
            </summary>
            <p className="my-3 text-sm text-gray-500">
              Có thể cấp sau trong mục Quyền điểm danh.
            </p>
            <GrantPicker selected={selected} setSelected={setSelected} />
          </details>
        </DirectorySection>
      )}
      {tab === 'terms' && (
        <DirectorySection
          title="Học kỳ"
          save={saveTerm}
          table={
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Mã học kỳ</th>
                    <th>Tên học kỳ</th>
                    <th>Năm học</th>
                    <th>Thời gian</th>
                  </tr>
                </thead>
                <tbody>
                  {terms.map((term) => (
                    <tr key={term.id}>
                      <td>
                        <b>{term.code}</b>
                      </td>
                      <td>{term.name}</td>
                      <td>
                        {term.academicYear} · HK {term.semester}
                      </td>
                      <td>
                        {term.startDate} → {term.endDate}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          }
        >
          <label className="field">
            Mã học kỳ
            <input
              name="code"
              required
              placeholder="2026-2027-HK3"
              maxLength={50}
            />
          </label>
          <label className="field">
            Tên học kỳ
            <input
              name="name"
              required
              placeholder="Học kỳ hè 2026-2027"
              maxLength={150}
            />
          </label>
          <label className="field">
            Năm học
            <input
              name="academicYear"
              required
              defaultValue="2026-2027"
              maxLength={30}
            />
          </label>
          <label className="field">
            Học kỳ số
            <input
              name="semester"
              type="number"
              min={1}
              max={4}
              required
              defaultValue={1}
            />
          </label>
          <label className="field">
            Ngày bắt đầu
            <input name="startDate" type="date" required />
          </label>
          <label className="field">
            Ngày kết thúc
            <input name="endDate" type="date" required />
          </label>
        </DirectorySection>
      )}
      {tab === 'subjects' && (
        <DirectorySection
          title="Môn học, Tín chỉ & Số tiết"
          subtitle="Ngưỡng cấm thi được tính theo 20% tổng số tiết của môn học."
          save={saveSubject}
          table={
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Mã môn</th>
                    <th>Tên môn học</th>
                    <th>Tín chỉ</th>
                    <th>Tổng số tiết</th>
                    <th>Khoa / Ngành</th>
                  </tr>
                </thead>
                <tbody>
                  {subjects.map((subject) => (
                    <tr key={subject.id}>
                      <td>
                        <b>{subject.code}</b>
                      </td>
                      <td>{subject.name}</td>
                      <td>
                        <span className="count-badge">
                          {subject.credits} TC
                        </span>
                      </td>
                      <td>
                        <b>{subject.totalPeriods} tiết</b>
                        <small>
                          Tối đa nghỉ {Math.floor(subject.totalPeriods * 0.2)}{' '}
                          tiết (20%)
                        </small>
                      </td>
                      <td>{subject.unitCode ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          }
        >
          <label className="field">
            Mã môn học
            <input name="code" required maxLength={30} />
          </label>
          <label className="field">
            Tên môn học
            <input name="name" required maxLength={180} />
          </label>
          <label className="field">
            Số tín chỉ
            <input
              name="credits"
              type="number"
              min={1}
              max={20}
              required
              defaultValue={3}
            />
          </label>
          <label className="field">
            Tổng số tiết
            <input
              name="totalPeriods"
              type="number"
              min={1}
              max={300}
              required
              defaultValue={45}
            />
          </label>
          <label className="field field--full">
            Khoa / Ngành phụ trách
            <select name="unitCode">
              <option value="">Không chọn</option>
              {unitOptions}
            </select>
          </label>
        </DirectorySection>
      )}
      {tab === 'classes' && (
        <DirectorySection
          title="Lớp học phần & Danh sách đăng ký"
          subtitle="Chọn môn, giảng viên và sinh viên tham gia lớp."
          save={saveClass}
          table={
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Lớp học phần</th>
                    <th>Giảng viên</th>
                    <th>Phòng / Học kỳ</th>
                    <th>Sĩ số</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {courses.map((course) => (
                    <tr key={course.id}>
                      <td>
                        <Link to={`/courses/${course.id}`}>
                          <b>{course.name}</b>
                        </Link>
                        <small>{course.code}</small>
                      </td>
                      <td>{course.lecturerCode}</td>
                      <td>
                        {course.roomCode ? `Phòng ${course.roomCode}` : '—'}
                        {course.termName && <small>{course.termName}</small>}
                      </td>
                      <td>
                        <span className="count-badge">
                          {course.studentCount ?? 0}/{course.capacity ?? 60}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="button button--secondary"
                          onClick={() => {
                            setEditingClassId(course.id);
                            setParams({ section: 'assign' });
                          }}
                        >
                          Phân công
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          }
        >
          <label className="field">
            Mã lớp học phần
            <input name="code" required maxLength={100} />
          </label>
          <label className="field">
            Tên lớp học phần
            <input name="name" required maxLength={150} />
          </label>
          <label className="field">
            Môn học
            <select name="courseCode">
              <option value="">Chọn môn học</option>
              {subjects.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.code} · {item.name} ({item.credits} TC)
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Học kỳ
            <select name="termId" defaultValue={terms[0]?.id ?? ''}>
              <option value="">Chọn học kỳ</option>
              {terms.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Phòng học mặc định
            <select name="roomId">
              <option value="">Chưa xếp phòng</option>
              {rooms.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.code}) ·{' '}
                  {buildingById.get(item.buildingId)?.name ?? ''}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Sĩ số tối đa
            <input
              name="capacity"
              type="number"
              min={1}
              max={500}
              defaultValue={60}
            />
          </label>
          <label className="field field--full">
            Phân công giảng viên
            <select name="lecturerCode" required>
              <option value="">Chọn giảng viên</option>
              {lecturers.map(({ code, fullname }) => (
                <option key={code} value={code}>
                  {fullname} ({code})
                </option>
              ))}
            </select>
          </label>
          <div className="field--full" role="group" aria-label="Sinh viên">
            <h3>Danh sách đăng ký học phần (chọn ít nhất một sinh viên)</h3>
            {students.length ? (
              <div className="choice-grid">
                {students.map(({ code, fullname }) => (
                  <label key={code} className="choice-row">
                    <input type="checkbox" name="studentCodes" value={code} />
                    {fullname} ({code})
                  </label>
                ))}
              </div>
            ) : (
              <p>Chưa có sinh viên.</p>
            )}
          </div>
        </DirectorySection>
      )}
      {tab === 'assign' && (
        <DirectorySection
          title="Phân công giảng dạy & điều chỉnh lớp học phần"
          subtitle="Chọn lớp để điều chỉnh giảng viên và phòng học."
          save={assignClass}
        >
          <label className="field field--full">
            Chọn lớp học phần
            <select
              value={editingClassId}
              onChange={(event) =>
                setEditingClassId(Number(event.target.value))
              }
            >
              <option value={0}>Chọn lớp học phần…</option>
              {courses.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} · {item.name} (GV hiện tại: {item.lecturerCode})
                </option>
              ))}
            </select>
          </label>
          {editingClass && (
            <div className="location-fields" key={editingClass.id}>
              <label className="field">
                Giảng viên phụ trách
                <select
                  name="lecturerCode"
                  defaultValue={editingClass.lecturerCode}
                  required
                >
                  {lecturers.map(({ code, fullname }) => (
                    <option key={code} value={code}>
                      {fullname} ({code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Phòng học
                <select name="roomId" defaultValue={editingClass.roomId ?? ''}>
                  <option value="">Chưa xếp phòng</option>
                  {rooms.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Học kỳ
                <select name="termId" defaultValue={editingClass.termId ?? ''}>
                  <option value="">Không chọn</option>
                  {terms.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Sĩ số tối đa
                <input
                  name="capacity"
                  type="number"
                  min={1}
                  max={500}
                  defaultValue={editingClass.capacity ?? 60}
                />
              </label>
            </div>
          )}
        </DirectorySection>
      )}
      {tab === 'campuses' && (
        <DirectorySection
          title="Cơ sở đào tạo (Campus)"
          save={saveCampus}
          table={
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Mã cơ sở</th>
                    <th>Tên cơ sở</th>
                  </tr>
                </thead>
                <tbody>
                  {campuses.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <b>{item.code}</b>
                      </td>
                      <td>{item.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          }
        >
          <label className="field">
            Mã cơ sở
            <input name="code" required maxLength={50} placeholder="CS2" />
          </label>
          <label className="field">
            Tên cơ sở
            <input
              name="name"
              required
              maxLength={150}
              placeholder="Cơ sở 2 — Khu thực hành"
            />
          </label>
        </DirectorySection>
      )}
      {tab === 'buildings' && (
        <DirectorySection
          title="Tòa nhà & Tọa độ GPS"
          subtitle="Chỉ Tòa nhà lưu tọa độ GPS và bán kính mặc định để gửi sang Attendance."
          save={saveBuilding}
          table={
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Tòa nhà</th>
                    <th>Cơ sở</th>
                    <th>Tọa độ GPS</th>
                    <th>Bán kính</th>
                    <th>Trạng thái</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {buildings.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <b>{item.name}</b>
                        <small>{item.code}</small>
                      </td>
                      <td>{item.campus}</td>
                      <td>
                        {item.latitude}, {item.longitude}
                      </td>
                      <td>{item.radius} m</td>
                      <td>
                        <span
                          className={`status ${
                            item.active ? 'status--success' : 'status--danger'
                          }`}
                        >
                          {item.active ? 'Hoạt động' : 'Ngừng'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="button button--secondary"
                          onClick={() => setBuildingId(item.id)}
                        >
                          Sửa
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          }
        >
          <label className="field field--full">
            Tòa nhà đang chỉnh sửa
            <select
              value={buildingId}
              onChange={(event) => setBuildingId(Number(event.target.value))}
            >
              <option value={0}>Đăng ký tòa nhà mới</option>
              {buildings.map((item) => (
                <option key={item.id} value={item.id}>
                  Sửa · {item.campus} · {item.name} ({item.code})
                </option>
              ))}
            </select>
          </label>
          <div className="location-fields" key={buildingId}>
            <label className="field">
              Cơ sở
              <select
                name="campusId"
                defaultValue={building?.campusId ?? campuses[0]?.id ?? ''}
              >
                <option value="">Nhập tay tên cơ sở bên dưới</option>
                {campuses.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({item.code})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Tên cơ sở (nếu không chọn)
              <input
                name="campus"
                maxLength={150}
                defaultValue={building?.campus ?? campuses[0]?.name ?? ''}
              />
            </label>
            <label className="field">
              Mã tòa nhà
              <input
                name="code"
                required
                maxLength={100}
                defaultValue={building?.code}
              />
            </label>
            <label className="field">
              Tên tòa nhà
              <input
                name="name"
                required
                maxLength={150}
                defaultValue={building?.name}
              />
            </label>
            <label className="field">
              Vĩ độ
              <input
                name="latitude"
                type="number"
                min={-90}
                max={90}
                step="any"
                required
                defaultValue={building?.latitude}
              />
            </label>
            <label className="field">
              Kinh độ
              <input
                name="longitude"
                type="number"
                min={-180}
                max={180}
                step="any"
                required
                defaultValue={building?.longitude}
              />
            </label>
            <label className="field">
              Bán kính mặc định (m)
              <input
                name="radius"
                type="number"
                min={1}
                max={1000}
                required
                defaultValue={building?.radius ?? 100}
              />
            </label>
            <label className="field">
              Trạng thái
              <select name="active" defaultValue={building?.active ?? 1}>
                <option value={1}>Hoạt động</option>
                <option value={0}>Ngừng hoạt động</option>
              </select>
            </label>
          </div>
          <small className="field--full">
            Mỗi tòa nhà dùng chung một vùng GPS. Phòng học bên dưới không lưu
            GPS mà tự kế thừa từ tòa nhà.
          </small>
        </DirectorySection>
      )}
      {tab === 'rooms' && (
        <DirectorySection
          title="Phòng học (Room)"
          subtitle="Phòng học thuộc một tòa nhà và không lưu GPS riêng."
          save={saveRoom}
          table={
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Mã phòng</th>
                    <th>Tên phòng</th>
                    <th>Thuộc tòa nhà</th>
                    <th>Tầng</th>
                    <th>Sức chứa</th>
                  </tr>
                </thead>
                <tbody>
                  {rooms.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <b>{item.code}</b>
                      </td>
                      <td>{item.name}</td>
                      <td>
                        {buildingById.get(item.buildingId)?.name ??
                          `Tòa #${item.buildingId}`}
                      </td>
                      <td>{item.floor ?? '—'}</td>
                      <td>{item.capacity ? `${item.capacity} chỗ` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          }
        >
          <label className="field">
            Mã phòng
            <input name="code" required maxLength={50} placeholder="A301" />
          </label>
          <label className="field">
            Tên phòng
            <input
              name="name"
              required
              maxLength={150}
              placeholder="Phòng A301"
            />
          </label>
          <label className="field">
            Thuộc tòa nhà
            <select name="buildingId" required>
              <option value="">Chọn tòa nhà</option>
              {buildings.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.campus} · {item.name} ({item.code})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Tầng
            <input name="floor" maxLength={50} placeholder="Tầng 3" />
          </label>
          <label className="field">
            Sức chứa
            <input name="capacity" type="number" min={1} max={1000} />
          </label>
        </DirectorySection>
      )}
    </>
  );
}
