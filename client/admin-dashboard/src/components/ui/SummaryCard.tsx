import type { IconType } from 'react-icons';

export type SummaryTone =
  | 'accent'
  | 'positive'
  | 'warning'
  | 'danger'
  | 'neutral';

const toneDotClass: Record<SummaryTone, string> = {
  accent: 'bg-accent',
  positive: 'bg-positive',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-muted-soft',
};

const toneIconClass: Record<SummaryTone, string> = {
  accent: 'text-accent',
  positive: 'text-positive',
  warning: 'text-warning',
  danger: 'text-danger',
  neutral: 'text-muted-soft',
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
    <article className="rounded-2xl border border-line bg-surface p-5 shadow-panel transition-shadow duration-200 hover:shadow-[var(--shadow-float)]">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[13px] font-medium text-muted">
          <span
            aria-hidden="true"
            className={`size-1.5 rounded-full ${toneDotClass[tone]}`}
          />
          {label}
        </span>

        <Icon
          aria-hidden="true"
          className={`size-[18px] shrink-0 opacity-80 ${toneIconClass[tone]}`}
        />
      </div>

      <div className="mt-4">
        <strong className="font-display text-[32px] leading-none font-semibold tracking-[-0.03em] tabular-nums text-ink">
          {displayValue}
        </strong>
      </div>
    </article>
  );
};
