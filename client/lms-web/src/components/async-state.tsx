import { FiAlertCircle, FiInbox, FiLoader, FiRefreshCw } from 'react-icons/fi';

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
    kind === 'loading'
      ? FiLoader
      : kind === 'error'
        ? FiAlertCircle
        : FiInbox;
  return (
    <div
      className={`async-state async-state--${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
    >
      <div className="async-state__icon" aria-hidden="true">
        <Icon />
      </div>
      <strong>{message}</strong>
      {onRetry && (
        <button
          type="button"
          className="button button--secondary button--small"
          onClick={onRetry}
        >
          <FiRefreshCw aria-hidden="true" /> Thử lại
        </button>
      )}
    </div>
  );
}
