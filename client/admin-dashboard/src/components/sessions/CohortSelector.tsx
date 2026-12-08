import { useEffect, useMemo, useState } from 'react';

import { attendanceSessionsApi } from '../../api/attendance-sessions.api';

type CohortSelectorProps = {
  value: string[];
  onChange: (cohorts: string[]) => void;
};

export function CohortSelector({ value, onChange }: CohortSelectorProps) {
  const [cohorts, setCohorts] = useState<string[]>([]);
  const [search, setSearch] = useState('');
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

  const toggleCohort = (cohort: string, checked: boolean) => {
    const next = new Set(value);
    if (checked) next.add(cohort);
    else next.delete(cohort);
    onChange([...next]);
  };

  const selectVisible = () => {
    onChange([...new Set([...value, ...visibleCohorts])]);
  };

  return (
    <section className="space-y-3 rounded-lg border border-line bg-surface p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-ink">Lớp hành chính</h3>
          <p className="mt-1 text-xs leading-5 text-muted">
            Khi chọn lớp, phiên chỉ lấy sinh viên thuộc các lớp đã tick, kể cả
            khi các bạn không nằm trong roster của lớp học phần.
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-accent-soft px-2 py-1 text-xs font-semibold text-accent-strong">
          {value.length} đã chọn
        </span>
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
          onClick={() => onChange([])}
          disabled={value.length === 0}
          className="text-xs font-medium text-muted hover:underline disabled:cursor-not-allowed disabled:opacity-50"
        >
          Bỏ chọn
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
        <div className="grid max-h-52 gap-1 overflow-y-auto rounded-md border border-line p-2 sm:grid-cols-2">
          {visibleCohorts.map((cohort) => (
            <label
              key={cohort}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-ink hover:bg-surface-subtle"
            >
              <input
                type="checkbox"
                checked={value.includes(cohort)}
                onChange={(event) =>
                  toggleCohort(cohort, event.currentTarget.checked)
                }
                className="h-4 w-4 rounded border-line accent-[var(--color-accent-strong)]"
              />
              <span>{cohort}</span>
            </label>
          ))}
        </div>
      )}
    </section>
  );
}
