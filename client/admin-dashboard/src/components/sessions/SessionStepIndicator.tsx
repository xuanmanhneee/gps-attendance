import { MdCheck } from 'react-icons/md';

export type SessionStep = {
  title: string;
  description: string;
};

type SessionStepIndicatorProps = {
  steps: readonly SessionStep[];
  /** Chỉ số (0-based) của bước đang mở; các bước nhỏ hơn được coi là đã qua. */
  currentStep: number;
};

/**
 * Chỉ báo tiến trình của wizard tạo phiên.
 *
 * Thuần hiển thị: page quyết định bước hiện tại, component chỉ đánh dấu bước
 * đang mở và các bước đã hoàn thành.
 */
export const SessionStepIndicator = ({
  steps,
  currentStep,
}: SessionStepIndicatorProps) => (
  <ol className="mb-5 flex items-center rounded-xl border border-line bg-surface px-4 py-3">
    {steps.map((step, index) => {
      const isActive = index === currentStep;
      const isCompleted = index < currentStep;
      const isHighlighted = isActive || isCompleted;

      return (
        <li
          key={step.title}
          aria-current={isActive ? 'step' : undefined}
          className="flex min-w-0 flex-1 items-center gap-2"
        >
          <span
            aria-hidden="true"
            className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${
              isHighlighted
                ? 'bg-accent-strong text-white'
                : 'bg-surface-subtle text-muted'
            }`}
          >
            {isCompleted ? <MdCheck className="text-[13px]" /> : index + 1}
          </span>

          <span
            className={`min-w-0 truncate text-xs ${
              isActive ? 'font-bold text-ink' : 'font-medium text-muted'
            }`}
            title={step.title}
          >
            {step.title}
          </span>

          {index < steps.length - 1 && (
            <span
              aria-hidden="true"
              className={`mx-1 h-0.5 min-w-4 flex-1 ${
                isCompleted ? 'bg-accent-strong' : 'bg-line'
              }`}
            />
          )}
        </li>
      );
    })}
  </ol>
);
