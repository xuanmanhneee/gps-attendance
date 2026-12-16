import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { FiArrowLeft, FiSave } from 'react-icons/fi';
import { Link, useParams } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import type { AttendanceSummary } from '../../types';

type GradeDraft = {
  attendanceScore: string;
  midtermScore: string;
  finalExamScore: string;
};

export function AttendanceSummaryPage() {
  const classId = Number(useParams().classId);
  const [summary, setSummary] = useState<AttendanceSummary | null>(null);
  const [drafts, setDrafts] = useState<Record<string, GradeDraft>>({});
  const [error, setError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  function syncDrafts(data: AttendanceSummary) {
    setDrafts(
      Object.fromEntries(
        data.students.map((student) => [
          student.code,
          {
            attendanceScore: String(student.attendanceScore),
            midtermScore:
              student.midtermScore === null ? '' : String(student.midtermScore),
            finalExamScore:
              student.finalExamScore === null
                ? ''
                : String(student.finalExamScore),
          },
        ]),
      ),
    );
  }

  function load() {
    setLoading(true);
    setError('');
    lmsApi
      .attendanceSummary(classId)
      .then((data) => {
        setSummary(data);
        syncDrafts(data);
      })
      .catch((reason) =>
        setError(
          reason instanceof Error ? reason.message : 'Không thể tải báo cáo',
        ),
      )
      .finally(() => setLoading(false));
  }

  useEffect(load, [classId]);

  const totals = useMemo(
    () =>
      summary?.students.reduce(
        (result, student) => ({
          present: result.present + student.presentCount,
          late: result.late + student.lateCount,
          absent: result.absent + student.absentCount,
          excused: result.excused + student.excusedCount,
        }),
        { present: 0, late: 0, absent: 0, excused: 0 },
      ),
    [summary],
  );

  function updateField(
    studentCode: string,
    field: keyof GradeDraft,
    value: string,
  ) {
    setSaveMessage('');
    setDrafts((current) => ({
      ...current,
      [studentCode]: {
        ...current[studentCode],
        [field]: value,
      },
    }));
  }

  async function handleSaveGrades(event: FormEvent) {
    event.preventDefault();
    if (!summary) return;
    setSaving(true);
    setError('');
    setSaveMessage('');
    try {
      const payload = summary.students.map((student) => {
        const draft = drafts[student.code];
        return {
          studentCode: student.code,
          attendanceScore:
            draft?.attendanceScore === '' ? null : Number(draft.attendanceScore),
          midtermScore:
            draft?.midtermScore === '' ? null : Number(draft.midtermScore),
          finalExamScore:
            draft?.finalExamScore === '' ? null : Number(draft.finalExamScore),
        };
      });
      const updated = await lmsApi.saveGrades(classId, payload);
      setSummary(updated);
      syncDrafts(updated);
      setSaveMessage('Đã lưu bảng điểm chuyên cần và điểm tổng kết.');
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Không thể lưu bảng điểm.',
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading)
    return (
      <AsyncState kind="loading" message="Đang tổng hợp dữ liệu điểm danh…" />
    );
  if (!summary || !totals)
    return (
      <AsyncState
        kind="error"
        message={error || 'Không có dữ liệu báo cáo'}
        onRetry={load}
      />
    );

  return (
    <>
      <Link className="back-link" to={`/courses/${classId}`}>
        <FiArrowLeft /> Chi tiết lớp học phần
      </Link>
      <header className="page-header">
        <div>
          <p className="eyebrow">{summary.class.code}</p>
          <h1>Điểm chuyên cần & Điểm tổng kết</h1>
          <span>
            {summary.class.name} · {summary.finalizedSessionCount} phiên đã chốt
            · Trọng số 10% CC / 30% GK / 60% CK
          </span>
        </div>
        <span className="status status--warning">Chuyên cần mẫu</span>
      </header>
      <section className="summary-strip">
        <div>
          <b>{totals.present}</b>
          <span>Có mặt</span>
        </div>
        <div>
          <b>{totals.late}</b>
          <span>Đi trễ</span>
        </div>
        <div>
          <b>{totals.absent}</b>
          <span>Vắng</span>
        </div>
        <div>
          <b>{totals.excused}</b>
          <span>Có phép</span>
        </div>
      </section>

      <form onSubmit={(event) => void handleSaveGrades(event)}>
        {error && (
          <div className="alert alert--error" role="alert" style={{ marginBottom: '1rem' }}>
            {error}
          </div>
        )}
        {saveMessage && (
          <div className="alert alert--success" role="status" style={{ marginBottom: '1rem' }}>
            {saveMessage}
          </div>
        )}
        <section className="table-panel">
          <header className="section-header">
            <div>
              <p className="eyebrow">Bảng điểm lớp học phần</p>
              <h2>Chuyên cần & Tổng kết học phần</h2>
            </div>
            <button className="button button--primary" disabled={saving}>
              <FiSave /> {saving ? 'Đang lưu…' : 'Lưu bảng điểm'}
            </button>
          </header>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '0.6rem' }}>Sinh viên</th>
                  <th style={{ textAlign: 'center', padding: '0.6rem' }}>Có mặt / Trễ / Vắng / Phép</th>
                  <th style={{ textAlign: 'center', padding: '0.6rem' }}>Tỷ lệ CC</th>
                  <th style={{ textAlign: 'center', padding: '0.6rem' }}>Điểm CC (10%)</th>
                  <th style={{ textAlign: 'center', padding: '0.6rem' }}>Giữa kỳ (30%)</th>
                  <th style={{ textAlign: 'center', padding: '0.6rem' }}>Cuối kỳ (60%)</th>
                  <th style={{ textAlign: 'center', padding: '0.6rem' }}>Tổng kết</th>
                </tr>
              </thead>
              <tbody>
                {summary.students.map((student) => {
                  const draft = drafts[student.code] ?? {
                    attendanceScore: String(student.attendanceScore),
                    midtermScore: '',
                    finalExamScore: '',
                  };
                  return (
                    <tr key={student.code} style={{ borderTop: '1px solid var(--border, #e5e7eb)' }}>
                      <td style={{ padding: '0.6rem' }}>
                        <b>{student.fullname}</b>
                        <div style={{ fontSize: '0.82rem', opacity: 0.75 }}>{student.code}</div>
                      </td>
                      <td style={{ textAlign: 'center', padding: '0.6rem' }}>
                        {student.presentCount} / {student.lateCount} / {student.absentCount} / {student.excusedCount}
                      </td>
                      <td style={{ textAlign: 'center', padding: '0.6rem' }}>
                        <b>{student.attendanceRate}%</b>
                      </td>
                      <td style={{ textAlign: 'center', padding: '0.4rem' }}>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step="0.1"
                          style={{ width: '4.5rem', textAlign: 'center' }}
                          value={draft.attendanceScore}
                          onChange={(event) =>
                            updateField(student.code, 'attendanceScore', event.target.value)
                          }
                        />
                      </td>
                      <td style={{ textAlign: 'center', padding: '0.4rem' }}>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step="0.1"
                          placeholder="—"
                          style={{ width: '4.5rem', textAlign: 'center' }}
                          value={draft.midtermScore}
                          onChange={(event) =>
                            updateField(student.code, 'midtermScore', event.target.value)
                          }
                        />
                      </td>
                      <td style={{ textAlign: 'center', padding: '0.4rem' }}>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step="0.1"
                          placeholder="—"
                          style={{ width: '4.5rem', textAlign: 'center' }}
                          value={draft.finalExamScore}
                          onChange={(event) =>
                            updateField(student.code, 'finalExamScore', event.target.value)
                          }
                        />
                      </td>
                      <td style={{ textAlign: 'center', padding: '0.6rem' }}>
                        {student.finalScore !== null ? (
                          <b>
                            {student.finalScore}{' '}
                            {student.letterGrade ? `(${student.letterGrade})` : ''}
                          </b>
                        ) : (
                          <span>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </form>
    </>
  );
}
