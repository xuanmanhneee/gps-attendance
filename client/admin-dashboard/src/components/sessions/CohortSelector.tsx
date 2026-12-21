import { useEffect, useMemo, useState } from 'react';
import { MdBlock, MdCheck } from 'react-icons/md';

import { attendanceSessionsApi } from '../../api/attendance-sessions.api';

type CohortCriteria = {
  include: string[];
  exclude: string[];
};

type CohortSelectorProps = {
  value: CohortCriteria;
  onChange: (criteria: CohortCriteria) => void;
  allowExclude?: boolean;
};

export function CohortSelector({
  value,
  onChange,
  allowExclude = true,
}: CohortSelectorProps) {
  const [cohorts, setCohorts] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [selectionMode, setSelectionMode] = useState<
    'include' | 'exclude'
  >('include');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setLoadError(null);
    attendanceSessionsApi
      .getParticipantCohorts()
      .then((result) => {
        if (active) setCohorts(result);
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadError(
            error instanceof Error
              ? error.message
              : 'Không tải được danh sách lớp hành chính.',
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  const visibleCohorts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi');
    return query
      ? cohorts.filter((cohort) =>
          cohort.toLocaleLowerCase('vi').includes(query),
        )
      : cohorts;
  }, [cohorts, search]);

  const selectedCohorts = value[selectionMode];

  const updateSelection = (nextCohorts: string[]) => {
    if (selectionMode === 'include') {
      onChange({
        include: nextCohorts,
        exclude: value.exclude.filter((cohort) => !nextCohorts.includes(cohort)),
      });
    } else {
      onChange({
        include: value.include.filter((cohort) => !nextCohorts.includes(cohort)),
        exclude: nextCohorts,
      });
    }
  };

  const toggleCohort = (cohort: string, checked: boolean) => {
    const next = new Set(selectedCohorts);
    if (checked) next.add(cohort);
    else next.delete(cohort);
    updateSelection([...next]);
  };

  const selectVisible = () => {
    updateSelection([...new Set([...selectedCohorts, ...visibleCohorts])]);
  };

  return (
    <section className="space-y-3 rounded-lg border border-emerald-100 bg-emerald-50/20 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-ink">Lớp hành chính</h3>
          <p className="mt-1 text-xs leading-5 text-muted">
            {value.include.length > 0
              ? 'Các lớp Bao gồm thay roster active của lớp học phần; các điều kiện Bao gồm khác được cộng thêm và Loại trừ áp dụng sau cùng.'
              : 'Nếu không chọn lớp Bao gồm, roster active của lớp học phần vẫn là nguồn mặc định; các lớp Loại trừ sẽ bị bỏ khỏi kết quả.'}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-white px-2 py-1 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
          Bao gồm {value.include.length} · Loại trừ {value.exclude.length}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted">Áp dụng dạng:</span>
        <div
          role="group"
          aria-label="Cách áp dụng lớp hành chính"
          className="inline-flex rounded-lg border border-line bg-surface p-0.5"
        >
          <button
            type="button"
            aria-pressed={selectionMode === 'include'}
            onClick={() => setSelectionMode('include')}
            className={`inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-semibold ${
              selectionMode === 'include'
                ? 'bg-emerald-700 text-white'
                : 'text-muted hover:text-ink'
            }`}
          >
            <MdCheck aria-hidden="true" />
            Bao gồm
          </button>
          {allowExclude && (
            <button
              type="button"
              aria-pressed={selectionMode === 'exclude'}
              onClick={() => setSelectionMode('exclude')}
              className={`inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-semibold ${
                selectionMode === 'exclude'
                  ? 'bg-rose-700 text-white'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <MdBlock aria-hidden="true" />
              Loại trừ
            </button>
          )}
        </div>
      </div>

      <input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Tìm lớp, ví dụ CTK47A..."
        aria-label="Tìm lớp hành chính"
        className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-muted-soft focus:border-accent-strong focus:ring-2 focus:ring-accent-soft"
      />

      <div className="flex gap-3">
        <button
          type="button"
          onClick={selectVisible}
          disabled={visibleCohorts.length === 0}
          className="text-xs font-medium text-accent-strong hover:underline disabled:cursor-not-allowed disabled:opacity-50"
        >
          Chọn các lớp đang hiển thị
        </button>
        <button
          type="button"
          onClick={() => updateSelection([])}
          disabled={selectedCohorts.length === 0}
          className="text-xs font-medium text-muted hover:underline disabled:cursor-not-allowed disabled:opacity-50"
        >
          Bỏ chọn dạng hiện tại
        </button>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted">Đang tải danh sách lớp...</p>
      ) : loadError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-danger">{loadError}</span>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            className="font-semibold text-accent-strong hover:underline"
          >
            Thử lại
          </button>
        </div>
      ) : cohorts.length === 0 ? (
        <p className="text-sm text-muted">
          Chưa có lớp hành chính trong hồ sơ sinh viên.
        </p>
      ) : visibleCohorts.length === 0 ? (
        <p className="text-sm text-muted">Không tìm thấy lớp phù hợp.</p>
      ) : (
        <div className="grid max-h-52 gap-1 overflow-y-auto rounded-md border border-slate-200 bg-white p-2 sm:grid-cols-2">
          {visibleCohorts.map((cohort) => (
            <label
              key={cohort}
              className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-ink ${
                selectedCohorts.includes(cohort)
                  ? selectionMode === 'include'
                    ? 'bg-emerald-50'
                    : 'bg-rose-50'
                  : 'hover:bg-surface-subtle'
              }`}
            >
              <input
                type="checkbox"
                checked={selectedCohorts.includes(cohort)}
                onChange={(event) =>
                  toggleCohort(cohort, event.currentTarget.checked)
                }
                className={`h-4 w-4 rounded border-line ${
                  selectionMode === 'include'
                    ? 'accent-emerald-700'
                    : 'accent-rose-700'
                }`}
              />
              <span>{cohort}</span>
            </label>
          ))}
        </div>
      )}
    </section>
  );
}
