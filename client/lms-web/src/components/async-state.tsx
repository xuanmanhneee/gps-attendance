import { FiAlertCircle, FiInbox, FiLoader } from 'react-icons/fi';

export function AsyncState({
  kind,
  message,
  onRetry,
}: {
  kind: 'loading' | 'empty' | 'error';
  message: string;
  onRetry?: () => void;
}) {
  const Icon =
    kind === 'loading' ? FiLoader : kind === 'error' ? FiAlertCircle : FiInbox;
  const iconStyle =
    kind === 'error'
      ? 'bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-error-500'
      : kind === 'loading'
        ? 'bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400'
        : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400';

  return (
    <div
      className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-gray-200 bg-white px-6 py-12 text-center dark:border-gray-800 dark:bg-white/[0.03]"
      role={kind === 'error' ? 'alert' : 'status'}
    >
      <div
        className={`flex h-12 w-12 items-center justify-center rounded-xl ${iconStyle}`}
      >
        <Icon
          className={`h-6 w-6 ${kind === 'loading' ? 'spin' : ''}`}
          aria-hidden="true"
        />
      </div>
      <strong className="text-sm font-medium text-gray-700 dark:text-gray-300">
        {message}
      </strong>
      {onRetry && (
        <button
          type="button"
          className="button button--secondary mt-1"
          onClick={onRetry}
        >
          Thử lại
        </button>
      )}
    </div>
  );
}
