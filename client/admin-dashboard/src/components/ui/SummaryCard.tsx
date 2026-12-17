import type { IconType } from 'react-icons';

export type SummaryTone =
  'accent' | 'positive' | 'warning' | 'danger' | 'neutral';

const toneClass: Record<SummaryTone, string> = {
  accent: 'bg-accent-soft text-accent-strong',
  positive: 'bg-positive-soft text-positive',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  neutral: 'bg-surface-subtle text-muted',
};

type SummaryCardProps = {
  label: string;
  /** `null` khi chỉ số chưa có nguồn dữ liệu — hiển thị dấu gạch thay vì số. */
  value: number | null;
  tone?: SummaryTone;
  icon: IconType;
};

export const SummaryCard = ({
  label,
  value,
  tone = 'accent',
  icon: Icon,
}: SummaryCardProps) => {
  const displayValue = value === null ? '—' : value.toLocaleString();

  return (
    <article className="rounded-2xl border border-line bg-surface p-4 md:p-5 shadow-panel">
      <div className="flex flex-col items-start gap-4">
        <span className="text-sm font-medium text-muted">{label}</span>

        <span
          className={`order-first grid size-11 shrink-0 place-items-center rounded-xl ${toneClass[tone]}`}
        >
          <Icon aria-hidden="true" className="text-2xl" />
        </span>
      </div>

      <div className="mt-1 flex items-baseline gap-2">
        <strong className="font-display text-[27px] font-semibold tracking-[-0.05em] text-ink">
          {displayValue}
        </strong>
      </div>
    </article>
  );
};
