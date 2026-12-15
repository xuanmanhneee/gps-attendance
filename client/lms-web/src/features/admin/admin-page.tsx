import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import './admin-page.css';
import { ApiError } from '../../api/http-client';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import type { Course, LmsUnit, LmsUser } from '../../types';

function DirectorySection({ title, children, save, rows }: {
  title: string;
  children: ReactNode;
  save: (data: FormData) => Promise<void>;
  rows: ReactNode[];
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
      await save(data);
      setSaved(`Đã lưu và đồng bộ ${data.get('code')}.`);
      form.reset();
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === 'LMS_ADMIN_SYNC_FAILED') {
        setError('Đồng bộ sang Attendance thất bại. LMS có thể đã lưu dữ liệu. Khi kết nối phục hồi, hãy nhấn “Lưu” với cùng thông tin.');
      } else {
        setError(reason instanceof Error ? reason.message : 'Không thể lưu dữ liệu.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="admin-section" method="post" onSubmit={submit} onChange={() => { setError(''); setSaved(''); }}>
      <fieldset className="form-panel" disabled={saving}>
        <header><h2>{title}</h2></header>
        {children}
        {error && <div role="alert" className="field--full alert alert--error">{error}</div>}
        {saved && <div role="status" className="field--full alert alert--success">{saved}</div>}
        <div className="field--full">
          <button className="button button--primary" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu'}</button>
        </div>
        {rows.length ? (
          <details className="field--full" open>
            <summary>Danh sách ({rows.length})</summary>
            <ul>{rows}</ul>
          </details>
        ) : <p role="status">Danh sách trống.</p>}
      </fieldset>
    </form>
  );
}

function addByCode<T extends { code: string }>(items: T[], item: T) {
  return [item, ...items.filter((existing) => existing.code !== item.code)];
}

export function AdminPage() {
  const [units, setUnits] = useState<LmsUnit[]>([]);
  const [users, setUsers] = useState<LmsUser[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!loading) return;
    let active = true;
    Promise.all([lmsApi.units(), lmsApi.users(), lmsApi.courses()])
      .then(([units, users, courses]) => {
        if (!active) return;
        setUnits(units);
        setUsers(users);
        setCourses(courses);
        setError('');
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Không thể tải dữ liệu.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loading]);

  if (loading) return <AsyncState kind="loading" message="Đang tải dữ liệu quản trị…" />;
  if (error) return <AsyncState kind="error" message={error} onRetry={() => setLoading(true)} />;

  const unitOptions = units.map(({ code, name }) => <option key={code} value={code}>{name} ({code})</option>);
  const lecturers = users.filter((user) => user.role === 'lecturer');
  const students = users.filter((user) => user.role === 'student');

  async function saveUnit(data: FormData) {
    const { unit } = await lmsApi.createUnit({
      code: String(data.get('code')),
      name: String(data.get('name')),
      parentCode: String(data.get('parentCode')) || null,
    });
    setUnits((current) => addByCode(current, unit));
  }

  async function saveUser(data: FormData) {
    const { user } = await lmsApi.createUser({
      code: String(data.get('code')),
      fullname: String(data.get('fullname')),
      username: String(data.get('username')),
      password: String(data.get('password')),
      role: data.get('role') === 'lecturer' ? 'lecturer' : 'student',
      unitCode: String(data.get('unitCode')),
    });
    setUsers((current) => addByCode(current, user));
  }

  async function saveClass(data: FormData) {
    const studentCodes = data.getAll('studentCodes').map(String);
    if (!studentCodes.length) throw new Error('Hãy chọn ít nhất một sinh viên.');
    const { class: course } = await lmsApi.createClass({
      code: String(data.get('code')),
      name: String(data.get('name')),
      lecturerCode: String(data.get('lecturerCode')),
      studentCodes,
    });
    setCourses((current) => addByCode(current, course));
  }

  return (
    <>
      <header className="page-header"><h1>Quản trị</h1></header>
      <DirectorySection title="Đơn vị" save={saveUnit} rows={units.map((unit) =>
        <li key={unit.code}>{unit.name} ({unit.code}){unit.parentCode && ` · Thuộc ${unit.parentCode}`}</li>
      )}>
        <label className="field">Mã đơn vị<input name="code" required maxLength={100} /></label>
        <label className="field">Tên đơn vị<input name="name" required maxLength={150} /></label>
        <label className="field">Đơn vị cha<select name="parentCode"><option value="">Không có</option>{unitOptions}</select></label>
      </DirectorySection>

      <DirectorySection title="Người dùng" save={saveUser} rows={users.map((user) =>
        <li key={user.code}>{user.fullname} ({user.code}) · {user.role === 'lecturer' ? 'Giảng viên' : 'Sinh viên'} · {user.unitCode}</li>
      )}>
        <label className="field">Mã người dùng<input name="code" required maxLength={50} /></label>
        <label className="field">Họ tên<input name="fullname" required maxLength={150} /></label>
        <label className="field">Tên đăng nhập (3–100 ký tự)
          <input name="username" required pattern="[a-zA-Z0-9._\-]{3,100}" title="Dùng chữ cái không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang" autoComplete="off" />
        </label>
        <label className="field">Mật khẩu (8–128 ký tự)
          <input type="password" name="password" required minLength={8} maxLength={128} autoComplete="new-password" />
        </label>
        <label className="field">Đơn vị<select name="unitCode" required><option value="">Chọn đơn vị</option>{unitOptions}</select></label>
        <label className="field">Vai trò<select name="role"><option value="lecturer">Giảng viên</option><option value="student">Sinh viên</option></select></label>
      </DirectorySection>

      <DirectorySection title="Lớp học" save={saveClass} rows={courses.map((course) =>
        <li key={course.id}><Link to={`/courses/${course.id}`}>{course.name} ({course.code})</Link> · {course.lecturerCode}</li>
      )}>
        <label className="field">Mã lớp<input name="code" required maxLength={100} /></label>
        <label className="field">Tên lớp<input name="name" required maxLength={150} /></label>
        <label className="field field--full">Giảng viên
          <select name="lecturerCode" required>
            <option value="">Chọn giảng viên</option>
            {lecturers.map(({ code, fullname }) => <option key={code} value={code}>{fullname} ({code})</option>)}
          </select>
        </label>
        <div className="field--full" role="group" aria-label="Sinh viên">
          <h3>Sinh viên (chọn ít nhất một)</h3>
          {students.length ? <div className="choice-grid">
            {students.map(({ code, fullname }) => (
              <label key={code} className="choice-row">
                <input type="checkbox" name="studentCodes" value={code} />
                {fullname} ({code})
              </label>
            ))}
          </div> : <p>Chưa có sinh viên.</p>}
        </div>
      </DirectorySection>
    </>
  );
}
