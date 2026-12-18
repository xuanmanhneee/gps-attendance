import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  FiChevronDown,
  FiChevronRight,
  FiClock,
  FiMapPin,
  FiSearch,
  FiUsers,
} from 'react-icons/fi';
import { useNavigate } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import { ComponentCard } from '../../components/ui/component-card';
import { Badge } from '../../components/ui/badge';
import type { AttendanceOptions, Building } from '../../types';
import { buildUnitTree, type LmsUnitTreeNode } from './unit-tree';

function toLocalInput(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

type Props = {
  buildings: Building[];
  options: AttendanceOptions;
};

type UnitTreeChoiceProps = {
  node: LmsUnitTreeNode;
  depth: number;
  expandedCodes: Set<string>;
  selectedCodes: string[];
  onToggleExpanded: (code: string) => void;
  onToggleSelected: (code: string) => void;
};

function UnitTreeChoice({
  node,
  depth,
  expandedCodes,
  selectedCodes,
  onToggleExpanded,
  onToggleSelected,
}: UnitTreeChoiceProps) {
  const hasChildren = node.children.length > 0;
  const isExpanded = expandedCodes.has(node.code);
  const Chevron = isExpanded ? FiChevronDown : FiChevronRight;

  return (
    <li>
      <div
        className="flex min-h-[48px] items-center gap-2 border-b border-gray-100 py-2 pr-3 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/[0.03] transition-colors"
        style={{ paddingLeft: depth * 22 + 12 }}
      >
        {hasChildren ? (
          <button
            type="button"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-200/70 dark:text-gray-400 dark:hover:bg-gray-800"
            aria-label={`${isExpanded ? 'Thu gọn' : 'Mở rộng'} ${node.name}`}
            aria-expanded={isExpanded}
            onClick={() => onToggleExpanded(node.code)}
          >
            <Chevron className="h-4 w-4" />
          </button>
        ) : (
          <span className="h-6 w-6 shrink-0" aria-hidden="true" />
        )}
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500 accent-brand-500"
            checked={selectedCodes.includes(node.code)}
            onChange={() => onToggleSelected(node.code)}
          />
          <span className="min-w-0 flex-1">
            <b className="block truncate text-sm font-medium text-gray-800 dark:text-white/90">
              {node.name}
            </b>
            <small className="block truncate text-xs text-gray-500 dark:text-gray-400">
              {node.code}
              {hasChildren ? ` · ${node.children.length} Unit con` : ''}
            </small>
          </span>
        </label>
      </div>
      {hasChildren && isExpanded && (
        <ul>
          {node.children.map((child) => (
            <UnitTreeChoice
              key={child.code}
              node={child}
              depth={depth + 1}
              expandedCodes={expandedCodes}
              selectedCodes={selectedCodes}
              onToggleExpanded={onToggleExpanded}
              onToggleSelected={onToggleSelected}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function GeneralSessionPage() {
  const [data, setData] = useState<Props | null>(null);
  const [error, setError] = useState('');
  function load() {
    setError('');
    Promise.all([lmsApi.buildings(), lmsApi.attendanceOptions()])
      .then(([buildings, options]) => setData({ buildings, options }))
      .catch((e) =>
        setError(
          e instanceof Error ? e.message : 'Không thể tải danh sách điểm danh',
        ),
      );
  }
  useEffect(load, []);
  if (error) return <AsyncState kind="error" message={error} onRetry={load} />;
  if (!data)
    return (
      <AsyncState kind="loading" message="Đang tải danh sách điểm danh…" />
    );
  return (
    <ComponentCard
      title="Tạo phiên điểm danh chung"
      desc="Phiên này không tính vào điểm chuyên cần của lớp học phần."
    >
      <GeneralSessionForm {...data} />
    </ComponentCard>
  );
}

function GeneralSessionForm({ buildings, options }: Props) {
  const navigate = useNavigate();
  const [title, setTitle] = useState('Phiên điểm danh chung');
  const [buildingId, setBuildingId] = useState(buildings[0]?.id ?? 0);
  const [radius, setRadius] = useState(buildings[0]?.radius ?? 100);
  const [openAt, setOpenAt] = useState(() =>
    toLocalInput(new Date(Date.now() + 60_000)),
  );
  const [closeAt, setCloseAt] = useState(() =>
    toLocalInput(new Date(Date.now() + 46 * 60_000)),
  );
  const [unitCodes, setUnitCodes] = useState<string[]>([]);
  const [studentCodes, setStudentCodes] = useState<string[]>([]);
  const [expandedUnitCodes, setExpandedUnitCodes] = useState<Set<string>>(
    () =>
      new Set(
        options.units
          .filter((unit) => unit.parentCode === null)
          .map((unit) => unit.code),
      ),
  );
  const [participantTab, setParticipantTab] = useState<'units' | 'students'>(
    'units',
  );
  const [search, setSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const unitTree = useMemo(() => buildUnitTree(options.units), [options.units]);

  const selectedStudents = useMemo(() => {
    const units = new Map(options.units.map((unit) => [unit.code, unit]));
    const selectedUnits = new Set(unitCodes);
    const belongsToSelectedUnit = (unitCode: string) => {
      let current: string | null = unitCode;
      while (current) {
        if (selectedUnits.has(current)) return true;
        current = units.get(current)?.parentCode ?? null;
      }
      return false;
    };
    return options.students.filter(
      (student) =>
        studentCodes.includes(student.code) ||
        belongsToSelectedUnit(student.unitCode),
    );
  }, [options, studentCodes, unitCodes]);

  const visibleStudents = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi');
    return query
      ? options.students.filter((student) =>
          `${student.code} ${student.fullname}`
            .toLocaleLowerCase('vi')
            .includes(query),
        )
      : options.students;
  }, [options.students, search]);

  function toggle(
    value: string,
    values: string[],
    setValues: (next: string[]) => void,
  ) {
    setValues(
      values.includes(value)
        ? values.filter((item) => item !== value)
        : [...values, value],
    );
  }

  function selectBuilding(id: number) {
    setBuildingId(id);
    setRadius(buildings.find((item) => item.id === id)?.radius ?? 100);
  }

  function toggleExpandedUnit(code: string) {
    setExpandedUnitCodes((current) => {
      const next = new Set(current);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (selectedStudents.length === 0) {
      setError('Hãy chọn ít nhất một Unit hoặc sinh viên.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const result = await lmsApi.createGeneralSession({
        title,
        buildingId,
        radius,
        openAt: new Date(openAt).toISOString(),
        closeAt: new Date(closeAt).toISOString(),
        unitCodes,
        studentCodes,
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

  const building = buildings.find((item) => item.id === buildingId);

  return (
    <form
      className="grid grid-cols-1 gap-6 lg:grid-cols-12"
      onSubmit={(event) => void submit(event)}
    >
      {/* Left: Session Info */}
      <section className="form-panel lg:col-span-5 content-start">
        <header>
          <FiClock />
          <div>
            <h2>Thông tin phiên</h2>
            <span>Tạo phiên độc lập, không cần chọn lớp học phần.</span>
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
        <div className="field--full flex items-center gap-2.5 rounded-xl border border-brand-200 bg-brand-50/70 px-4 py-3 text-sm font-medium text-brand-700 dark:border-brand-500/20 dark:bg-brand-500/10 dark:text-brand-300">
          <FiMapPin className="h-4 w-4 shrink-0" />
          <span>
            {building
              ? `${building.name} · Bán kính ${radius} m`
              : 'Chưa có tòa nhà để chọn'}
          </span>
        </div>
      </section>

      {/* Right: Participant Selection */}
      <section className="flex flex-col gap-5 rounded-2xl border border-gray-200 bg-white p-5 sm:p-6 dark:border-gray-800 dark:bg-white/[0.03] lg:col-span-7">
        <header className="flex items-center justify-between gap-3 border-b border-gray-100 pb-4 dark:border-gray-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400">
              <FiUsers className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">
                Người tham gia
              </h2>
              <span className="block truncate text-xs text-gray-500 dark:text-gray-400">
                Chọn theo Unit hoặc sinh viên, chuyển tab không mất lựa chọn.
              </span>
            </div>
          </div>
          <Badge color="primary">{selectedStudents.length} SV</Badge>
        </header>

        {/* Segmented Tabs */}
        <div
          className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-gray-800"
          role="tablist"
          aria-label="Cách chọn người tham gia"
        >
          <button
            type="button"
            role="tab"
            id="participant-tab-units"
            aria-selected={participantTab === 'units'}
            aria-controls="participant-panel-units"
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-all ${
              participantTab === 'units'
                ? 'bg-white text-gray-900 shadow-theme-xs dark:bg-gray-900 dark:text-white'
                : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white'
            }`}
            onClick={() => setParticipantTab('units')}
          >
            Theo Unit
            <Badge color={participantTab === 'units' ? 'primary' : 'light'}>
              {unitCodes.length}
            </Badge>
          </button>
          <button
            type="button"
            role="tab"
            id="participant-tab-students"
            aria-selected={participantTab === 'students'}
            aria-controls="participant-panel-students"
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-all ${
              participantTab === 'students'
                ? 'bg-white text-gray-900 shadow-theme-xs dark:bg-gray-900 dark:text-white'
                : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white'
            }`}
            onClick={() => setParticipantTab('students')}
          >
            Theo mã sinh viên
            <Badge color={participantTab === 'students' ? 'primary' : 'light'}>
              {studentCodes.length}
            </Badge>
          </button>
        </div>

        {participantTab === 'units' ? (
          <fieldset
            role="tabpanel"
            id="participant-panel-units"
            aria-labelledby="participant-tab-units"
            className="min-w-0"
          >
            <legend className="mb-2.5 text-xs font-semibold text-gray-700 dark:text-gray-300">
              Danh sách Unit
              <small className="mt-0.5 block font-normal text-gray-500 dark:text-gray-400">
                Chọn Unit cha sẽ gồm toàn bộ Unit con bên dưới.
              </small>
            </legend>
            <ul className="h-[290px] overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-800">
              {unitTree.map((unit) => (
                <UnitTreeChoice
                  key={unit.code}
                  node={unit}
                  depth={0}
                  expandedCodes={expandedUnitCodes}
                  selectedCodes={unitCodes}
                  onToggleExpanded={toggleExpandedUnit}
                  onToggleSelected={(code) =>
                    toggle(code, unitCodes, setUnitCodes)
                  }
                />
              ))}
            </ul>
          </fieldset>
        ) : (
          <fieldset
            role="tabpanel"
            id="participant-panel-students"
            aria-labelledby="participant-tab-students"
            className="min-w-0 space-y-3"
          >
            <legend className="text-xs font-semibold text-gray-700 dark:text-gray-300">
              Danh sách sinh viên
            </legend>
            <div className="relative">
              <FiSearch className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                aria-label="Tìm mã số sinh viên"
                placeholder="Tìm mã số hoặc tên sinh viên…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-10 w-full rounded-lg border border-gray-300 bg-transparent py-2 pr-4 pl-10 text-sm text-gray-800 placeholder:text-gray-400 focus:border-brand-300 focus:outline-none focus:ring-3 focus:ring-brand-500/15 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
              />
            </div>
            <div className="h-[245px] overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-800">
              {visibleStudents.map((student) => (
                <label
                  key={student.code}
                  className="flex min-h-[50px] cursor-pointer items-center gap-3 border-b border-gray-100 px-3.5 py-2 last:border-b-0 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/[0.03]"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300 text-brand-500 accent-brand-500"
                    checked={studentCodes.includes(student.code)}
                    onChange={() =>
                      toggle(student.code, studentCodes, setStudentCodes)
                    }
                  />
                  <span className="min-w-0">
                    <b className="block text-sm font-medium text-gray-800 dark:text-white/90">
                      {student.code}
                    </b>
                    <small className="block truncate text-xs text-gray-500 dark:text-gray-400">
                      {student.fullname} · {student.unitCode}
                    </small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {error && (
          <div className="alert alert--error" role="alert">
            {error}
          </div>
        )}

        <div className="form-actions mt-auto pt-2">
          <button
            type="button"
            className="button button--secondary"
            onClick={() => {
              setUnitCodes([]);
              setStudentCodes([]);
            }}
          >
            Xóa lựa chọn
          </button>
          <button
            type="submit"
            className="button button--primary"
            disabled={submitting || !building || selectedStudents.length === 0}
          >
            {submitting
              ? 'Đang tạo phiên…'
              : `Tạo phiên cho ${selectedStudents.length} sinh viên`}
          </button>
        </div>
      </section>
    </form>
  );
}
